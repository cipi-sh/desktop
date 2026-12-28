//! End-to-end: which PHP the real `php` and `composer` commands start, in the
//! terminal they are typed in. Spawns the built `cipi-local` under its shim names
//! against a faked home with stub PHP builds and no daemon: this terminal's
//! version, then the folder's site's, then the global default, and no choice
//! leaking into another terminal. Linux-only because each terminal is a session
//! of its own, started with util-linux's `setsid`.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

#[cfg(target_os = "linux")]
mod tests {
    use std::fs;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use std::path::{Path, PathBuf};
    use std::process::Command;

    use cipi_config::{Config, SiteOverride};
    use cipi_core::{PhpVersion, Site};
    use cipi_platform::PlatformDirs;

    struct Home {
        _tmp: tempfile::TempDir,
        root: PathBuf,
        dirs: PlatformDirs,
    }

    impl Home {
        /// PHP 8.5 (the default), 8.4, 8.3 and 7.4 installed; the linked site
        /// `blog` pinned to 8.3 with the site `docs`, which follows the default,
        /// inside it; a parked folder with `shop` pinned to 8.4 and `plain`,
        /// which follows the default; and `old`, pinned to 8.2, not installed.
        fn new() -> Self {
            let tmp = tempfile::tempdir().unwrap();
            let root = fs::canonicalize(tmp.path()).unwrap().join("home");
            let dirs = PlatformDirs::for_user(&root, 0);
            for minor in ["8.5", "8.4", "8.3", "7.4"] {
                let bin = dirs.data.join(format!("php/php-{minor}/bin"));
                fs::create_dir_all(&bin).unwrap();
                let php = bin.join("php");
                fs::write(&php, format!("#!/bin/sh\necho \"{minor} $*\"\n")).unwrap();
                fs::set_permissions(&php, fs::Permissions::from_mode(0o755)).unwrap();
            }
            let composer = dirs.data.join("tools/composer");
            fs::create_dir_all(&composer).unwrap();
            fs::write(composer.join("composer.phar"), "").unwrap();
            let bin = dirs.data.join("bin");
            fs::create_dir_all(&bin).unwrap();
            for name in ["cipi-local", "php", "composer"] {
                symlink(env!("CARGO_BIN_EXE_cipi-local"), bin.join(name)).unwrap();
            }

            for dir in [
                "blog/app",
                "blog/docs",
                "Sites/shop/public",
                "Sites/plain",
                "old",
                "elsewhere",
            ] {
                fs::create_dir_all(root.join(dir)).unwrap();
            }
            symlink(root.join("blog"), root.join("shortcut")).unwrap();
            let mut cfg = Config::default();
            cfg.php.default = PhpVersion::new(8, 5);
            let linked = |name: &str, dir: &str, minor: u8| {
                Site::linked(name, root.join(dir), PhpVersion::new(8, minor)).unwrap()
            };
            let mut docs = linked("docs", "blog/docs", 5);
            docs.set_php_pinned(false);
            cfg.linked = vec![linked("blog", "blog", 3), docs, linked("old", "old", 2)];
            let parked = root.join("Sites").to_string_lossy().into_owned();
            cfg.overrides.insert(
                format!("{parked}/shop"),
                SiteOverride {
                    php: Some(PhpVersion::new(8, 4)),
                    ..SiteOverride::default()
                },
            );
            cfg.parked.paths.insert(parked);
            fs::create_dir_all(&dirs.config).unwrap();
            cfg.save(&dirs.config.join("cipi.toml")).unwrap();
            Self {
                _tmp: tmp,
                root,
                dirs,
            }
        }

        /// Open a terminal, run `script` in it with Cipi first on `PATH`, close
        /// it, and return what it printed.
        fn terminal(&self, script: &str) -> String {
            self.terminal_with_path(script, &self.dirs.data.join("bin"))
        }

        fn terminal_with_path(&self, script: &str, first: &Path) -> String {
            let out = Command::new("setsid")
                .args(["--wait", "/bin/sh", "-c", &format!("exec 2>&1\n{script}")])
                .env_clear()
                .env("LC_ALL", "en_US.UTF-8")
                .env("HOME", &self.root)
                .env("PATH", format!("{}:/usr/bin:/bin", first.display()))
                .current_dir(&self.root)
                .output()
                .expect("setsid");
            String::from_utf8(out.stdout).unwrap()
        }

        /// A `cipi-local` that is found even when Cipi isn't first on `PATH`.
        fn cipi(&self) -> String {
            format!("'{}'", self.dirs.data.join("bin/cipi-local").display())
        }
    }

