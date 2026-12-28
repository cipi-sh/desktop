//! The packages of the Cipi suites in the sites: which ones each site takes and
//! has, and the jobs that install, update, remove and run them.
//!
//! What a package is and what to run for it is in [`cipi_suite`], which is pure.
//! Here the files of a site are read and the programs are started: Composer and
//! the application's console on the site's PHP, or WP-CLI for `WordPress`.
//!
//! A request names a package by its id in the catalogue, so no client can have
//! Composer fetch something else.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use cipi_core::{Language, PhpVersion, Site};
use cipi_i18n::tr;
use cipi_ipc::{
    ErrorCode, JobState, PackageChange, PackageCommand, PackageInfo, Response, SitePackage,
    SitePackages,
};
use cipi_suite::{Change, Facts, Package, Project, Run, When, PACKAGES};
use tokio::sync::watch;

use crate::create_site::{project_tools, run_command_streamed, ProjectTools, StreamedOutcome};
use crate::state::DaemonState;

/// How long one program may run before its process group is killed.
const STEP_TIMEOUT: Duration = Duration::from_secs(20 * 60);

/// What follows the name of a file that was set aside.
const ASIDE: &str = ".removed";

/// The largest file read to know what a site has. A lock file of a big project
/// is about one megabyte.
const MAX_FILE: u64 = 32 * 1024 * 1024;

/// The packages, and what each site has of them.
pub async fn list(site: Option<&str>, state: &DaemonState) -> Response {
    let sites: Vec<Site> = {
        let router = state.router.read().await;
        match site {
            Some(name) => match router.get(name) {
                Some(found) => vec![found.clone()],
                None => return no_site(state.lang(), name),
            },
            None => router.iter().cloned().collect(),
        }
    };
    let lang = state.lang();
    let read = tokio::task::spawn_blocking(move || {
        let mut read: Vec<SitePackages> = sites
            .iter()
            .map(|site| of_site(site, lang))
            .filter(|s| !s.packages.is_empty())
            .collect();
        read.sort_unstable_by(|a, b| a.site.cmp(&b.site));
        read
    })
    .await;
    Response::Packages {
        packages: PACKAGES.iter().map(info).collect(),
        sites: read.unwrap_or_default(),
    }
}

fn info(package: &Package) -> PackageInfo {
    PackageInfo {
        id: package.id.to_owned(),
        composer: package.composer.to_owned(),
        title: package.title.to_owned(),
        summary: package.summary.to_owned(),
        docs: package.docs.to_owned(),
        kind: package.kind.id().to_owned(),
        php: php_words(package),
        dev: package.dev,
        page: package.page.map(str::to_owned),
        commands: package
            .commands
            .iter()
            .map(|c| PackageCommand {
                id: c.id.to_owned(),
                title: c.title.to_owned(),
            })
            .collect(),
    }
}

fn php_words(package: &Package) -> String {
    let (major, minor) = package.php;
    format!("{major}.{minor}")
}

fn of_site(site: &Site, lang: Language) -> SitePackages {
    let project = project_of(site);
    let set = names_with_a_value(site.document_root());
    SitePackages {
        site: site.name().to_owned(),
        packages: project
            .packages()
            .map(|package| {
                let has = project.has(package);
                SitePackage {
                    id: package.id.to_owned(),
                    indirect: has.is_some() && !project.asks_for(package),
                    blocked: (has.is_none())
                        .then(|| blocked(lang, package, site.php()))
                        .flatten(),
                    unset: if has.is_some() {
                        package
                            .env
                            .iter()
                            .filter(|name| !set.contains(**name))
                            .map(|name| (*name).to_owned())
                            .collect()
                    } else {
                        Vec::new()
                    },
                    version: has.map(|h| h.version),
                }
            })
            .collect(),
    }
}

/// Why `package` cannot go into a site on this PHP.
fn blocked(lang: Language, package: &Package, php: PhpVersion) -> Option<String> {
    (!package.runs_on((php.major, php.minor))).then(|| {
        tr!(
            lang,
            "daemon-packages-needs-php",
            package = package.title,
            version = php_words(package),
            has = php.to_string()
        )
    })
}

