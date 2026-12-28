//! End-to-end: exercise `site_scope::served_root` against a real daemon booted on
//! a tempdir, mirroring `cli_e2e.rs`'s pattern. Covers the site-scoping
//! behavior the unit tests in `wp_shim.rs` can't reach without a real
//! `ListSites` response: a cwd inside a registered site whose pinned PHP is
//! (or isn't) installed.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

#[cfg(unix)]
mod tests {
    use std::time::Duration;

    use tokio::sync::watch;

    use cipi_core::PhpVersion;
    use cipi_ipc::Request;
    use cipi_local::site_scope::served_root;

    fn make_dirs(tmp: &std::path::Path) -> cipi_platform::PlatformDirs {
        cipi_platform::PlatformDirs {
            config: tmp.join("c"),
            data: tmp.join("d"),
            state: tmp.join("s"),
            cache: tmp.join("ca"),
            runtime: tmp.join("r"),
        }
    }

    /// Two distinct, currently-free, non-zero ports (see `cli_e2e.rs`'s
    /// identical helper for why: `validate()` rejects port 0 / equal ports).
    fn valid_config() -> cipi_config::Config {
        let a = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let b = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let (pa, pb) = (
            a.local_addr().unwrap().port(),
            b.local_addr().unwrap().port(),
        );
        drop(a);
        drop(b);
        let mut cfg = cipi_config::Config::default();
        cfg.ports.http = pa;
        cfg.ports.https = pb;
        cfg.dns_port = 0;
        cfg
    }

