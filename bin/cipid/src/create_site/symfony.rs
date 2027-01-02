//! Symfony scaffolding: `composer create-project symfony/skeleton`, then the
//! pack for what it is going to be.
//!
//! It does what `symfony new --webapp` does, without the Symfony CLI. The
//! database is provisioned by [`super::laravel_rust`], and what belongs to this
//! computer (the database, the mail, the address) goes to `.env.local`, which
//! Symfony reads after `.env` and keeps out of Git.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use cipi_i18n::tr;
use cipi_ipc::{CreateSiteSpec, SymfonyDatabase, SymfonyKind, SymfonyOptions};
use tokio::sync::watch;

use super::laravel_rust::{self, Provisioned};
use super::{Composer, Outcome, StreamedOutcome, STEP_TIMEOUT};
use crate::state::DaemonState;
use crate::tools;

const SKELETON: &str = "symfony/skeleton";

/// The pack that makes the skeleton what it is going to be. They are names of
/// Symfony Flex, which the skeleton has.
fn pack(kind: SymfonyKind) -> Option<&'static str> {
    match kind {
        SymfonyKind::Web => Some("webapp"),
        SymfonyKind::Api => Some("api"),
        SymfonyKind::Minimal => None,
    }
}

/// The service behind a database, when it is one.
fn service(db: SymfonyDatabase) -> Option<&'static str> {
    match db {
        SymfonyDatabase::Sqlite => None,
        SymfonyDatabase::Postgres => Some("postgres"),
        SymfonyDatabase::Mysql => Some("mysql"),
        SymfonyDatabase::Mariadb => Some("mariadb"),
    }
}

/// `7.4` as Composer wants it. `None` for anything that is not a version.
fn constraint(version: &str) -> Option<String> {
    let (major, minor) = version.split_once('.')?;
    let number = |n: &str| (1..=2).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit());
    (number(major) && number(minor)).then(|| format!("{version}.*"))
}

/// A version in three parts: Doctrine refuses a `MariaDB` with fewer.
fn three_parts(version: &str) -> String {
    let numbers: Vec<&str> = version
        .split('.')
        .map(|p| {
            let end = p.bytes().take_while(u8::is_ascii_digit).count();
            p.get(..end).filter(|p| !p.is_empty()).unwrap_or("0")
        })
        .chain(std::iter::repeat("0"))
        .take(3)
        .collect();
    numbers.join(".")
}

/// The `DATABASE_URL` of Doctrine.
fn database_url(db: SymfonyDatabase, port: u16, name: &str, version: Option<&str>) -> String {
    let server = |made: &str| {
        version.map_or_else(String::new, |v| {
            format!("serverVersion={}{made}&", three_parts(v))
        })
    };
    match db {
        SymfonyDatabase::Sqlite => {
            "sqlite:///%kernel.project_dir%/var/data_%kernel.environment%.db".to_owned()
        }
        SymfonyDatabase::Postgres => format!(
            "postgresql://postgres@127.0.0.1:{port}/{name}?{}charset=utf8",
            server("")
        ),
        SymfonyDatabase::Mysql => format!(
            "mysql://root@127.0.0.1:{port}/{name}?{}charset=utf8mb4",
            server("")
        ),
        SymfonyDatabase::Mariadb => format!(
            "mysql://root@127.0.0.1:{port}/{name}?{}charset=utf8mb4",
            server("-MariaDB")
        ),
    }
}

/// What is of this computer, as `.env.local`. Only what `.env` has is set:
/// the rest belongs to packages that are not there.
fn env_local(env: &str, url: &str, database: Option<&str>, mail: Option<u16>) -> String {
    let has = |key: &str| {
        env.lines().any(|l| {
            l.trim_start()
                .strip_prefix(key)
                .is_some_and(|r| r.starts_with('='))
        })
    };
    let mut lines =
        vec!["# What is of this computer, written by Cipi. Git does not see it.".to_owned()];
    if has("DEFAULT_URI") {
        lines.push(format!("DEFAULT_URI={url}"));
    }
    if let Some(database) = database.filter(|_| has("DATABASE_URL")) {
        lines.push(format!("DATABASE_URL=\"{database}\""));
    }
    if let Some(port) = mail.filter(|_| has("MAILER_DSN")) {
        lines.push(format!("MAILER_DSN=smtp://127.0.0.1:{port}"));
    }
    lines.join("\n") + "\n"
}