/// Reads the folder of `site`. A file that cannot be read counts as missing.
fn project_of(site: &Site) -> Project {
    let root = site.document_root();
    let served = site.served_root();
    let wordpress = crate::wordpress_detect::is_wordpress(&served);
    Project::read(&Facts {
        composer_json: text_of(&root.join("composer.json")),
        composer_lock: text_of(&root.join("composer.lock")),
        artisan: crate::laravel_detect::is_laravel(root),
        console: root.join("bin/console").is_file(),
        wordpress,
        plugin: wordpress
            .then(|| text_of(&served.join("wp-content/plugins/cipi-cache/cipi-cache.php")))
            .flatten(),
    })
}

fn text_of(path: &Path) -> Option<String> {
    let size = std::fs::metadata(path).ok()?.len();
    (size <= MAX_FILE)
        .then(|| std::fs::read_to_string(path).ok())
        .flatten()
}

/// The names with a value in the environment files Laravel and Symfony read.
fn names_with_a_value(root: &Path) -> BTreeSet<String> {
    [".env", ".env.local"]
        .iter()
        .filter_map(|file| text_of(&root.join(file)))
        .flat_map(|text| cipi_suite::names_set(&text))
        .collect()
}

/// Starts a job that installs, updates or removes a package.
pub async fn change(
    site: &str,
    package: &str,
    change: PackageChange,
    state: Arc<DaemonState>,
) -> Response {
    let lang = state.lang();
    let (site, project, package) = match find(site, package, &state).await {
        Ok(found) => found,
        Err(refusal) => return *refusal,
    };
    let has = project.has(package).is_some();
    let change = match change {
        PackageChange::Install => {
            if !project.takes(package) {
                let message = tr!(
                    lang,
                    "daemon-packages-not-for",
                    package = package.title,
                    site = site.name()
                );
                return invalid(message);
            }
            if let Some(message) = blocked(lang, package, site.php()) {
                return invalid(message);
            }
            Change::Install
        }
        PackageChange::Update | PackageChange::Remove if !has => {
            return not_installed(lang, package, &site)
        }
        PackageChange::Update => Change::Update,
        PackageChange::Remove if !project.asks_for(package) => {
            return invalid(tr!(
                lang,
                "daemon-packages-indirect",
                package = package.title,
                site = site.name()
            ))
        }
        PackageChange::Remove => Change::Remove,
    };
    if !state
        .package_sites
        .lock()
        .await
        .insert(site.name().to_owned())
    {
        return invalid(tr!(lang, "daemon-packages-busy", site = site.name()));
    }
    let runs = cipi_suite::plan(&project, package, change);
    let (job_id, cancel) = state.jobs.create().await;
    let id = job_id.clone();
    tokio::spawn(async move {
        let name = site.name().to_owned();
        let (outcome, error) = run_job(&id, site, runs, &state, cancel).await;
        // Before the job is over, so that who waits for it can start the next.
        state.package_sites.lock().await.remove(&name);
        state.jobs.finish(&id, outcome, error).await;
    });
    Response::JobStarted { job_id }
}

/// Starts a private job that runs one of the commands of a package.
pub async fn run(site: &str, package: &str, command: &str, state: Arc<DaemonState>) -> Response {
    let lang = state.lang();
    let (site, project, package) = match find(site, package, &state).await {
        Ok(found) => found,
        Err(refusal) => return *refusal,
    };
    if project.has(package).is_none() {
        return not_installed(lang, package, &site);
    }
    let Some(command) = package.command(command) else {
        return invalid(tr!(
            lang,
            "daemon-packages-no-command",
            package = package.title,
            command = command
        ));
    };
    let mut args: Vec<String> = command.args.iter().map(|a| (*a).to_owned()).collect();
    args.extend(["--no-interaction".to_owned(), "--no-ansi".to_owned()]);
    let runs = vec![Run::Console(args, When::Always)];
    let (job_id, cancel) = state.jobs.create_private().await;
    let id = job_id.clone();
    tokio::spawn(async move {
        let (outcome, error) = run_job(&id, site, runs, &state, cancel).await;
        state.jobs.finish(&id, outcome, error).await;
    });
    Response::JobStarted { job_id }
}

/// The site and the package a request names, or the refusal to answer with.
async fn find(
    site: &str,
    package: &str,
    state: &DaemonState,
) -> Result<(Site, Project, &'static Package), Box<Response>> {
    let lang = state.lang();
    let Some(package) = cipi_suite::package(package) else {
        return Err(Box::new(Response::Error {
            code: ErrorCode::NotFound,
            message: tr!(lang, "daemon-packages-unknown", package = package),
        }));
    };
    let found = state.router.read().await.get(site).cloned();
    let Some(found) = found else {
        return Err(Box::new(no_site(lang, site)));
    };
    let read = {
        let site = found.clone();
        tokio::task::spawn_blocking(move || project_of(&site)).await
    };
    match read {
        Ok(project) => Ok((found, project, package)),
        Err(e) => Err(Box::new(Response::Error {
            code: ErrorCode::Internal,
            message: e.to_string(),
        })),
    }
}

