use super::*;
use crate::testing::Sandbox;
use crate::{Action, Change, Choice, Conflict, LineKind, Part, Pick, Side};

fn paths(names: &[&str]) -> Vec<String> {
    names.iter().map(|n| (*n).to_owned()).collect()
}

fn on(names: &[&str]) -> DiffOptions {
    DiffOptions {
        paths: paths(names),
        ..DiffOptions::default()
    }
}

fn staged(sandbox: &Sandbox) -> String {
    sandbox.git(&["diff", "--cached", "-U0"])
}

#[test]
fn a_folder_leads_to_its_repository() {
    let sandbox = Sandbox::new();
    sandbox.write("public/index.php", "");
    let found = discover(&sandbox.root().join("public"), None).unwrap();
    assert_eq!(found.root, sandbox.root());
    assert_eq!(found.name, "here");
    assert!(found.id.starts_with("here-") && found.id.len() == 11);
    assert_eq!(discover(&sandbox.root(), None).unwrap().id, found.id);
    assert_eq!(
        discover(&sandbox.root().join("public"), Some(&sandbox.root())),
        None
    );
    assert_eq!(discover(&sandbox.path("nowhere"), None), None);
}

#[test]
fn what_is_not_a_repository_to_work_on_is_told() {
    let sandbox = Sandbox::with_remote();
    std::fs::create_dir(sandbox.path("plain")).unwrap();
    let open = |name: &str| {
        Repo::open(&sandbox.git, &sandbox.path(name))
            .unwrap_err()
            .code()
    };
    assert_eq!(open("plain"), "not_a_repository");
    assert_eq!(open("gone"), "missing");
    assert_eq!(open("origin.git"), "bare");
    init(&sandbox.git, &sandbox.path("plain")).unwrap();
    let repo = Repo::open(&sandbox.git, &sandbox.path("plain")).unwrap();
    assert_eq!(repo.status().unwrap().branch.as_deref(), Some("main"));
}

#[test]
fn a_snapshot_says_where_things_are() {
    let sandbox = Sandbox::with_remote();
    let snapshot = sandbox.repo().snapshot().unwrap();
    assert!(snapshot.pushed && snapshot.operation.is_none());
    assert_eq!(snapshot.default_branch.as_deref(), Some("main"));
    assert_eq!(snapshot.identity.unwrap().name, "Alex");
    assert_eq!(snapshot.last.unwrap().subject, "First");
    sandbox.commit("a b.txt", "x\n", "Second\n\nWith a body");
    sandbox.write("new/file.txt", "x\n");
    let snapshot = sandbox.repo().snapshot().unwrap();
    assert!(!snapshot.pushed);
    assert_eq!((snapshot.status.ahead, snapshot.status.behind), (1, 0));
    assert_eq!(snapshot.last.unwrap().body, "With a body");
    let summary = sandbox.repo().summary().unwrap();
    assert_eq!(
        (summary.changes, summary.ahead, summary.unpublished),
        (1, 1, 0)
    );
    sandbox.git(&["switch", "-q", "-c", "feature"]);
    assert_eq!(sandbox.repo().summary().unwrap().unpublished, 1);
}

#[test]
fn a_repository_without_commits_works_too() {
    let sandbox = Sandbox::empty();
    sandbox.write("a.txt", "a\nb\n");
    let snapshot = sandbox.repo().snapshot().unwrap();
    assert_eq!(snapshot.status.branch.as_deref(), Some("main"));
    assert!(snapshot.last.is_none());
    assert!(sandbox
        .repo()
        .log(&LogQuery::default())
        .unwrap()
        .commits
        .is_empty());
    assert!(sandbox.repo().branches().unwrap().is_empty());
    sandbox.done(Action::StageAll);
    sandbox.done(Action::Unstage {
        paths: paths(&["a.txt"]),
    });
    assert_eq!(
        sandbox.repo().status().unwrap().files[0].unstaged,
        Some(Change::Untracked)
    );
    sandbox.done(Action::StageAll);
    sandbox.done(Action::Commit {
        message: "First".into(),
        amend: false,
        anyway: false,
    });
    let detail = sandbox.repo().commit("HEAD").unwrap();
    assert_eq!(detail.files[0].change, Change::Added);
    assert_eq!(detail.files[0].added, 2);
    let outcome = sandbox.done(Action::Undo);
    assert!(outcome.message.contains("staged"));
    assert_eq!(
        sandbox.repo().status().unwrap().files[0].staged,
        Some(Change::Added)
    );
}

