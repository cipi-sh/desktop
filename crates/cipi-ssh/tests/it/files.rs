use std::fs;
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::Path;

use cipi_ssh::{Conflict, Counters, FileProblem, Files, Kind, SshError, TextRead};
use tokio_util::sync::CancellationToken;

use crate::server::{Rules, Server};

async fn start() -> (Server, Files) {
    let server = Server::start(Rules::default()).await;
    let files = server.connect().await.files().await.unwrap();
    (server, files)
}

fn mode(path: &Path) -> u32 {
    fs::metadata(path).unwrap().permissions().mode() & 0o777
}

fn problem(error: &SshError) -> FileProblem {
    match error {
        SshError::File { problem, .. } => *problem,
        other => panic!("{other}"),
    }
}

/// Nothing unfinished may stay behind.
fn no_parts(folder: &Path) {
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        assert!(
            path.extension().is_none_or(|e| e != "part"),
            "{}",
            path.display()
        );
    }
}

#[tokio::test]
async fn a_folder_lists_folders_first_and_follows_links() {
    let (server, files) = start().await;
    let home = server.home.path();
    fs::create_dir_all(home.join("site/releases")).unwrap();
    fs::write(home.join("site/.env"), "A=1").unwrap();
    fs::write(home.join("site/artisan"), "php").unwrap();
    symlink("releases", home.join("site/current")).unwrap();
    symlink("gone", home.join("site/broken")).unwrap();
    let listing = files.list("~/site").await.unwrap();
    let names: Vec<_> = listing.entries.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names, ["current", "releases", ".env", "artisan", "broken"]);
    let current = &listing.entries[0];
    assert_eq!(current.kind, Kind::Link);
    let link = current.link.as_ref().unwrap();
    assert_eq!(
        (link.target.as_str(), link.kind),
        ("releases", Some(Kind::Folder))
    );
    assert_eq!(listing.entries[4].link.as_ref().unwrap().kind, None);
    assert_eq!(listing.entries[2].size, 3);
    assert_eq!(
        (
            listing.entries[2].owner.as_str(),
            listing.entries[2].group.as_str()
        ),
        ("deploy", "www-data")
    );
    assert_eq!(listing.path, format!("{}/site", files.home()));
    let error = files.list("nope").await.unwrap_err();
    assert_eq!(problem(&error), FileProblem::NotFound);
}

#[tokio::test]
async fn things_are_made_renamed_and_never_replaced_by_accident() {
    let (server, files) = start().await;
    let home = server.home.path();
    let at = |name: &str| format!("{}/{name}", files.home());
    files.create_folder(&at("a")).await.unwrap();
    files.create_file(&at("b.txt")).await.unwrap();
    for error in [
        files.create_folder(&at("a")).await.unwrap_err(),
        files.create_file(&at("b.txt")).await.unwrap_err(),
        files.rename(&at("a"), &at("b.txt")).await.unwrap_err(),
    ] {
        assert_eq!(problem(&error), FileProblem::Exists);
    }
    files.rename(&at("b.txt"), &at("a/c.txt")).await.unwrap();
    assert!(home.join("a/c.txt").exists());
    assert_eq!(files.stat(&at("a/c.txt")).await.unwrap().name, "c.txt");
}

#[tokio::test]
async fn deleting_a_folder_leaves_what_its_links_lead_to() {
    let (server, files) = start().await;
    let home = server.home.path();
    fs::create_dir_all(home.join("old/deep/er")).unwrap();
    fs::create_dir(home.join("shared")).unwrap();
    fs::write(home.join("shared/keep.txt"), "keep").unwrap();
    for i in 0..40 {
        fs::write(home.join(format!("old/deep/{i}")), "x").unwrap();
    }
    symlink(home.join("shared"), home.join("old/shared")).unwrap();
    let counters = Counters::default();
    let old = format!("{}/old", files.home());
    files
        .remove(&[old], &counters, &CancellationToken::new())
        .await
        .unwrap();
    assert!(!home.join("old").exists());
    assert_eq!(
        fs::read_to_string(home.join("shared/keep.txt")).unwrap(),
        "keep"
    );
    let now = counters.snapshot();
    assert_eq!((now.files, now.files_done), (44, 44));
    for path in ["/", files.home()] {
        let error = files
            .remove(&[path.to_owned()], &counters, &CancellationToken::new())
            .await
            .unwrap_err();
        assert_eq!(problem(&error), FileProblem::Denied);
    }
}

#[tokio::test]
async fn permissions_go_down_without_making_files_run() {
    let (server, files) = start().await;
    let home = server.home.path();
    fs::create_dir_all(home.join("app/bin")).unwrap();
    fs::write(home.join("app/readme"), "x").unwrap();
    fs::write(home.join("app/bin/run"), "x").unwrap();
    fs::set_permissions(home.join("app/bin/run"), fs::Permissions::from_mode(0o700)).unwrap();
    let app = format!("{}/app", files.home());
    files.set_mode(&app, 0o755, true).await.unwrap();
    assert_eq!(mode(&home.join("app")), 0o755);
    assert_eq!(mode(&home.join("app/bin")), 0o755);
    assert_eq!(mode(&home.join("app/bin/run")), 0o755);
    assert_eq!(mode(&home.join("app/readme")), 0o644);
    files
        .set_mode(&format!("{app}/readme"), 0o600, false)
        .await
        .unwrap();
    assert_eq!(mode(&home.join("app/readme")), 0o600);
}