/// Runs the steps one after the other, and stops at the first that fails.
async fn run_job(
    id: &str,
    site: Site,
    runs: Vec<Run>,
    state: &Arc<DaemonState>,
    mut cancel: watch::Receiver<bool>,
) -> (JobState, Option<String>) {
    let job_dir = state.dirs.cache.join(format!("packages-{id}"));
    let outcome = run_all(id, &site, &runs, &job_dir, state, &mut cancel).await;
    let _ = std::fs::remove_dir_all(&job_dir);
    match outcome {
        StreamedOutcome::Ok => (JobState::Succeeded, None),
        StreamedOutcome::Cancelled => (JobState::Cancelled, None),
        StreamedOutcome::Failed(message) => (JobState::Failed, Some(message)),
    }
}

async fn run_all(
    id: &str,
    site: &Site,
    runs: &[Run],
    job_dir: &Path,
    state: &Arc<DaemonState>,
    cancel: &mut watch::Receiver<bool>,
) -> StreamedOutcome {
    let lang = state.lang();
    let php_cli = crate::php_install::cli_binary_path(&state.dirs, site.php());
    if !php_cli.is_file() {
        return StreamedOutcome::Failed(tr!(
            lang,
            "daemon-wp-php-missing",
            version = site.php().to_string()
        ));
    }
    let tools = match project_tools(job_dir, &php_cli, state).await {
        Ok(tools) => tools,
        Err(message) => return StreamedOutcome::Failed(message),
    };
    let mut aside = Vec::new();
    for run in runs {
        if let Run::SetAside(files) = run {
            for file in *files {
                let renamed = format!("{file}{ASIDE}");
                if rename(id, site.document_root(), file, &renamed, state).await {
                    aside.push((*file, renamed));
                }
            }
            continue;
        }
        if let Run::BringBack(files) = run {
            for file in *files {
                rename(
                    id,
                    site.document_root(),
                    &format!("{file}{ASIDE}"),
                    file,
                    state,
                )
                .await;
            }
            continue;
        }
        let outcome = match step(site, run, &php_cli, &tools, state) {
            Ok(Some((command, label))) => {
                state.jobs.push_log(id, format!("$ {label}")).await;
                run_command_streamed(id, command, &label, None, STEP_TIMEOUT, state, cancel).await
            }
            Ok(None) => StreamedOutcome::Ok,
            Err(message) => StreamedOutcome::Failed(message),
        };
        if !matches!(outcome, StreamedOutcome::Ok) {
            for (file, renamed) in aside {
                rename(id, site.document_root(), &renamed, file, state).await;
            }
            return outcome;
        }
    }
    StreamedOutcome::Ok
}

/// Renames a file of the project and says so in the log. `false` when it is not
/// there, or one with the new name is.
async fn rename(id: &str, root: &Path, from: &str, to: &str, state: &DaemonState) -> bool {
    let (old, new) = (root.join(from), root.join(to));
    if !old.is_file() || new.exists() || std::fs::rename(&old, &new).is_err() {
        return false;
    }
    state.jobs.push_log(id, format!("$ mv {from} {to}")).await;
    true
}