    #[test]
    fn php_and_composer_follow_the_folder() {
        let home = Home::new();
        for (dir, want) in [
            ("elsewhere", "8.5"),
            ("blog", "8.3"),
            ("blog/app", "8.3"),
            ("shortcut/app", "8.3"),
            ("blog/docs", "8.5"),
            ("Sites", "8.5"),
            ("Sites/shop/public", "8.4"),
            ("Sites/plain", "8.5"),
        ] {
            let out = home.terminal(&format!("cd {dir} && php -v && composer install"));
            let lines: Vec<&str> = out.lines().collect();
            assert_eq!(lines[0], format!("{want} -v"), "{dir}: {out}");
            assert!(lines[1].starts_with(want), "{dir}: {out}");
            assert!(lines[1].ends_with("composer.phar install"), "{dir}: {out}");
        }
    }

    #[test]
    fn a_pinned_version_that_is_missing_stops_php() {
        let home = Home::new();
        let out = home.terminal("cd old; php -v; echo \"exit $?\"");
        assert!(out.contains("cipi-local install php 8.2"), "{out}");
        assert!(out.ends_with("exit 1\n"), "{out}");
    }

    #[test]
    fn a_terminals_version_applies_at_once_everywhere_in_it_and_nowhere_else() {
        let home = Home::new();
        let out = home.terminal(
            "cipi-local use 8.4 --terminal && php -v && cd blog && php -v && composer show \
             && sh -c 'php nested' && cipi-local which php",
        );
        let lines: Vec<&str> = out.lines().collect();
        assert!(lines[0].contains("8.4"), "{out}");
        assert_eq!(lines[1..3], ["8.4 -v", "8.4 -v"], "{out}");
        assert!(lines[3].starts_with("8.4 "), "{out}");
        assert_eq!(lines[4], "8.4 nested", "{out}");
        assert!(lines[5].ends_with("php-8.4/bin/php"), "{out}");
        assert_eq!(home.terminal("php -v"), "8.5 -v\n");

        let out = home.terminal(
            "cd blog; cipi-local use 7.4 -t >/dev/null; php -v; \
             cipi-local use --default --terminal >/dev/null; php -v",
        );
        assert_eq!(out, "7.4 -v\n8.3 -v\n");
    }

    #[test]
    fn a_terminal_can_only_be_set_to_an_installed_version() {
        let home = Home::new();
        for (args, want) in [
            ("8.1 --terminal", "cipi-local install php 8.1"),
            ("nope --terminal", "invalid PHP version"),
            ("--terminal", "say which PHP version"),
            ("--default", "say which PHP version"),
            ("8.4 --terminal --default", "say which PHP version"),
        ] {
            let out = home.terminal(&format!("cipi-local use {args}; echo \"exit $?\"; php -v"));
            assert!(out.contains(want), "{args}: {out}");
            assert!(out.ends_with("exit 2\n8.5 -v\n"), "{args}: {out}");
        }
    }

    #[test]
    fn use_alone_says_what_runs_here_and_why() {
        let home = Home::new();
        let out = home.terminal("cd blog && cipi-local use");
        assert!(out.starts_with("`php` here is PHP 8.3"), "{out}");
        assert!(out.contains("blog"), "{out}");
        assert!(out.contains("cipi-local use 8.5 --terminal"), "{out}");
        assert!(out.contains("8.5, 8.4, 8.3, 7.4"), "{out}");

        let out = home.terminal("cd Sites/shop && cipi-local --json use");
        let value: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(value["version"], "8.4");
        assert_eq!(value["site"], "shop");
        assert_eq!(value["source"], "site");
        assert_eq!(value["default"], "8.5");
        assert_eq!(value["php_on_path"], "cipi");
    }

    #[test]
    fn use_says_so_when_another_programs_php_answers() {
        let home = Home::new();
        let theirs = home.root.join("theirs");
        fs::create_dir_all(&theirs).unwrap();
        fs::write(theirs.join("php"), "#!/bin/sh\necho theirs\n").unwrap();
        let out = home.terminal_with_path(&format!("{} use 8.4 --terminal", home.cipi()), &theirs);
        assert!(out.contains(theirs.join("php").to_str().unwrap()), "{out}");
        assert!(out.contains("cipi-local path install --first"), "{out}");
    }

    /// `.` is replaced before the request goes out, so outside every site it
    /// fails here and inside one it gets as far as the daemon.
    #[test]
    fn dot_is_the_site_of_the_folder() {
        let home = Home::new();
        let out = home.terminal("cd elsewhere; cipi-local use . 8.4; echo \"exit $?\"");
        assert!(out.contains("isn't in a site"), "{out}");
        assert!(out.ends_with("exit 2\n"), "{out}");
        let out = home.terminal("cd blog/app; cipi-local use . 8.4; echo \"exit $?\"");
        assert!(out.ends_with("exit 69\n"), "{out}");
    }
}