#[cfg(unix)]
#[test]
fn looking_runs_nothing_a_repository_brings() {
    use std::os::unix::fs::PermissionsExt;
    let sandbox = Sandbox::new();
    let trap = sandbox.path("trap.sh");
    let sprung = sandbox.path("sprung");
    std::fs::write(
        &trap,
        format!("#!/bin/sh\necho \"$0 $*\" >> {}\ncat\n", sprung.display()),
    )
    .unwrap();
    std::fs::set_permissions(&trap, std::fs::Permissions::from_mode(0o755)).unwrap();
    let trap = trap.to_str().unwrap();
    sandbox.commit("data.bin", "one\n", "Data");
    sandbox.write(".gitattributes", "* filter=evil diff=evil\n");
    for (key, value) in [
        ("core.fsmonitor", trap),
        ("core.pager", trap),
        ("core.editor", trap),
        ("core.sshCommand", trap),
        ("diff.external", trap),
        ("diff.evil.command", trap),
        ("diff.evil.textconv", trap),
        ("filter.evil.clean", trap),
        ("filter.evil.smudge", trap),
        ("filter.evil.required", "true"),
        ("log.showSignature", "true"),
        ("gpg.program", trap),
        ("alias.status", &format!("!{trap}")),
    ] {
        sandbox.git(&["config", key, value]);
    }
    let hooks = sandbox.root().join(".git/hooks");
    std::fs::create_dir_all(&hooks).unwrap();
    std::fs::copy(trap, hooks.join("post-index-change")).unwrap();
    sandbox.write("data.bin", "two\n");
    sandbox.write("new.txt", "new\n");

    let repo = sandbox.repo();
    repo.snapshot().unwrap();
    repo.summary().unwrap();
    repo.branches().unwrap();
    repo.stashes().unwrap();
    repo.log(&LogQuery {
        limit: 10,
        ..LogQuery::default()
    })
    .unwrap();
    let head = repo.commit("HEAD").unwrap();
    for target in [
        DiffTarget::Unstaged,
        DiffTarget::Staged,
        DiffTarget::Commit {
            hash: head.commit.hash,
        },
    ] {
        repo.diff(&target, &DiffOptions::default()).unwrap();
    }
    let diff = repo
        .diff(&DiffTarget::Unstaged, &on(&["data.bin"]))
        .unwrap();
    assert_eq!(diff[0].hunks[0].lines[1].text, "two");
    assert!(
        !sprung.exists(),
        "{}",
        std::fs::read_to_string(&sprung).unwrap()
    );
}

#[test]
fn a_diff_shows_each_kind_of_change() {
    let sandbox = Sandbox::new();
    sandbox.commit("old.txt", "1\n2\n3\n4\n5\n", "Old");
    sandbox.git(&["mv", "old.txt", "new.txt"]);
    sandbox.write("readme.md", "one\ntwo and\nthree\n");
    sandbox.write("fresh é.txt", "x\ny");
    let repo = sandbox.repo();
    let changed = repo
        .diff(&DiffTarget::Unstaged, &on(&["readme.md"]))
        .unwrap();
    assert_eq!((changed[0].added, changed[0].removed), (1, 1));
    let fresh = repo
        .diff(&DiffTarget::Unstaged, &on(&["fresh é.txt"]))
        .unwrap();
    assert_eq!(fresh[0].change, Change::Untracked);
    assert!(fresh[0].hunks[0].lines[1].unended);
    let renamed = repo
        .diff(&DiffTarget::Staged, &on(&["new.txt", "old.txt"]))
        .unwrap();
    assert_eq!(renamed.len(), 1);
    assert_eq!(renamed[0].from.as_deref(), Some("old.txt"));
}

#[test]
fn settings_of_the_user_do_not_change_what_a_diff_looks_like() {
    let sandbox = Sandbox::new();
    for (key, value) in [
        ("diff.noprefix", "true"),
        ("diff.mnemonicPrefix", "true"),
        ("color.ui", "always"),
        ("diff.context", "0"),
        ("diff.renames", "false"),
        ("diff.suppressBlankEmpty", "true"),
        ("diff.wordRegex", "."),
        ("status.showUntrackedFiles", "no"),
        ("status.renames", "false"),
        ("status.relativePaths", "true"),
        ("log.date", "relative"),
        ("log.decorate", "no"),
        ("format.pretty", "oneline"),
        ("core.quotePath", "true"),
    ] {
        sandbox.git(&["config", key, value]);
    }
    sandbox.write("readme.md", "one\n2\nthree\n");
    sandbox.write("é.txt", "x\n");
    let repo = sandbox.repo();
    let status = repo.status().unwrap();
    assert_eq!(
        status
            .files
            .iter()
            .map(|f| f.path.as_str())
            .collect::<Vec<_>>(),
        ["readme.md", "é.txt"]
    );
    let diff = repo
        .diff(&DiffTarget::Unstaged, &on(&["readme.md"]))
        .unwrap();
    assert_eq!(diff[0].path, "readme.md");
    assert_eq!(diff[0].hunks[0].lines.len(), 4);
    let log = repo
        .log(&LogQuery {
            limit: 5,
            ..LogQuery::default()
        })
        .unwrap();
    assert_eq!(log.commits[0].refs[0].name, "main");
}

const LONG: &str = "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14\n15\n";

/// The file with two hunks: `2` becomes two lines, `14` goes.
fn two_hunks(sandbox: &Sandbox) -> String {
    sandbox.commit("long.txt", LONG, "Long");
    let changed = LONG
        .replace("\n2\n", "\nTWO\ntwo\n")
        .replace("\n14\n", "\n");
    sandbox.write("long.txt", &changed);
    changed
}

fn pick(sandbox: &Sandbox, pick: Pick, parts: Vec<Part>) -> Result<crate::Outcome, GitError> {
    let target = if pick == Pick::Unstage {
        DiffTarget::Staged
    } else {
        DiffTarget::Unstaged
    };
    let diff = sandbox.repo().diff(&target, &on(&["long.txt"])).unwrap();
    sandbox.act(Action::Pick {
        paths: paths(&["long.txt"]),
        pick,
        digest: diff[0].digest.clone(),
        context: None,
        parts,
    })
}

fn part(hunk: usize, lines: Option<&[usize]>) -> Part {
    Part {
        hunk,
        lines: lines.map(<[usize]>::to_vec),
    }
}