/// The program of one step, with how it is written in the log. `None` for a
/// step that starts none, or whose time it is not.
fn step(
    site: &Site,
    run: &Run,
    php_cli: &Path,
    tools: &ProjectTools,
    state: &DaemonState,
) -> Result<Option<(tokio::process::Command, String)>, String> {
    let lang = state.lang();
    let root = site.document_root();
    let phprc = crate::php_install::cli_phprc(&state.dirs, site.php());
    let (mut command, label) = match run {
        Run::Composer(args) => {
            let composer = tools
                .composer
                .as_ref()
                .ok_or_else(|| tr!(lang, "daemon-create-composer-missing"))?;
            let mut command = tokio::process::Command::new(composer);
            command.args(args);
            (command, format!("composer {}", spoken(args)))
        }
        Run::Console(args, when) => {
            let now = match when {
                When::Always => true,
                When::There(path) => root.join(path).exists(),
                When::Missing(path) => !root.join(path).exists(),
            };
            if !now {
                return Ok(None);
            }
            let console = if root.join("artisan").is_file() {
                "artisan"
            } else {
                "bin/console"
            };
            let mut command = tokio::process::Command::new(php_cli);
            command.arg(console).args(args);
            (command, format!("php {console} {}", spoken(args)))
        }
        Run::Wp(args) => {
            let boot = crate::tools::wp_cli::boot_path(&state.dirs);
            if !boot.is_file() {
                return Err(tr!(lang, "daemon-wp-cli-missing"));
            }
            let mut command = tokio::process::Command::new(php_cli);
            command
                .arg(&boot)
                .args(args)
                .arg(format!("--path={}", site.served_root().display()));
            if let Ok(dir) = crate::tools::wp_cli::ensure_quiet_deprecations_scan_dir(&state.dirs) {
                command.env(
                    "PHP_INI_SCAN_DIR",
                    crate::tools::wp_cli::quiet_deprecations_scan_dir_env(&dir),
                );
            }
            (command, format!("wp {}", spoken(args)))
        }
        Run::SetAside(_) | Run::BringBack(_) => return Ok(None),
        Run::TellBoost(package) => {
            tell_boost(&root.join("boost.json"), package)?;
            return Ok(None);
        }
    };
    command
        .current_dir(root)
        .env("PATH", &tools.path)
        .env("COMPOSER_HOME", &tools.home)
        .env("COMPOSER_NO_INTERACTION", "1");
    if let Some(phprc) = phprc {
        command.env("PHPRC", phprc);
    }
    Ok(Some((command, label)))
}

/// The arguments a person would write: without those that only say that nobody
/// is there to answer.
fn spoken(args: &[String]) -> String {
    args.iter()
        .filter(|a| {
            !matches!(
                a.as_str(),
                "--no-interaction" | "--no-ansi" | "--no-progress" | "--no-color"
            )
        })
        .map(String::as_str)
        .collect::<Vec<_>>()
        .join(" ")
}

/// Names `package` in the project's `boost.json`. Without the file there is
/// nothing to say.
fn tell_boost(path: &Path, package: &str) -> Result<(), String> {
    let Some(changed) = text_of(path).and_then(|t| cipi_suite::with_boost_package(&t, package))
    else {
        return Ok(());
    };
    std::fs::write(path, changed).map_err(|e| format!("{}: {e}", path.display()))
}

fn no_site(lang: Language, site: &str) -> Response {
    Response::Error {
        code: ErrorCode::NotFound,
        message: tr!(lang, "daemon-packages-no-site", site = site),
    }
}

fn not_installed(lang: Language, package: &Package, site: &Site) -> Response {
    invalid(tr!(
        lang,
        "daemon-packages-not-installed",
        package = package.title,
        site = site.name()
    ))
}