    /// Lay down a fake, executable-looking PHP CLI binary at the path
    /// `shim::cli_binary` expects, so `site_scope` sees the pinned version as
    /// "installed" without needing a real PHP build.
    fn fake_php_cli(dirs: &cipi_platform::PlatformDirs, version: PhpVersion) {
        let bin = dirs
            .data
            .join("php")
            .join(format!("php-{}.{}", version.major, version.minor))
            .join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join("php"), b"#!/bin/sh\n").unwrap();
    }

    /// Run `served_root` on a blocking-pool thread - it builds its own ad-hoc
    /// tokio runtime internally, which panics if called from inside this
    /// test's own async runtime.
    async fn served_root_of(
        dirs: cipi_platform::PlatformDirs,
        cwd: std::path::PathBuf,
    ) -> Option<std::path::PathBuf> {
        tokio::task::spawn_blocking(move || served_root(&dirs, &cwd))
            .await
            .unwrap()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[allow(clippy::too_many_lines)]
    async fn served_root_against_a_real_daemon() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = make_dirs(tmp.path());
        let cfg_path = dirs.config.join("cipi.toml");

        let installed_php = PhpVersion::new(8, 3);
        let missing_php = PhpVersion::new(7, 4);
        fake_php_cli(&dirs, installed_php);

        let scoped_dir = tmp.path().join("blog");
        std::fs::create_dir_all(scoped_dir.join("wp-content")).unwrap();
        let unscoped_dir = tmp.path().join("elsewhere");
        std::fs::create_dir_all(&unscoped_dir).unwrap();
        let missing_php_dir = tmp.path().join("legacy");
        std::fs::create_dir_all(&missing_php_dir).unwrap();

        let daemon =
            cipid::startup::bring_up_with_dirs(dirs.clone(), valid_config(), cfg_path.clone())
                .await
                .expect("bring_up_with_dirs");
        let sock = dirs.runtime.join("cipi.sock");

        let (shutdown_tx, shutdown_rx) = watch::channel(false);
        let state = daemon.state.clone();
        let ipc_task = tokio::spawn(cipid::ipc_server::run(
            daemon.ipc_listener,
            state,
            shutdown_rx,
        ));
        let keep_alive = (
            daemon.lock,
            daemon.dns_bound,
            daemon.http_listener,
            daemon.https_listener,
            daemon.php_manager,
        );
        tokio::time::sleep(Duration::from_millis(100)).await;

        // Link "blog" and pin it to the installed PHP version.
        let req = cipi_local::resolve_link(Some("blog"), Some(&scoped_dir)).expect("resolve_link");
        assert!(matches!(
            cipi_local::transport::exchange_at(&sock, &req)
                .await
                .unwrap(),
            cipi_ipc::Response::Ok
        ));
        assert!(matches!(
            cipi_local::transport::exchange_at(
                &sock,
                &Request::SetPhp {
                    name: "blog".into(),
                    version: installed_php,
                },
            )
            .await
            .unwrap(),
            cipi_ipc::Response::Ok
        ));

        // Link "legacy" and pin it to a version with no fake binary laid down.
        let req =
            cipi_local::resolve_link(Some("legacy"), Some(&missing_php_dir)).expect("resolve_link");
        assert!(matches!(
            cipi_local::transport::exchange_at(&sock, &req)
                .await
                .unwrap(),
            cipi_ipc::Response::Ok
        ));
        assert!(matches!(
            cipi_local::transport::exchange_at(
                &sock,
                &Request::SetPhp {
                    name: "legacy".into(),
                    version: missing_php,
                },
            )
            .await
            .unwrap(),
            cipi_ipc::Response::Ok
        ));

        // cwd inside the scoped site (a subdirectory, not the root itself) ->
        // its canonical served root. `served_root` builds its own ad-hoc tokio runtime internally (the
        // production caller, `run()`, has none of its own); run it on a
        // blocking-pool thread so it isn't nested inside this test's own
        // runtime.
        let cwd = std::fs::canonicalize(scoped_dir.join("wp-content")).unwrap();
        assert_eq!(
            served_root_of(dirs.clone(), cwd).await,
            Some(std::fs::canonicalize(&scoped_dir).unwrap())
        );

        // A site whose WordPress files live under a web_subpath (e.g. via
        // `cipi-local root <name> <path>`) -> the served root, not the bare
        // document root, is what gets resolved and passed to wp-cli.
        let sub_dir = tmp.path().join("sub");
        std::fs::create_dir_all(sub_dir.join("public")).unwrap();
        let req = cipi_local::resolve_link(Some("sub"), Some(&sub_dir)).expect("resolve_link");
        assert!(matches!(
            cipi_local::transport::exchange_at(&sock, &req)
                .await
                .unwrap(),
            cipi_ipc::Response::Ok
        ));
        assert!(matches!(
            cipi_local::transport::exchange_at(
                &sock,
                &Request::SetPhp {
                    name: "sub".into(),
                    version: installed_php,
                },
            )
            .await
            .unwrap(),
            cipi_ipc::Response::Ok
        ));
        assert!(matches!(
            cipi_local::transport::exchange_at(
                &sock,
                &Request::SetWebRoot {
                    name: "sub".into(),
                    path: Some("public".into()),
                },
            )
            .await
            .unwrap(),
            cipi_ipc::Response::Ok
        ));
        let cwd = std::fs::canonicalize(sub_dir.join("public")).unwrap();
        assert_eq!(
            served_root_of(dirs.clone(), cwd).await,
            Some(std::fs::canonicalize(sub_dir.join("public")).unwrap())
        );

        // A site whose served root doesn't exist on disk (an unbuilt `public/`)
        // has none, which is how the `wp` shim knows to decline scoping rather
        // than aim `--path=` at the project root, where WordPress isn't served
        // from.
        //
        // `SetWebRoot` validates that the directory exists, so the subpath is
        // set while `public/` is present and the directory removed afterwards -
        // which is the only way to reach this state, and matches the real case
        // (a `public/` that was deleted, or never built after a fresh clone).
        let unbuilt_dir = tmp.path().join("unbuilt");
        std::fs::create_dir_all(unbuilt_dir.join("public")).unwrap();
        let req =
            cipi_local::resolve_link(Some("unbuilt"), Some(&unbuilt_dir)).expect("resolve_link");
        assert!(matches!(
            cipi_local::transport::exchange_at(&sock, &req)
                .await
                .unwrap(),
            cipi_ipc::Response::Ok
        ));
        assert!(matches!(
            cipi_local::transport::exchange_at(
                &sock,
                &Request::SetPhp {
                    name: "unbuilt".into(),
                    version: installed_php,
                },
            )
            .await
            .unwrap(),
            cipi_ipc::Response::Ok
        ));
        assert!(matches!(
            cipi_local::transport::exchange_at(
                &sock,
                &Request::SetWebRoot {
                    name: "unbuilt".into(),
                    path: Some("public".into()),
                },
            )
            .await
            .unwrap(),
            cipi_ipc::Response::Ok
        ));
        std::fs::remove_dir(unbuilt_dir.join("public")).unwrap();
        let cwd = std::fs::canonicalize(&unbuilt_dir).unwrap();
        assert_eq!(
            served_root_of(dirs.clone(), cwd).await,
            None,
            "a served root that isn't on disk must not fall back to the document root"
        );

        // cwd inside a site pinned to a PHP version with no installed binary: the
        // folder is still known, `php_choice` is what reports the version.
        let cwd = std::fs::canonicalize(&missing_php_dir).unwrap();
        assert_eq!(served_root_of(dirs.clone(), cwd.clone()).await, Some(cwd));

        // cwd outside every registered site.
        let cwd = std::fs::canonicalize(&unscoped_dir).unwrap();
        assert_eq!(served_root_of(dirs.clone(), cwd).await, None);

        shutdown_tx.send_replace(true);
        let _ = tokio::time::timeout(Duration::from_secs(5), ipc_task).await;
        drop(keep_alive);
    }
}