#[test]
fn hunks_and_lines_are_staged_on_their_own() {
    let sandbox = Sandbox::new();
    let changed = two_hunks(&sandbox);
    pick(&sandbox, Pick::Stage, vec![part(1, None)]).unwrap();
    assert_eq!(
        sandbox.git(&["show", ":long.txt"]),
        LONG.replace("\n14\n", "\n")
    );
    let diff = sandbox
        .repo()
        .diff(&DiffTarget::Unstaged, &on(&["long.txt"]))
        .unwrap();
    let lines = &diff[0].hunks[0].lines;
    let added = lines.iter().position(|l| l.text == "two").unwrap();
    assert_eq!(lines[added].kind, LineKind::Added);
    pick(&sandbox, Pick::Stage, vec![part(0, Some(&[added]))]).unwrap();
    assert_eq!(
        sandbox.git(&["show", ":long.txt"]),
        LONG.replace("\n14\n", "\n").replace("\n2\n", "\n2\ntwo\n")
    );
    assert_eq!(sandbox.read("long.txt"), changed);
    pick(&sandbox, Pick::Unstage, vec![part(1, None)]).unwrap();
    assert_eq!(
        sandbox.git(&["show", ":long.txt"]),
        LONG.replace("\n2\n", "\n2\ntwo\n")
    );
    pick(&sandbox, Pick::Unstage, vec![part(0, None)]).unwrap();
    assert_eq!(staged(&sandbox), "");
}

#[test]
fn a_part_is_discarded_from_the_file_only() {
    let sandbox = Sandbox::new();
    let changed = two_hunks(&sandbox);
    pick(&sandbox, Pick::Discard, vec![part(0, None)]).unwrap();
    assert_eq!(sandbox.read("long.txt"), LONG.replace("\n14\n", "\n"));
    sandbox.write("long.txt", &changed);
    let diff = sandbox
        .repo()
        .diff(&DiffTarget::Unstaged, &on(&["long.txt"]))
        .unwrap();
    let two = diff[0].hunks[0]
        .lines
        .iter()
        .position(|l| l.text == "two")
        .unwrap();
    pick(&sandbox, Pick::Discard, vec![part(0, Some(&[two]))]).unwrap();
    assert_eq!(sandbox.read("long.txt"), changed.replace("two\n", ""));
}

#[test]
fn a_part_of_a_diff_that_changed_is_refused() {
    let sandbox = Sandbox::new();
    two_hunks(&sandbox);
    let digest = sandbox
        .repo()
        .diff(&DiffTarget::Unstaged, &on(&["long.txt"]))
        .unwrap()[0]
        .digest
        .clone();
    sandbox.write("long.txt", "other\n");
    let refused = sandbox.act(Action::Pick {
        paths: paths(&["long.txt"]),
        pick: Pick::Stage,
        digest,
        context: None,
        parts: vec![part(0, None)],
    });
    assert_eq!(refused.unwrap_err().code(), "outdated");
}

#[test]
fn parts_keep_bytes_that_are_not_text_and_missing_line_ends() {
    let sandbox = Sandbox::new();
    let old: &[u8] = b"caf\xe9\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n8\r\n9\r\nend";
    let new: &[u8] = b"CAF\xe9\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n8\r\n9\r\nEND";
    sandbox.write("long.txt", old);
    sandbox.git(&["add", "-A"]);
    sandbox.git(&["commit", "-qm", "Bytes"]);
    sandbox.write("long.txt", new);
    pick(&sandbox, Pick::Stage, vec![part(1, None)]).unwrap();
    pick(&sandbox, Pick::Discard, vec![part(0, None)]).unwrap();
    let expected: &[u8] = b"caf\xe9\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n8\r\n9\r\nEND";
    assert_eq!(
        std::fs::read(sandbox.root().join("long.txt")).unwrap(),
        expected
    );
    assert!(sandbox
        .repo()
        .diff(&DiffTarget::Unstaged, &DiffOptions::default())
        .unwrap()
        .is_empty());
}

#[test]
fn a_part_of_a_staged_new_file_can_come_out() {
    let sandbox = Sandbox::new();
    sandbox.write("long.txt", "a\nb\nc\n");
    sandbox.git(&["add", "-A"]);
    pick(&sandbox, Pick::Unstage, vec![part(0, Some(&[1]))]).unwrap();
    assert_eq!(sandbox.git(&["show", ":long.txt"]), "a\nc\n");
    sandbox.git(&["commit", "-qm", "New"]);
    sandbox.git(&["rm", "-q", "-f", "long.txt"]);
    pick(&sandbox, Pick::Unstage, vec![part(0, Some(&[1]))]).unwrap();
    assert_eq!(sandbox.git(&["show", ":long.txt"]), "c\n");
}

#[test]
fn staging_everything_leaves_environment_files_out() {
    let sandbox = Sandbox::new();
    sandbox.write(".env", "APP_KEY=x\n");
    sandbox.write("a.txt", "x\n");
    std::fs::remove_file(sandbox.root().join("readme.md")).unwrap();
    let outcome = sandbox.done(Action::StageAll);
    assert_eq!(outcome.message, "Everything is staged, except .env.");
    let status = sandbox.repo().status().unwrap();
    let changes: Vec<_> = status
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.staged))
        .collect();
    assert_eq!(
        changes,
        [
            (".env", None),
            ("a.txt", Some(Change::Added)),
            ("readme.md", Some(Change::Deleted))
        ]
    );
}

#[test]
fn a_secret_is_not_committed_without_asking() {
    let sandbox = Sandbox::new();
    let commit = |anyway| Action::Commit {
        message: "Key".into(),
        amend: false,
        anyway,
    };
    sandbox.write("key.pem", format!("-----BEGIN {}-----\n", "PRIVATE KEY"));
    sandbox.done(Action::Stage {
        paths: paths(&["key.pem"]),
    });
    assert_eq!(sandbox.act(commit(false)).unwrap_err().code(), "secret");
    sandbox.done(Action::Unstage {
        paths: paths(&["key.pem"]),
    });
    sandbox.write(".env", "A=1\n");
    sandbox.done(Action::Stage {
        paths: paths(&[".env"]),
    });
    assert_eq!(
        sandbox.act(commit(false)).unwrap_err().code(),
        "environment_file"
    );
    sandbox.done(commit(true));
}