/// What every step runs with.
struct Ready {
    composer: PathBuf,
    composer_home: PathBuf,
    path_env: OsString,
}

/// Every phase of a Symfony create, from Preflight to Registering.
pub(super) async fn run(
    id: &str,
    name: &str,
    spec: &CreateSiteSpec,
    options: &SymfonyOptions,
    job_dir: &Path,
    state: &Arc<DaemonState>,
    mut cancel_rx: watch::Receiver<bool>,
) -> Outcome {
    let project_dir = spec.parent_dir.join(name);
    state.jobs.set_phase(id, "Preflight").await;
    let ready = match preflight(spec, options, &project_dir, job_dir, state).await {
        Ok(ready) => ready,
        Err(msg) => return Outcome::Failed(msg),
    };
    if super::is_cancelled(&cancel_rx) {
        return Outcome::Cancelled;
    }

    // Without a pack there is no Doctrine to give a database to.
    let wanted = options.database.filter(|_| pack(options.kind).is_some());
    let db = match wanted.and_then(service) {
        Some(service) => {
            match laravel_rust::provision(id, name, service, state, &cancel_rx).await {
                Ok(db) => Some(db),
                Err(outcome) => return outcome,
            }
        }
        None => None,
    };

    let build = Build {
        id,
        name,
        spec,
        options,
        ready: &ready,
        project_dir: &project_dir,
        database: wanted,
        db: db.as_ref(),
        state,
    };
    if let Err(outcome) = build.run(&mut cancel_rx).await {
        laravel_rust::rollback_owned(&project_dir, db.as_ref(), state).await;
        return outcome;
    }

    state.jobs.set_phase(id, "Registering").await;
    if let Err(msg) =
        super::registration::register(name, &spec.parent_dir, &project_dir, spec, state).await
    {
        return Outcome::Failed(tr!(
            state.lang(),
            "daemon-create-registration-failed",
            error = msg
        ));
    }
    let host = format!("{name}.{}", state.config.lock().await.tld.as_str());
    let url = crate::public_url::browser_url(state, &host, spec.secure).await;
    state
        .jobs
        .push_log(id, tr!(state.lang(), "daemon-create-serving", url = url))
        .await;
    Outcome::Succeeded
}

/// Everything that can fail cheaply, before anything is made.
async fn preflight(
    spec: &CreateSiteSpec,
    options: &SymfonyOptions,
    project_dir: &Path,
    job_dir: &Path,
    state: &Arc<DaemonState>,
) -> Result<Ready, String> {
    let dirs = &state.dirs;
    let lang = state.lang();
    if let Some(version) = &options.version {
        if constraint(version).is_none() {
            return Err(tr!(
                lang,
                "daemon-create-symfony-version",
                version = version.as_str()
            ));
        }
    }
    let php_cli = crate::php_install::cli_binary_path(dirs, spec.php);
    if !php_cli.is_file() {
        return Err(tr!(
            lang,
            "daemon-create-php-not-installed",
            version = format!("{}.{}", spec.php.major, spec.php.minor)
        ));
    }
    let user_dirs = tools::external::resolve_user_path()
        .await
        .unwrap_or_default();
    let data_bin = tools::bin_dir(dirs);
    let phar = tools::composer::phar_path(dirs);
    let Some(composer) = super::resolve_composer(&phar, &user_dirs, &data_bin, &dirs.data) else {
        return Err(tr!(lang, "daemon-create-composer-missing"));
    };
    super::check_target_dir(lang, project_dir)?;
    super::probe_writable(lang, &spec.parent_dir)?;

    let job_bin = super::build_job_bin(lang, job_dir, &php_cli, composer.managed_phar())?;
    let cargo_bin = tools::rustup::cargo_bin_if_present();
    Ok(Ready {
        path_env: super::composed_path(&job_bin, None, &data_bin, &user_dirs, cargo_bin.as_deref()),
        composer: match composer {
            Composer::Managed(_) => job_bin.join("composer"),
            Composer::External(bin) => bin,
        },
        composer_home: tools::laravel::composer_home(dirs),
    })
}