#[tokio::test]
async fn text_is_saved_only_over_what_was_read() {
    let (server, files) = start().await;
    let disk = server.home.path().join(".env");
    let path = format!("{}/.env", files.home());
    fs::write(&disk, "A=1\r\nB=2\r\n").unwrap();
    fs::set_permissions(&disk, fs::Permissions::from_mode(0o640)).unwrap();
    let TextRead::Text(text) = files.read_text(&path, 1000).await.unwrap() else {
        panic!("not text");
    };
    assert_eq!((text.text.as_str(), text.line_ends), ("A=1\nB=2\n", "crlf"));
    let version = files
        .write_text(&path, "A=1\nB=3\n", true, Some(&text.version))
        .await
        .unwrap();
    assert_eq!(fs::read_to_string(&disk).unwrap(), "A=1\r\nB=3\r\n");
    assert_eq!(mode(&disk), 0o640, "it keeps its permissions");
    no_parts(server.home.path());

    fs::write(&disk, "someone else").unwrap();
    let error = files
        .write_text(&path, "mine", false, Some(&version))
        .await
        .unwrap_err();
    assert_eq!(problem(&error), FileProblem::Changed);
    assert_eq!(fs::read_to_string(&disk).unwrap(), "someone else");
    files.write_text(&path, "mine", false, None).await.unwrap();
    assert_eq!(fs::read_to_string(&disk).unwrap(), "mine");

    fs::remove_file(&disk).unwrap();
    let error = files
        .write_text(&path, "mine", false, Some(&version))
        .await
        .unwrap_err();
    assert!(error.to_string().contains("was deleted"), "{error}");
}

#[tokio::test]
async fn saving_through_a_link_keeps_the_link() {
    let (server, files) = start().await;
    let home = server.home.path();
    fs::write(home.join("real.conf"), "old").unwrap();
    symlink("real.conf", home.join("link.conf")).unwrap();
    let path = format!("{}/link.conf", files.home());
    files.write_text(&path, "new", false, None).await.unwrap();
    assert!(home.join("link.conf").is_symlink());
    assert_eq!(fs::read_to_string(home.join("real.conf")).unwrap(), "new");
}

#[tokio::test]
async fn what_is_not_small_text_is_told_apart() {
    let (server, files) = start().await;
    let home = server.home.path();
    fs::write(home.join("logo.png"), b"\x89PNG\0\0").unwrap();
    fs::write(home.join("latin1.txt"), b"perch\xe9").unwrap();
    fs::write(home.join("big.log"), "x".repeat(2000)).unwrap();
    let read = |name: &str| {
        let path = format!("{}/{name}", files.home());
        let files = files.clone();
        async move { files.read_text(&path, 1000).await }
    };
    assert_eq!(
        read("logo.png").await.unwrap(),
        TextRead::Binary { size: 6 }
    );
    assert_eq!(
        read("latin1.txt").await.unwrap(),
        TextRead::Binary { size: 6 }
    );
    assert_eq!(
        read("big.log").await.unwrap(),
        TextRead::TooLarge {
            size: 2000,
            limit: 1000
        }
    );
}

#[tokio::test]
async fn folders_go_up_and_come_back_the_same() {
    let (server, files) = start().await;
    let here = tempfile::tempdir().unwrap();
    let site = here.path().join("site");
    fs::create_dir_all(site.join("public/empty")).unwrap();
    let big: Vec<u8> = (0..1_500_000_u32).flat_map(u32::to_le_bytes).collect();
    fs::write(site.join("public/big.bin"), &big).unwrap();
    fs::write(site.join("nothing"), "").unwrap();
    fs::write(site.join("deploy.sh"), "#!/bin/sh").unwrap();
    fs::set_permissions(site.join("deploy.sh"), fs::Permissions::from_mode(0o755)).unwrap();
    let counters = Counters::default();
    let go = CancellationToken::new();
    files
        .upload(&[site], files.home(), Conflict::Skip, &counters, &go)
        .await
        .unwrap();
    let there = server.home.path().join("site");
    assert_eq!(fs::read(there.join("public/big.bin")).unwrap(), big);
    assert_eq!(mode(&there.join("deploy.sh")), 0o755);
    assert!(there.join("public/empty").is_dir());
    no_parts(&there);
    no_parts(&there.join("public"));
    let now = counters.snapshot();
    assert_eq!((now.files, now.files_done, now.failed), (3, 3, 0));
    assert_eq!((now.bytes, now.bytes_done), (6_000_009, 6_000_009));

    let back = tempfile::tempdir().unwrap();
    let counters = Counters::default();
    let source = format!("{}/site", files.home());
    files
        .download(
            std::slice::from_ref(&source),
            back.path(),
            Conflict::Skip,
            &counters,
            &go,
        )
        .await
        .unwrap();
    let copy = back.path().join("site");
    assert_eq!(fs::read(copy.join("public/big.bin")).unwrap(), big);
    assert_eq!(fs::read(copy.join("nothing")).unwrap(), b"");
    assert!(copy.join("public/empty").is_dir());
    assert!(!back.path().parent().unwrap().join("escape").exists());
    assert_eq!(
        fs::metadata(copy.join("deploy.sh"))
            .unwrap()
            .modified()
            .unwrap()
            .elapsed()
            .unwrap()
            .as_secs()
            / 3600,
        0
    );
    let now = counters.snapshot();
    assert_eq!((now.files_done, now.bytes_done), (3, 6_000_009));

    files
        .download(
            &[source],
            back.path(),
            Conflict::KeepBoth,
            &Counters::default(),
            &go,
        )
        .await
        .unwrap();
    assert!(back.path().join("site 2/deploy.sh").exists());
}