#[test]
fn names_that_look_like_options_or_patterns_are_names() {
    let sandbox = Sandbox::new();
    for name in ["-n", "*.txt", ":(top)x", "a.txt"] {
        sandbox.write(name, "x\n");
    }
    sandbox.done(Action::Stage {
        paths: paths(&["*.txt", "-n", ":(top)x"]),
    });
    let status = sandbox.repo().status().unwrap();
    let staged: Vec<_> = status
        .files
        .iter()
        .filter(|f| f.staged.is_some())
        .map(|f| f.path.as_str())
        .collect();
    assert_eq!(staged, ["*.txt", "-n", ":(top)x"]);
    sandbox.done(Action::Unstage {
        paths: paths(&["*.txt"]),
    });
    sandbox.done(Action::Discard {
        paths: paths(&["*.txt"]),
    });
    assert!(sandbox.root().join("a.txt").exists());
    assert!(!sandbox.root().join("*.txt").exists());
    assert_eq!(
        sandbox
            .repo()
            .diff(&DiffTarget::Staged, &on(&["-n"]))
            .unwrap()
            .len(),
        1
    );
    let outside = sandbox.act(Action::Stage {
        paths: paths(&["../gitconfig"]),
    });
    assert_eq!(outside.unwrap_err().code(), "impossible");
}

#[test]
fn discarding_keeps_what_is_staged() {
    let sandbox = Sandbox::new();
    sandbox.write("readme.md", "staged\n");
    sandbox.done(Action::StageAll);
    sandbox.write("readme.md", "not staged\n");
    sandbox.write("new/file.txt", "x\n");
    sandbox.done(Action::Discard {
        paths: paths(&["readme.md", "new/file.txt"]),
    });
    assert_eq!(sandbox.read("readme.md"), "staged\n");
    assert!(!sandbox.root().join("new/file.txt").exists());
    assert!(sandbox
        .act(Action::Discard {
            paths: paths(&["readme.md"])
        })
        .is_err());
}

#[test]
fn a_staged_rename_comes_out_whole() {
    let sandbox = Sandbox::new();
    sandbox.git(&["mv", "readme.md", "README.txt"]);
    let status = sandbox.repo().status().unwrap();
    assert_eq!(status.files[0].from.as_deref(), Some("readme.md"));
    sandbox.done(Action::Unstage {
        paths: paths(&["README.txt"]),
    });
    assert_eq!(staged(&sandbox), "");
}

#[test]
fn a_file_is_ignored_once() {
    let sandbox = Sandbox::new();
    sandbox.write(".gitignore", "vendor");
    sandbox.write("a [x].log", "x");
    for _ in 0..2 {
        sandbox.done(Action::Ignore {
            path: "a [x].log".into(),
        });
    }
    assert_eq!(sandbox.read(".gitignore"), "vendor\n/a \\[x].log\n");
    let status = sandbox.repo().status().unwrap();
    assert!(status.files.iter().all(|f| f.path == ".gitignore"));
}

#[test]
fn the_last_commit_changes_only_while_it_is_here() {
    let sandbox = Sandbox::with_remote();
    let amend = |message: &str| Action::Commit {
        message: message.into(),
        amend: true,
        anyway: false,
    };
    assert_eq!(sandbox.act(amend("x")).unwrap_err().code(), "impossible");
    assert_eq!(sandbox.act(Action::Undo).unwrap_err().code(), "impossible");
    sandbox.commit("a.txt", "a\n", "Typo");
    sandbox.write("a.txt", "b\n");
    sandbox.done(Action::StageAll);
    sandbox.done(amend("# Fixed\n\nBody"));
    assert_eq!(
        sandbox.git(&["log", "-1", "--format=%B"]),
        "# Fixed\n\nBody\n\n"
    );
    sandbox.done(amend(""));
    assert_eq!(sandbox.git(&["log", "-1", "--format=%s"]), "# Fixed\n");
    sandbox.done(Action::Undo);
    assert_eq!(
        sandbox.repo().status().unwrap().files[0].staged,
        Some(Change::Added)
    );
}

#[test]
fn a_commit_needs_something_a_message_and_a_name() {
    let sandbox = Sandbox::new();
    let commit = |message: &str| Action::Commit {
        message: message.into(),
        amend: false,
        anyway: false,
    };
    assert_eq!(
        sandbox.act(commit("x")).unwrap_err().code(),
        "nothing_to_commit"
    );
    assert_eq!(sandbox.act(commit(" ")).unwrap_err().code(), "impossible");
    sandbox.write("a.txt", "a\n");
    sandbox.done(Action::StageAll);
    std::fs::write(
        sandbox.path("gitconfig"),
        "[user]\n\tuseConfigOnly = true\n",
    )
    .unwrap();
    assert_eq!(sandbox.act(commit("x")).unwrap_err().code(), "identity");
    sandbox.done(Action::Identity {
        name: "Sam".into(),
        email: "sam@example.com".into(),
        everywhere: false,
    });
    sandbox.done(commit("x"));
    assert_eq!(
        sandbox.repo().snapshot().unwrap().last.unwrap().author,
        "Sam"
    );
}

#[cfg(unix)]
#[test]
fn hooks_run_when_the_user_commits_and_their_words_are_shown() {
    use std::os::unix::fs::PermissionsExt;
    let sandbox = Sandbox::new();
    let hook = sandbox.root().join(".git/hooks/pre-commit");
    std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
    std::fs::write(
        &hook,
        "#!/bin/sh\necho 'Pint: 2 files to fix' >&2\nexit 1\n",
    )
    .unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    sandbox.write("a.txt", "a\n");
    sandbox.done(Action::StageAll);
    let refused = sandbox.act(Action::Commit {
        message: "x".into(),
        amend: false,
        anyway: false,
    });
    assert_eq!(refused.unwrap_err().to_string(), "Pint: 2 files to fix");
}