/// The steps after which a failure takes everything away again.
struct Build<'a> {
    id: &'a str,
    name: &'a str,
    spec: &'a CreateSiteSpec,
    options: &'a SymfonyOptions,
    ready: &'a Ready,
    project_dir: &'a Path,
    database: Option<SymfonyDatabase>,
    db: Option<&'a Provisioned>,
    state: &'a Arc<DaemonState>,
}

impl Build<'_> {
    async fn run(&self, cancel_rx: &mut watch::Receiver<bool>) -> Result<(), Outcome> {
        let jobs = &self.state.jobs;
        let lang = self.state.lang();
        jobs.set_phase(self.id, "Scaffolding").await;
        self.composer(
            &self.spec.parent_dir,
            &create_args(self.name, self.options.version.as_deref()),
            cancel_rx,
        )
        .await?;
        if !self.project_dir.join("composer.json").is_file() {
            return Err(Outcome::Failed(tr!(
                lang,
                "daemon-create-composer-no-project",
                path = self.project_dir.display().to_string()
            )));
        }
        // The recipes would add a compose.yaml for what Cipi runs.
        let words = |line: &str| line.split(' ').map(str::to_owned).collect::<Vec<_>>();
        self.composer(
            self.project_dir,
            &words("config --json extra.symfony.docker false"),
            cancel_rx,
        )
        .await?;
        if let Some(pack) = pack(self.options.kind) {
            jobs.set_phase(self.id, "Installing packages").await;
            self.composer(
                self.project_dir,
                &words(&format!("require --no-interaction --no-ansi {pack}")),
                cancel_rx,
            )
            .await?;
        }
        jobs.set_phase(self.id, "Configuring").await;
        self.configure().await.map_err(Outcome::Failed)?;
        if self.options.git {
            self.git(cancel_rx).await?;
        }
        Ok(())
    }

    async fn composer(
        &self,
        cwd: &Path,
        args: &[String],
        cancel_rx: &mut watch::Receiver<bool>,
    ) -> Result<(), Outcome> {
        let mut command = tokio::process::Command::new(&self.ready.composer);
        command
            .args(args)
            .current_dir(cwd)
            .env("PATH", &self.ready.path_env)
            .env("COMPOSER_HOME", &self.ready.composer_home)
            .env("COMPOSER_NO_INTERACTION", "1");
        self.state
            .jobs
            .push_log(self.id, format!("$ composer {}", args.join(" ")))
            .await;
        match super::run_command_streamed(
            self.id,
            command,
            "composer",
            None,
            STEP_TIMEOUT,
            self.state,
            cancel_rx,
        )
        .await
        {
            StreamedOutcome::Ok => Ok(()),
            StreamedOutcome::Failed(msg) => Err(Outcome::Failed(msg)),
            StreamedOutcome::Cancelled => Err(Outcome::Cancelled),
        }
    }

    async fn configure(&self) -> Result<(), String> {
        let (tld, mail, version) = {
            let config = self.state.config.lock().await;
            let version = self
                .db
                .and_then(|db| config.services.instances.get(db.def.id()))
                .and_then(|i| i.version.clone());
            (
                config.tld.as_str().to_owned(),
                config.mail.enabled.then_some(config.mail.port),
                version,
            )
        };
        let host = format!("{}.{tld}", self.name);
        let url = crate::public_url::site_url(self.state, &host, self.spec.secure).await;
        let (port, name) = self.db.map_or((0, ""), |db| (db.port, db.name.as_str()));
        let database = self
            .database
            .map(|db| database_url(db, port, name, version.as_deref()));
        let env = std::fs::read_to_string(self.project_dir.join(".env")).unwrap_or_default();
        let at = self.project_dir.join(".env.local");
        std::fs::write(&at, env_local(&env, &url, database.as_deref(), mail)).map_err(|e| {
            tr!(
                self.state.lang(),
                "daemon-create-write-env-failed",
                error = format!("{}: {e}", at.display())
            )
        })
    }

    /// The first commit, as the installers of the others do. A site without it
    /// is still a good one, so a failure is only told.
    async fn git(&self, cancel_rx: &mut watch::Receiver<bool>) -> Result<(), Outcome> {
        for args in [
            &["init", "-q", "-b", "main"][..],
            &["add", "."],
            &["commit", "-q", "-m", "Start from Symfony"],
        ] {
            let mut command = tokio::process::Command::new("git");
            command
                .args(args)
                .current_dir(self.project_dir)
                .env("PATH", &self.ready.path_env)
                .env("GIT_TERMINAL_PROMPT", "0");
            self.state
                .jobs
                .push_log(self.id, format!("$ git {}", args.join(" ")))
                .await;
            match super::run_command_streamed(
                self.id,
                command,
                "git",
                None,
                STEP_TIMEOUT,
                self.state,
                cancel_rx,
            )
            .await
            {
                StreamedOutcome::Ok => {}
                StreamedOutcome::Failed(msg) => {
                    self.state.jobs.push_log(self.id, msg).await;
                    return Ok(());
                }
                StreamedOutcome::Cancelled => return Err(Outcome::Cancelled),
            }
        }
        Ok(())
    }
}