#[tokio::test]
async fn what_is_there_is_replaced_kept_or_doubled() {
    let (server, files) = start().await;
    let home = server.home.path();
    let here = tempfile::tempdir().unwrap();
    let source = here.path().join("a.txt");
    fs::write(&source, "new").unwrap();
    fs::write(home.join("a.txt"), "old").unwrap();
    let names = ["a.txt".to_owned(), "b.txt".to_owned()];
    assert_eq!(files.taken(files.home(), &names).await.unwrap(), ["a.txt"]);
    let read = |name: &str| fs::read_to_string(home.join(name)).unwrap();
    for (conflict, first, skipped) in [
        (Conflict::Skip, "old", 1),
        (Conflict::KeepBoth, "old", 0),
        (Conflict::Replace, "new", 0),
    ] {
        let counters = Counters::default();
        files
            .upload(
                std::slice::from_ref(&source),
                files.home(),
                conflict,
                &counters,
                &CancellationToken::new(),
            )
            .await
            .unwrap();
        assert_eq!(read("a.txt"), first);
        assert_eq!(counters.snapshot().skipped, skipped);
    }
    assert_eq!(read("a 2.txt"), "new");
}

#[tokio::test]
async fn one_bad_file_does_not_stop_the_others() {
    let (server, files) = start().await;
    let home = server.home.path();
    let here = tempfile::tempdir().unwrap();
    let site = here.path().join("site");
    fs::create_dir(&site).unwrap();
    fs::write(site.join("a"), "a").unwrap();
    fs::write(site.join("b"), "b").unwrap();
    fs::create_dir_all(home.join("site/a")).unwrap();
    let counters = Counters::default();
    files
        .upload(
            &[site],
            files.home(),
            Conflict::Replace,
            &counters,
            &CancellationToken::new(),
        )
        .await
        .unwrap();
    let now = counters.snapshot();
    assert_eq!((now.files_done, now.failed), (2, 1));
    assert_eq!(now.failures[0].name, "a");
    assert_eq!(fs::read_to_string(home.join("site/b")).unwrap(), "b");
}

#[tokio::test]
async fn a_cancelled_transfer_leaves_nothing_behind() {
    let (server, files) = start().await;
    let here = tempfile::tempdir().unwrap();
    let source = here.path().join("big.bin");
    fs::write(&source, vec![7; 40_000_000]).unwrap();
    let counters = Counters::default();
    let cancel = CancellationToken::new();
    let up = files.upload(
        std::slice::from_ref(&source),
        files.home(),
        Conflict::Skip,
        &counters,
        &cancel,
    );
    let stop = async {
        while counters.snapshot().bytes_done == 0 {
            tokio::time::sleep(std::time::Duration::from_millis(1)).await;
        }
        cancel.cancel();
    };
    let (result, ()) = tokio::join!(up, stop);
    assert!(matches!(result, Err(SshError::Cancelled)), "{result:?}");
    assert_eq!(fs::read_dir(server.home.path()).unwrap().count(), 0);

    fs::copy(&source, server.home.path().join("big.bin")).unwrap();
    let back = tempfile::tempdir().unwrap();
    let counters = Counters::default();
    let cancel = CancellationToken::new();
    let path = [format!("{}/big.bin", files.home())];
    let down = files.download(&path, back.path(), Conflict::Skip, &counters, &cancel);
    let stop = async {
        while counters.snapshot().bytes_done == 0 {
            tokio::time::sleep(std::time::Duration::from_millis(1)).await;
        }
        cancel.cancel();
    };
    let (result, ()) = tokio::join!(down, stop);
    assert!(matches!(result, Err(SshError::Cancelled)), "{result:?}");
    assert_eq!(fs::read_dir(back.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn a_server_without_sftp_says_so() {
    let server = Server::start(Rules {
        sftp: false,
        ..Rules::default()
    })
    .await;
    let error = server.connect().await.files().await.unwrap_err();
    assert!(matches!(error, SshError::NoSftp { .. }), "{error}");
}