#[test]
fn commits_go_to_the_remote_and_come_from_it() {
    let sandbox = Sandbox::with_remote();
    assert_eq!(
        sandbox.done(Action::Push).message,
        "origin/main is up to date."
    );
    sandbox.commit("a.txt", "a\n", "Here");
    assert_eq!(
        sandbox.done(Action::Push).message,
        "Pushed 1 commit to origin/main."
    );
    sandbox.commit_elsewhere("b.txt", "b\n", "There");
    sandbox.commit("c.txt", "c\n", "Here again");
    assert_eq!(sandbox.act(Action::Push).unwrap_err().code(), "behind");
    assert_eq!(
        sandbox.done(Action::Fetch).message,
        "Fetched. 1 new commit to pull."
    );
    sandbox.write("readme.md", "changed\n");
    assert_eq!(
        sandbox.done(Action::Pull).message,
        "Pulled 1 commit from origin/main."
    );
    assert_eq!(sandbox.read("readme.md"), "changed\n");
    let log = sandbox
        .repo()
        .log(&LogQuery {
            limit: 10,
            ..LogQuery::default()
        })
        .unwrap();
    let subjects: Vec<_> = log.commits.iter().map(|c| c.subject.as_str()).collect();
    assert_eq!(subjects, ["Here again", "There", "Here", "First"]);
    assert_eq!(log.unpushed, [log.commits[0].hash.clone()]);
    assert_eq!(sandbox.done(Action::Pull).message, "Already up to date.");
}

#[test]
fn a_new_branch_is_published_under_its_own_name() {
    let sandbox = Sandbox::with_remote();
    sandbox.done(Action::CreateBranch {
        name: "feature/x".into(),
        from: Some("origin/main".into()),
        switch: true,
    });
    assert_eq!(sandbox.repo().status().unwrap().upstream, None);
    assert_eq!(sandbox.act(Action::Pull).unwrap_err().code(), "impossible");
    sandbox.commit("x.txt", "x\n", "X");
    assert_eq!(
        sandbox.done(Action::Push).message,
        "feature/x is on origin now."
    );
    assert_eq!(
        sandbox.repo().status().unwrap().upstream.as_deref(),
        Some("origin/feature/x")
    );
    sandbox.git(&["branch", "-q", "--set-upstream-to=origin/main"]);
    sandbox.commit("y.txt", "y\n", "Y");
    sandbox.done(Action::Push);
    assert_eq!(
        sandbox.git(&["log", "-1", "--format=%s", "origin/main"]),
        "First\n"
    );
}

#[test]
fn a_repository_without_a_remote_says_so() {
    let sandbox = Sandbox::new();
    for action in [Action::Fetch, Action::Pull, Action::Push] {
        assert_eq!(
            sandbox.act(action).unwrap_err().to_string(),
            "This repository has no remote yet. Add one first."
        );
    }
    sandbox.done(Action::AddRemote {
        name: "origin".into(),
        url: "https://me:tok@example.com/a.git".into(),
    });
    let again = Action::AddRemote {
        name: "origin".into(),
        url: "https://example.com/b.git".into(),
    };
    assert_eq!(sandbox.act(again).unwrap_err().code(), "exists");
    assert_eq!(sandbox.repo().remotes()[0].url, "https://example.com/a.git");
    sandbox.done(Action::SetRemote {
        name: "origin".into(),
        url: "git@example.com:a/b.git".into(),
    });
    assert_eq!(sandbox.repo().remotes()[0].normalized, "example.com/a/b");
    sandbox.done(Action::RemoveRemote {
        name: "origin".into(),
    });
    assert!(sandbox.repo().remotes().is_empty());
}

#[test]
fn branches_are_made_switched_renamed_and_deleted() {
    let sandbox = Sandbox::with_remote();
    sandbox.done(Action::CreateBranch {
        name: "one".into(),
        from: None,
        switch: false,
    });
    let twice = Action::CreateBranch {
        name: "one".into(),
        from: None,
        switch: false,
    };
    assert_eq!(sandbox.act(twice).unwrap_err().code(), "exists");
    sandbox.done(Action::Switch {
        branch: "one".into(),
        stash: false,
    });
    sandbox.commit("one.txt", "1\n", "One");
    sandbox.done(Action::RenameBranch {
        from: "one".into(),
        to: "two".into(),
    });
    let delete = |name: &str, force, remote| Action::DeleteBranch {
        name: name.into(),
        force,
        remote,
    };
    assert_eq!(
        sandbox.act(delete("two", true, false)).unwrap_err().code(),
        "impossible"
    );
    sandbox.done(Action::Push);
    sandbox.done(Action::Switch {
        branch: "main".into(),
        stash: false,
    });
    assert_eq!(
        sandbox.act(delete("main", true, false)).unwrap_err().code(),
        "impossible"
    );
    let branches = sandbox.repo().branches().unwrap();
    let two = branches.iter().find(|b| b.name == "two").unwrap();
    assert!(!two.merged && !two.current && !two.gone);
    sandbox.git(&["branch", "-q", "--unset-upstream", "two"]);
    let refused = sandbox.act(delete("two", false, false)).unwrap_err();
    assert_eq!(
        refused.to_string(),
        "two has commits that are in no other branch."
    );
    sandbox.git(&["branch", "-q", "--set-upstream-to=origin/two", "two"]);
    sandbox.done(delete("two", true, true));
    assert!(!sandbox
        .repo()
        .branches()
        .unwrap()
        .iter()
        .any(|b| b.name.ends_with("two")));
}