/// The arguments that make the skeleton. Without a version Composer takes the
/// newest one the PHP of the site can run.
fn create_args(name: &str, version: Option<&str>) -> Vec<String> {
    [
        "create-project",
        "--no-interaction",
        "--no-ansi",
        "--prefer-dist",
        SKELETON,
        name,
    ]
    .into_iter()
    .map(str::to_owned)
    .chain(version.and_then(constraint))
    .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    #[test]
    fn asks_for_the_version_that_was_chosen() {
        assert_eq!(
            create_args("shop", Some("7.4")).join(" "),
            "create-project --no-interaction --no-ansi --prefer-dist symfony/skeleton shop 7.4.*"
        );
        assert!(create_args("shop", None).ends_with(&["shop".to_owned()]));
        for bad in ["", "7", "7.4.1", "^7.4", "7.x", "7.4 --x", "dev-main"] {
            assert_eq!(constraint(bad), None, "{bad}");
        }
    }

    #[test]
    fn says_where_the_database_is() {
        use SymfonyDatabase as D;
        assert_eq!(
            database_url(D::Postgres, 5433, "shop", Some("17.2")),
            "postgresql://postgres@127.0.0.1:5433/shop?serverVersion=17.2.0&charset=utf8"
        );
        assert_eq!(
            database_url(D::Mariadb, 3306, "shop", Some("11.4")),
            "mysql://root@127.0.0.1:3306/shop?serverVersion=11.4.0-MariaDB&charset=utf8mb4"
        );
        assert_eq!(
            database_url(D::Mysql, 3306, "shop", None),
            "mysql://root@127.0.0.1:3306/shop?charset=utf8mb4"
        );
        assert!(database_url(D::Sqlite, 0, "", None).starts_with("sqlite:///%kernel.project_dir%/"));
        assert_eq!(three_parts("8.4.7-1"), "8.4.7");
    }

    #[test]
    fn writes_only_what_the_project_has() {
        let env = "APP_ENV=dev\nDEFAULT_URI=http://localhost\n# DATABASE_URL=\"mysql://x\"\nDATABASE_URL=\"postgresql://x\"\nMAILER_DSN=null://null\n";
        assert_eq!(
            env_local(env, "https://shop.test", Some("sqlite:///x"), Some(2525)),
            "# What is of this computer, written by Cipi. Git does not see it.\nDEFAULT_URI=https://shop.test\nDATABASE_URL=\"sqlite:///x\"\nMAILER_DSN=smtp://127.0.0.1:2525\n"
        );
        let bare = env_local(
            "APP_ENV=dev\n",
            "http://a.test",
            Some("sqlite:///x"),
            Some(1),
        );
        assert_eq!(bare.lines().count(), 1, "{bare}");
    }

    /// A PHP that answers for Composer: it makes a project, and remembers what
    /// it was asked.
    #[cfg(unix)]
    async fn create(tmp: &Path, options: SymfonyOptions, fails_at: &str) -> (Outcome, String) {
        use super::super::laravel_rust::test_fixture::executable;
        let state = Arc::new(crate::test_support::state_in(tmp));
        let php = cipi_core::PhpVersion::new(8, 4);
        let bin = crate::php_install::cli_binary_path(&state.dirs, php);
        std::fs::create_dir_all(bin.parent().unwrap()).unwrap();
        let asked = tmp.join("asked");
        executable(
            &bin,
            &format!(
                "echo \"$@\" >> '{}'\ncase \"$*\" in *'{fails_at}'*) echo nope >&2; exit 1;; *create-project*) mkdir -p shop && echo '{{}}' > shop/composer.json && printf 'DEFAULT_URI=x\\nDATABASE_URL=x\\nMAILER_DSN=x\\n' > shop/.env;; esac",
                asked.display()
            ),
        );
        let phar = tools::composer::phar_path(&state.dirs);
        std::fs::create_dir_all(phar.parent().unwrap()).unwrap();
        std::fs::write(&phar, "").unwrap();
        let parent = tmp.join("Sites");
        std::fs::create_dir_all(&parent).unwrap();
        let spec = CreateSiteSpec {
            name: "shop".to_owned(),
            parent_dir: parent,
            php,
            secure: false,
            framework: cipi_ipc::Framework::Symfony {
                options: options.clone(),
            },
        };
        let (id, cancel) = state.jobs.create().await;
        let out = run(
            &id,
            "shop",
            &spec,
            &options,
            &tmp.join("job"),
            &state,
            cancel,
        )
        .await;
        let asked = std::fs::read_to_string(asked).unwrap_or_default();
        let asked = asked.replace(&format!("{} ", phar.display()), "");
        (out, asked)
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn makes_a_project_with_its_pack_and_its_settings() {
        let tmp = tempfile::tempdir().unwrap();
        let options = SymfonyOptions {
            kind: SymfonyKind::Web,
            version: Some("7.4".to_owned()),
            database: Some(SymfonyDatabase::Sqlite),
            git: false,
        };
        let (out, asked) = create(tmp.path(), options, "nothing").await;
        assert!(matches!(out, Outcome::Succeeded));
        let asked: Vec<&str> = asked.lines().collect();
        assert!(
            asked
                .first()
                .unwrap()
                .ends_with("symfony/skeleton shop 7.4.*"),
            "{asked:?}"
        );
        assert!(asked
            .get(1)
            .unwrap()
            .ends_with("config --json extra.symfony.docker false"));
        assert!(asked
            .get(2)
            .unwrap()
            .ends_with("require --no-interaction --no-ansi webapp"));
        let env = std::fs::read_to_string(tmp.path().join("Sites/shop/.env.local")).unwrap();
        assert!(env.contains("DEFAULT_URI=http://shop.test"), "{env}");
        assert!(env.contains("DATABASE_URL=\"sqlite:///"), "{env}");
        assert!(env.contains("MAILER_DSN=smtp://127.0.0.1:"), "{env}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn leaves_nothing_behind_when_a_step_fails() {
        let tmp = tempfile::tempdir().unwrap();
        let options = SymfonyOptions {
            kind: SymfonyKind::Api,
            version: None,
            database: None,
            git: false,
        };
        let (out, asked) = create(tmp.path(), options, "require").await;
        assert!(matches!(out, Outcome::Failed(_)));
        assert!(asked.contains("--no-ansi api"), "{asked}");
        assert!(!tmp.path().join("Sites/shop").exists());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_skeleton_alone_has_no_pack_and_no_database() {
        let tmp = tempfile::tempdir().unwrap();
        let options = SymfonyOptions {
            kind: SymfonyKind::Minimal,
            version: None,
            // It would need a server, and there is no Doctrine to use it.
            database: Some(SymfonyDatabase::Postgres),
            git: false,
        };
        let (out, asked) = create(tmp.path(), options, "nothing").await;
        assert!(matches!(out, Outcome::Succeeded));
        assert!(!asked.contains("require"), "{asked}");
        let env = std::fs::read_to_string(tmp.path().join("Sites/shop/.env.local")).unwrap();
        assert!(!env.contains("DATABASE_URL"), "{env}");
    }
}