fn invalid(message: String) -> Response {
    Response::Error {
        code: ErrorCode::InvalidPath,
        message,
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::test_support::state_in;

    fn refusal(r: Response) -> String {
        match r {
            Response::Error { message, .. } => message,
            other => panic!("expected a refusal, got {other:?}"),
        }
    }

    async fn with_site(tmp: &Path, php: PhpVersion) -> Arc<DaemonState> {
        let state = state_in(tmp);
        let root = tmp.join("app");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("artisan"), "<?php").unwrap();
        std::fs::write(
            root.join("composer.json"),
            r#"{"require":{"cipi/agent":"^2.1","andreapollastri/boogle-client":"^1.1"}}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("composer.lock"),
            r#"{"packages":[{"name":"cipi/agent","version":"2.1.1"},{"name":"cipi/sdk","version":"1.26"},{"name":"andreapollastri/boogle-client","version":"1.1.0"}]}"#,
        )
        .unwrap();
        std::fs::write(
            root.join(".env"),
            "BOOGLE_KEY=secret-value\nBOOGLE_SERVER=\n",
        )
        .unwrap();
        let site = Site::linked("app", root.to_str().unwrap(), php).unwrap();
        state.router.write().await.insert(site).unwrap();
        Arc::new(state)
    }

    #[tokio::test]
    async fn the_list_says_what_a_site_has_and_what_it_waits_for() {
        let tmp = tempfile::tempdir().unwrap();
        let state = with_site(tmp.path(), PhpVersion::new(8, 1)).await;
        let Response::Packages { packages, sites } = list(None, &state).await else {
            panic!("no list");
        };
        assert_eq!(packages.len(), PACKAGES.len());
        let [app] = sites.as_slice() else {
            panic!("one site");
        };
        let of = |id: &str| app.packages.iter().find(|p| p.id == id).unwrap();
        assert_eq!(of("cipi-agent").version.as_deref(), Some("2.1.1"));
        assert!(of("cipi-sdk").indirect);
        assert_eq!(
            of("boogle-client").unset,
            ["BOOGLE_PROJECT_KEY", "BOOGLE_SERVER"]
        );
        assert_eq!(of("larapilot").blocked, None);
        assert!(of("checkin-client")
            .blocked
            .as_deref()
            .unwrap()
            .contains("8.2"));
        assert!(!format!("{app:?}").contains("secret-value"));
        assert!(!app.packages.iter().any(|p| p.id == "partitura"));
    }

    #[tokio::test]
    async fn what_cannot_be_done_is_refused_before_a_job_starts() {
        let tmp = tempfile::tempdir().unwrap();
        let state = with_site(tmp.path(), PhpVersion::new(8, 1)).await;
        let ask = |site: &'static str, package: &'static str, what| {
            change(site, package, what, state.clone())
        };
        let said = refusal(ask("nope", "larapilot", PackageChange::Install).await);
        assert!(said.contains("nope"), "{said}");
        let said = refusal(ask("app", "laravel/framework", PackageChange::Install).await);
        assert!(said.contains("laravel/framework"), "{said}");
        let said = refusal(ask("app", "partitura", PackageChange::Install).await);
        assert!(said.contains("not for"), "{said}");
        let said = refusal(ask("app", "checkin-client", PackageChange::Install).await);
        assert!(said.contains("8.2"), "{said}");
        let said = refusal(ask("app", "larapilot", PackageChange::Remove).await);
        assert!(said.contains("not installed"), "{said}");
        let said = refusal(ask("app", "cipi-sdk", PackageChange::Remove).await);
        assert!(said.contains("another package"), "{said}");
        let said = refusal(run("app", "cipi-agent", "nope", state.clone()).await);
        assert!(said.contains("no command"), "{said}");
        let said = refusal(run("app", "larapilot", "doctor", state.clone()).await);
        assert!(said.contains("not installed"), "{said}");
        assert!(state.package_sites.lock().await.is_empty());
    }

    #[test]
    fn boost_is_told_only_when_there_is_a_boost() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("boost.json");
        tell_boost(&file, "a/b").unwrap();
        assert!(!file.exists());
        std::fs::write(&file, "{\"agents\":[]}").unwrap();
        tell_boost(&file, "a/b").unwrap();
        assert!(std::fs::read_to_string(&file).unwrap().contains("\"a/b\""));
    }

    #[cfg(unix)]
    mod end_to_end {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        /// [`with_site`] on a PHP that is `script`, with a managed Composer.
        async fn with_php(tmp: &Path, script: &str) -> Arc<DaemonState> {
            let php = PhpVersion::new(8, 4);
            let state = with_site(tmp, php).await;
            let cli = crate::php_install::cli_binary_path(&state.dirs, php);
            std::fs::create_dir_all(cli.parent().unwrap()).unwrap();
            std::fs::write(&cli, script).unwrap();
            std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o755)).unwrap();
            let phar = crate::tools::composer::phar_path(&state.dirs);
            std::fs::create_dir_all(phar.parent().unwrap()).unwrap();
            std::fs::write(phar, "").unwrap();
            state
        }

        async fn end_of(state: &DaemonState, started: Response) -> (JobState, Vec<String>) {
            let Response::JobStarted { job_id } = started else {
                panic!("no job: {started:?}");
            };
            for _ in 0..500 {
                if let Response::JobProgress { state: s, log, .. } =
                    state.jobs.poll(&job_id, 0).await
                {
                    if s != JobState::Running {
                        return (s, log);
                    }
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("the job never finished");
        }

        /// Says what it is asked, and makes the files the real commands make.
        const PHP: &str = "#!/bin/sh\n\
            case \"$1\" in *.phar) shift; echo \"ran composer $*\";; *) echo \"ran $*\";; esac\n\
            case \"$*\" in *boost:install*) echo '{}' > boost.json;; esac\n";

        #[tokio::test]
        async fn an_installation_runs_every_step_in_the_project() {
            let tmp = tempfile::tempdir().unwrap();
            let state = with_php(tmp.path(), PHP).await;
            let started = change("app", "larapilot", PackageChange::Install, state.clone()).await;
            let (end, log) = end_of(&state, started).await;
            assert_eq!(end, JobState::Succeeded, "{log:?}");
            let ran: Vec<_> = log.iter().filter(|l| l.starts_with("$ ")).collect();
            assert_eq!(
                ran,
                [
                    "$ composer require andreapollastri/larapilot --dev",
                    "$ php artisan larapilot:install",
                    "$ php artisan boost:install",
                    "$ php artisan larapilot:update",
                ]
            );
            assert!(
                log.iter()
                    .any(|l| l.contains("ran composer require") && l.contains("--no-interaction")),
                "{log:?}"
            );
            let boost = std::fs::read_to_string(tmp.path().join("app/boost.json")).unwrap();
            assert!(boost.contains("andreapollastri/larapilot"), "{boost}");
            assert!(state.package_sites.lock().await.is_empty());
        }

        #[tokio::test]
        async fn a_step_that_fails_stops_the_others_and_frees_the_site() {
            let tmp = tempfile::tempdir().unwrap();
            let state = with_php(tmp.path(), "#!/bin/sh\necho no; exit 2\n").await;
            let started = change("app", "larapilot", PackageChange::Install, state.clone()).await;
            let (end, log) = end_of(&state, started).await;
            assert_eq!(end, JobState::Failed);
            assert_eq!(
                log.iter().filter(|l| l.starts_with("$ ")).count(),
                1,
                "{log:?}"
            );
            assert!(state.package_sites.lock().await.is_empty());
        }

        #[tokio::test]
        async fn what_ties_an_app_to_a_package_is_set_aside_and_comes_back_on_failure() {
            for (script, end, named) in [
                (PHP, JobState::Succeeded, "partitura.yaml.removed"),
                ("#!/bin/sh\nexit 1\n", JobState::Failed, "partitura.yaml"),
            ] {
                let tmp = tempfile::tempdir().unwrap();
                let state = with_php(tmp.path(), script).await;
                let root = tmp.path().join("app");
                std::fs::remove_file(root.join("artisan")).unwrap();
                std::fs::create_dir_all(root.join("bin")).unwrap();
                std::fs::write(root.join("bin/console"), "").unwrap();
                std::fs::write(
                    root.join("composer.json"),
                    r#"{"require":{"symfony/framework-bundle":"*"},"require-dev":{"andreapollastri/partitura":"^1.0"}}"#,
                )
                .unwrap();
                std::fs::write(
                    root.join("composer.lock"),
                    r#"{"packages-dev":[{"name":"andreapollastri/partitura","version":"1.0.0"}]}"#,
                )
                .unwrap();
                let routes = root.join("config/routes");
                std::fs::create_dir_all(&routes).unwrap();
                std::fs::write(routes.join("partitura.yaml"), "x").unwrap();
                let started =
                    change("app", "partitura", PackageChange::Remove, state.clone()).await;
                assert_eq!(end_of(&state, started).await.0, end);
                let left: Vec<_> = std::fs::read_dir(&routes)
                    .unwrap()
                    .map(|e| e.unwrap().file_name().into_string().unwrap())
                    .collect();
                assert_eq!(left, [named]);
            }
        }

        #[tokio::test]
        async fn one_change_at_a_time_in_a_site() {
            let tmp = tempfile::tempdir().unwrap();
            let state = with_php(tmp.path(), "#!/bin/sh\nexec sleep 30\n").await;
            let first = change("app", "larapilot", PackageChange::Install, state.clone()).await;
            let Response::JobStarted { job_id } = &first else {
                panic!("no job");
            };
            let said =
                refusal(change("app", "cipi-agent", PackageChange::Update, state.clone()).await);
            assert!(said.contains("already being changed"), "{said}");
            state.jobs.cancel(job_id).await;
            assert_eq!(end_of(&state, first).await.0, JobState::Cancelled);
        }

        #[tokio::test]
        async fn a_command_is_private_to_the_person() {
            let tmp = tempfile::tempdir().unwrap();
            let state = with_php(tmp.path(), PHP).await;
            let started = run("app", "cipi-agent", "status", state.clone()).await;
            let Response::JobStarted { job_id } = started.clone() else {
                panic!("no job");
            };
            let (end, log) = end_of(&state, started).await;
            assert_eq!(end, JobState::Succeeded);
            assert!(
                log.contains(&"$ php artisan cipi:status".to_owned()),
                "{log:?}"
            );
            assert!(matches!(
                state.jobs.poll_as_agent(&job_id, 0).await,
                Response::Error { .. }
            ));
        }
    }
}