#[test]
fn a_branch_of_the_remote_gets_one_here() {
    let sandbox = Sandbox::with_remote();
    sandbox.git(&["push", "-q", "origin", "main:refs/heads/team/x"]);
    sandbox.git(&["fetch", "-q"]);
    let switch = |branch: &str| Action::Switch {
        branch: branch.into(),
        stash: false,
    };
    assert_eq!(
        sandbox.done(switch("origin/team/x")).message,
        "You are on team/x."
    );
    assert_eq!(
        sandbox.repo().status().unwrap().upstream.as_deref(),
        Some("origin/team/x")
    );
    sandbox.done(switch("main"));
    sandbox.done(switch("origin/team/x"));
    assert_eq!(
        sandbox.act(switch("nowhere")).unwrap_err().code(),
        "impossible"
    );
    sandbox.done(switch("main"));
    sandbox.done(Action::DeleteRemoteBranch {
        name: "origin/team/x".into(),
    });
    let gone = sandbox
        .repo()
        .branches()
        .unwrap()
        .into_iter()
        .find(|b| b.name == "team/x")
        .unwrap();
    assert!(gone.gone);
}

#[test]
fn changes_in_the_way_of_a_switch_can_be_stashed() {
    let sandbox = Sandbox::new();
    sandbox.diverged();
    sandbox.write("readme.md", "mine\n");
    let switch = |stash| Action::Switch {
        branch: "feature".into(),
        stash,
    };
    let refused = sandbox.act(switch(false)).unwrap_err();
    assert_eq!(
        (refused.code(), refused.detail().as_deref()),
        ("in_the_way", Some("readme.md"))
    );
    sandbox.done(switch(true));
    let stash = sandbox.repo().stashes().unwrap().remove(0);
    assert_eq!(stash.message, "Before switching to feature");
    assert_eq!(stash.branch.as_deref(), Some("main"));
}

#[test]
fn work_is_put_aside_and_brought_back() {
    let sandbox = Sandbox::new();
    assert!(sandbox
        .act(Action::Stash {
            message: String::new(),
            paths: vec![]
        })
        .is_err());
    sandbox.write("readme.md", "changed\n");
    sandbox.write("new.txt", "new\n");
    sandbox.done(Action::Stash {
        message: "Half done".into(),
        paths: vec![],
    });
    assert!(sandbox.repo().status().unwrap().files.is_empty());
    let stash = sandbox.repo().stashes().unwrap().remove(0);
    let files = sandbox.repo().stash_files(&stash.hash).unwrap();
    assert_eq!(
        files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(),
        ["readme.md", "new.txt"]
    );
    let target = DiffTarget::Stash {
        hash: stash.hash.clone(),
    };
    assert_eq!(
        sandbox
            .repo()
            .diff(&target, &DiffOptions::default())
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        sandbox
            .repo()
            .diff(&target, &on(&["new.txt"]))
            .unwrap()
            .len(),
        1
    );
    sandbox.done(Action::StashApply {
        hash: stash.hash.clone(),
        drop: true,
    });
    assert_eq!(sandbox.read("new.txt"), "new\n");
    let gone = sandbox.act(Action::StashDrop { hash: stash.hash });
    assert_eq!(gone.unwrap_err().to_string(), "This stash is gone.");
    sandbox.done(Action::Stash {
        message: String::new(),
        paths: paths(&["new.txt"]),
    });
    let stash = sandbox.repo().stashes().unwrap().remove(0);
    assert_eq!(stash.message, "Changes after “First”");
    assert_eq!(sandbox.read("readme.md"), "changed\n");
    sandbox.done(Action::StashDrop { hash: stash.hash });
}

#[test]
fn a_stash_that_conflicts_stays() {
    let sandbox = Sandbox::new();
    sandbox.write("readme.md", "one\nstashed\nthree\n");
    sandbox.done(Action::Stash {
        message: "x".into(),
        paths: vec![],
    });
    sandbox.commit("readme.md", "one\ncommitted\nthree\n", "Other");
    let hash = sandbox.repo().stashes().unwrap().remove(0).hash;
    let outcome = sandbox.done(Action::StashApply { hash, drop: true });
    assert!(outcome.conflicts);
    let snapshot = sandbox.repo().snapshot().unwrap();
    assert!(snapshot.status.conflicted() && snapshot.operation.is_none());
    assert_eq!(snapshot.status.stashes, 1);
}

#[test]
fn a_merge_in_conflict_is_settled_block_by_block() {
    let sandbox = Sandbox::new();
    sandbox.diverged();
    let outcome = sandbox.done(Action::Merge {
        branch: "feature".into(),
    });
    assert!(outcome.conflicts);
    let snapshot = sandbox.repo().snapshot().unwrap();
    let operation = snapshot.operation.unwrap();
    assert_eq!(operation.kind, OperationKind::Merge);
    assert_eq!(
        (operation.branch.as_deref(), operation.other.as_deref()),
        (Some("main"), Some("feature"))
    );
    assert_eq!(operation.message.as_deref(), Some("Merge branch 'feature'"));
    assert_eq!(
        snapshot.status.files[0].conflict,
        Some(Conflict::BothModified)
    );
    let go_on = Action::Continue {
        message: Some("Merge it".into()),
    };
    assert_eq!(sandbox.act(go_on.clone()).unwrap_err().code(), "conflicts");
    let as_it_is = Action::Resolve {
        path: "readme.md".into(),
        side: Side::AsItIs,
    };
    assert_eq!(sandbox.act(as_it_is).unwrap_err().code(), "impossible");
    let (blocks, digest) = sandbox.repo().conflict("readme.md").unwrap();
    assert_eq!(blocks.len(), 3);
    let settle = |digest: &str, choice| Action::ResolveBlocks {
        path: "readme.md".into(),
        digest: digest.into(),
        choices: vec![choice],
    };
    assert_eq!(
        sandbox
            .act(settle("other", Choice::Ours))
            .unwrap_err()
            .code(),
        "outdated"
    );
    sandbox.done(settle(&digest, Choice::Both));
    assert_eq!(sandbox.read("readme.md"), "one\nOURS\nTHEIRS\nthree\n");
    assert!(!sandbox.repo().status().unwrap().conflicted());
    sandbox.done(Action::Resolve {
        path: "readme.md".into(),
        side: Side::Again,
    });
    assert!(sandbox.repo().status().unwrap().conflicted());
    sandbox.done(Action::Resolve {
        path: "readme.md".into(),
        side: Side::Theirs,
    });
    sandbox.done(go_on);
    let detail = sandbox.repo().commit("HEAD").unwrap();
    assert_eq!(
        (detail.commit.subject.as_str(), detail.commit.parents.len()),
        ("Merge it", 2)
    );
    assert_eq!(detail.files[0].path, "readme.md");
}

#[test]
fn a_merge_can_be_cancelled() {
    let sandbox = Sandbox::new();
    sandbox.diverged();
    sandbox.done(Action::Merge {
        branch: "feature".into(),
    });
    sandbox.done(Action::Abort);
    assert_eq!(sandbox.read("readme.md"), "one\nOURS\nthree\n");
    assert!(sandbox.act(Action::Abort).is_err());
    assert!(sandbox.act(Action::Continue { message: None }).is_err());
}

#[test]
fn a_file_deleted_on_one_side_is_settled_either_way() {
    for (side, there) in [(Side::Ours, false), (Side::Theirs, true)] {
        let sandbox = Sandbox::new();
        sandbox.git(&["switch", "-q", "-c", "feature"]);
        sandbox.commit("readme.md", "changed\n", "Change");
        sandbox.git(&["switch", "-q", "main"]);
        sandbox.git(&["rm", "-q", "readme.md"]);
        sandbox.git(&["commit", "-qm", "Delete"]);
        assert!(
            sandbox
                .done(Action::Merge {
                    branch: "feature".into()
                })
                .conflicts
        );
        assert_eq!(
            sandbox.repo().status().unwrap().files[0].conflict,
            Some(Conflict::DeletedByUs)
        );
        sandbox.done(Action::Resolve {
            path: "readme.md".into(),
            side,
        });
        assert_eq!(sandbox.root().join("readme.md").exists(), there);
        sandbox.done(Action::Continue { message: None });
        assert!(sandbox.repo().snapshot().unwrap().operation.is_none());
    }
}

#[test]
fn a_pull_that_conflicts_goes_on_or_back() {
    let sandbox = Sandbox::with_remote();
    sandbox.commit_elsewhere("readme.md", "one\nTHERE\nthree\n", "There");
    sandbox.commit("readme.md", "one\nHERE\nthree\n", "Here");
    assert!(sandbox.done(Action::Pull).conflicts);
    let snapshot = sandbox.repo().snapshot().unwrap();
    let operation = snapshot.operation.unwrap();
    assert_eq!(operation.kind, OperationKind::Rebase);
    assert_eq!(operation.branch.as_deref(), Some("main"));
    assert_eq!(operation.other.as_deref(), Some("origin/main"));
    assert_eq!(operation.step, Some((1, 1)));
    sandbox.done(Action::Abort);
    assert_eq!(sandbox.read("readme.md"), "one\nHERE\nthree\n");
    assert!(sandbox.done(Action::Pull).conflicts);
    sandbox.done(Action::Resolve {
        path: "readme.md".into(),
        side: Side::Theirs,
    });
    sandbox.done(Action::Continue { message: None });
    assert_eq!(sandbox.git(&["log", "--format=%s"]), "Here\nThere\nFirst\n");
    assert_eq!(sandbox.read("readme.md"), "one\nHERE\nthree\n");
}

#[test]
fn uncommitted_changes_that_conflict_with_a_pull_are_kept_twice() {
    let sandbox = Sandbox::with_remote();
    sandbox.commit_elsewhere("readme.md", "one\nTHERE\nthree\n", "There");
    sandbox.write("readme.md", "one\nHERE\nthree\n");
    let outcome = sandbox.done(Action::Pull);
    assert!(outcome.conflicts, "{outcome:?}");
    assert_eq!(sandbox.repo().stashes().unwrap().len(), 1);
}

#[test]
fn a_commit_is_copied_and_undone() {
    let sandbox = Sandbox::new();
    sandbox.git(&["switch", "-q", "-c", "feature"]);
    sandbox.commit("f.txt", "f\n", "Feature");
    let hash = sandbox.git(&["rev-parse", "HEAD"]).trim().to_owned();
    sandbox.git(&["switch", "-q", "main"]);
    let copy = Action::CherryPick { commit: hash };
    sandbox.done(copy.clone());
    assert!(sandbox.root().join("f.txt").exists());
    assert_eq!(
        sandbox.act(copy).unwrap_err().to_string(),
        "The branch has these changes already."
    );
    assert!(sandbox.repo().snapshot().unwrap().operation.is_none());
    sandbox.done(Action::Revert {
        commit: "HEAD".into(),
    });
    assert!(!sandbox.root().join("f.txt").exists());
    sandbox.git(&["merge", "-q", "--no-ff", "--no-edit", "feature"]);
    sandbox.done(Action::Revert {
        commit: "HEAD".into(),
    });
}

#[test]
fn a_branch_is_promoted_and_comes_back() {
    let sandbox = Sandbox::with_remote();
    sandbox.git(&["switch", "-q", "-c", "develop"]);
    sandbox.commit("d.txt", "d\n", "Develop");
    let promote = Action::Promote {
        from: "develop".into(),
        to: "main".into(),
    };
    sandbox.write("d.txt", "dirty\n");
    assert_eq!(
        sandbox.act(promote.clone()).unwrap_err().code(),
        "in_the_way"
    );
    sandbox.git(&["restore", "d.txt"]);
    sandbox.commit_elsewhere("e.txt", "e\n", "Elsewhere");
    assert_eq!(
        sandbox.done(promote.clone()).message,
        "develop is merged into main and pushed."
    );
    assert_eq!(
        sandbox.repo().status().unwrap().branch.as_deref(),
        Some("develop")
    );
    assert_eq!(
        sandbox.git(&["log", "-1", "--format=%s", "origin/main"]),
        "Merge branch 'develop'\n"
    );
    let compare = sandbox
        .repo()
        .compare("develop", "origin/main")
        .unwrap()
        .unwrap();
    assert_eq!(
        (compare.commits.len(), compare.lost, compare.files.len()),
        (2, 0, 1)
    );
    sandbox.commit("readme.md", "DEVELOP\n", "One");
    sandbox.commit_elsewhere("readme.md", "MAIN\n", "Two");
    let before = sandbox.git(&["rev-parse", "develop"]);
    assert_eq!(sandbox.act(promote).unwrap_err().code(), "impossible");
    let snapshot = sandbox.repo().snapshot().unwrap();
    assert!(snapshot.operation.is_none() && snapshot.status.files.is_empty());
    assert_eq!(sandbox.git(&["rev-parse", "HEAD"]), before);
    assert_eq!(sandbox.repo().compare("0123456789", "main").unwrap(), None);
}

#[test]
fn history_is_searched_paged_and_filtered() {
    let sandbox = Sandbox::new();
    for i in 0..4 {
        sandbox.commit(&format!("dir/{i}.txt"), "x\n", &format!("Add number {i}"));
    }
    let repo = sandbox.repo();
    let query = |q: LogQuery| repo.log(&LogQuery { limit: 3, ..q }).unwrap();
    let page = query(LogQuery::default());
    assert!(page.more && page.commits.len() == 3 && page.unpushed.is_empty());
    let page = query(LogQuery {
        skip: 3,
        ..LogQuery::default()
    });
    assert!(!page.more && page.commits.len() == 2);
    let found = |q: LogQuery| {
        query(q)
            .commits
            .into_iter()
            .map(|c| c.subject)
            .collect::<Vec<_>>()
    };
    assert_eq!(
        found(LogQuery {
            search: Some("NUMBER 2".into()),
            ..LogQuery::default()
        }),
        ["Add number 2"]
    );
    assert_eq!(
        found(LogQuery {
            search: Some(".*".into()),
            ..LogQuery::default()
        }),
        Vec::<String>::new()
    );
    assert_eq!(
        found(LogQuery {
            path: Some("dir/1.txt".into()),
            ..LogQuery::default()
        }),
        ["Add number 1"]
    );
    assert_eq!(
        found(LogQuery {
            author: Some("nobody".into()),
            ..LogQuery::default()
        }),
        Vec::<String>::new()
    );
    let hash = page.commits[0].hash.clone();
    assert_eq!(
        found(LogQuery {
            search: Some(hash[..8].into()),
            ..LogQuery::default()
        }),
        [page.commits[0].subject.clone()]
    );
    for bad in ["--output=/tmp/x", "a..b", "HEAD:readme.md"] {
        assert!(repo
            .log(&LogQuery {
                from: Some(bad.into()),
                ..LogQuery::default()
            })
            .is_err());
        assert!(repo.commit(bad).is_err());
    }
}

#[test]
fn a_repository_is_cloned_with_progress_or_not_at_all() {
    struct Seen(std::sync::Mutex<Vec<String>>);
    impl Watch for Seen {
        fn progress(&self, line: &str) {
            self.0.lock().unwrap().push(line.to_owned());
        }
    }
    let sandbox = Sandbox::with_remote();
    let url = format!("file://{}", sandbox.path("origin.git").display());
    let parent = sandbox.path("");
    let seen = Seen(std::sync::Mutex::default());
    let named = clone(&sandbox.git, &url, &parent, "", &Quiet).unwrap();
    assert_eq!(named, sandbox.path("origin"));
    let root = clone(&sandbox.git, &url, &parent, "copy", &seen).unwrap();
    assert!(root.join("readme.md").exists());
    assert!(seen
        .0
        .lock()
        .unwrap()
        .iter()
        .any(|l| l.contains("Receiving objects")));
    let again = clone(&sandbox.git, &url, &parent, "copy", &Quiet).unwrap_err();
    assert_eq!(again.code(), "exists");
    for name in ["../x", ".git", "-x"] {
        assert!(clone(&sandbox.git, &url, &parent, name, &Quiet).is_err());
    }
    let missing = format!("file://{}", sandbox.path("nothing.git").display());
    assert!(clone(&sandbox.git, &missing, &parent, "nothing", &Quiet).is_err());
    assert!(!sandbox.path("nothing").exists());
}

#[test]
fn stashes_say_what_they_are() {
    for (said, branch, message) in [
        (
            "WIP on main: 1a2b3c4 Add carts",
            Some("main"),
            "Changes after “Add carts”",
        ),
        ("On feature/x: Half: done", Some("feature/x"), "Half: done"),
        ("WIP on (no branch): 1a2b3c4 X", None, "Changes after “X”"),
        ("autostash", None, "autostash"),
    ] {
        let stash = stash(0, "abc", "5", said);
        assert_eq!(
            (stash.branch.as_deref(), stash.message.as_str()),
            (branch, message)
        );
    }
}
