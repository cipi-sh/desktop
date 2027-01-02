//! The watch over the sites: one scan at a time, in the background, when it is
//! time or something changed. `cipi_guard` says what is wrong; here is what it
//! needs to look, and where what it found is kept.

use std::collections::{BTreeMap, VecDeque};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use cipi_checks::{Local, Version};
use cipi_core::network::ResolvedProxy;
use cipi_guard::{
    Cause, Finding, Heard, Ignored, Kind, Outside, Report, Seen, Severity, Stage, StageReport,
    State, Watch,
};
use cipi_ipc::{Request, Response, StatusReport};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::Notify;

use super::{assistants, blocking, local_shell, site_env, toolbox, Areas};
use crate::error::GuiError;
use crate::ipc::exchange;

/// Something in what [`security_state`] tells is not as it was.
const CHANGED: &str = "security-changed";
/// How a scan is going.
const PROGRESS: &str = "security-progress";

/// Between two looks at whether there is something to do.
const TICK: Duration = Duration::from_secs(45);
/// The user has just opened the app, and has something else to do.
const FIRST: Duration = Duration::from_secs(90);
const CHECKPOINT_LIMIT: Duration = Duration::from_secs(6 * 60);
/// How old our copy of Checkpoint may get.
const WEEK: u64 = 7 * 86_400;

/// The checks of Checkpoint that are made here, where more is known.
const MADE_HERE: [&str; 1] = ["Environment Configuration"];
/// Those on packages, when osv.dev answered: it also says how bad it is.
const ON_PACKAGES: [&str; 2] = ["Composer CVE Audit", "NPM CVE Audit"];

/// A scan as it goes.
#[derive(Debug, Clone, Serialize)]
pub struct Running {
    site: String,
    cause: Cause,
    /// Seconds since 1970.
    started: u64,
    stage: Stage,
    /// What it is looking at, when it is worth saying.
    note: Option<String>,
    /// The stages it has gone through.
    done: Vec<StageReport>,
}

#[derive(Default)]
struct Kept {
    watch: Watch,
    reports: BTreeMap<String, Report>,
    read: bool,
}

static KEPT: LazyLock<Mutex<Kept>> = LazyLock::new(Mutex::default);
static RUNNING: LazyLock<Mutex<Option<Running>>> = LazyLock::new(Mutex::default);
static QUEUE: LazyLock<Mutex<VecDeque<String>>> = LazyLock::new(Mutex::default);
static WAKE: Notify = Notify::const_new();
static STOP: Notify = Notify::const_new();

fn hold<T>(what: &'static Mutex<T>) -> MutexGuard<'static, T> {
    what.lock().unwrap_or_else(PoisonError::into_inner)
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn millis(since: Instant) -> u64 {
    u64::try_from(since.elapsed().as_millis()).unwrap_or(u64::MAX)
}

fn folder(app: &AppHandle) -> PathBuf {
    app.state::<Areas>().folder().join("security")
}

fn file_of(folder: &Path, site: &str) -> PathBuf {
    folder
        .join("sites")
        .join(format!("{}.json", assistants::plain(site)))
}

/// What is kept, read from its files the first time. May block.
fn kept(folder: &Path) -> MutexGuard<'static, Kept> {
    let mut kept = hold(&KEPT);
    if !kept.read {
        kept.read = true;
        kept.watch = std::fs::read(folder.join("watch.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        kept.reports = std::fs::read_dir(folder.join("sites"))
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .filter_map(|e| serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok())
            .map(|report: Report| (report.site.clone(), report))
            .collect();
    }
    kept
}

fn write<T: Serialize>(path: &Path, what: &T) -> Result<(), GuiError> {
    let bytes = serde_json::to_vec(what).map_err(|e| GuiError::internal(e.to_string()))?;
    assistants::put(path, &bytes)
}

/// What the page shows.
#[derive(Debug, Serialize)]
pub struct Shown {
    watch: Watch,
    reports: Vec<Report>,
    running: Option<Running>,
    /// Asked for, and waiting for their turn.
    queue: Vec<String>,
    /// Seconds since 1970, by the clock of this side.
    now: u64,
}

/// The watch, what it found, and what it is doing.
#[tauri::command]
pub async fn security_state(app: AppHandle) -> Result<Shown, GuiError> {
    blocking(move || {
        let kept = kept(&folder(&app));
        Ok(Shown {
            watch: kept.watch.clone(),
            reports: kept.reports.values().cloned().collect(),
            running: hold(&RUNNING).clone(),
            queue: hold(&QUEUE).iter().cloned().collect(),
            now: now(),
        })
    })
    .await
}

/// Looks at some sites now, before any other.
#[tauri::command]
pub fn security_scan(app: AppHandle, sites: Vec<String>) {
    {
        let mut queue = hold(&QUEUE);
        for site in sites {
            if !queue.contains(&site) {
                queue.push_back(site);
            }
        }
    }
    let _ = app.emit(CHANGED, ());
    WAKE.notify_one();
}

/// Stops the scan that is going, and forgets those that wait.
#[tauri::command]
pub fn security_stop(app: AppHandle) {
    hold(&QUEUE).clear();
    if hold(&RUNNING).is_some() {
        STOP.notify_one();
    }
    let _ = app.emit(CHANGED, ());
}

/// Changes how the sites are looked after.
#[tauri::command]
pub async fn security_watch(app: AppHandle, watch: Watch) -> Result<(), GuiError> {
    let told = app.clone();
    blocking(move || {
        let folder = folder(&app);
        write(&folder.join("watch.json"), &watch)?;
        kept(&folder).watch = watch;
        Ok(())
    })
    .await?;
    let _ = told.emit(CHANGED, ());
    WAKE.notify_one();
    Ok(())
}

async fn change(
    app: AppHandle,
    site: String,
    how: impl FnOnce(&mut Report) + Send + 'static,
) -> Result<(), GuiError> {
    let told = app.clone();
    blocking(move || {
        let folder = folder(&app);
        let mut kept = kept(&folder);
        let Some(report) = kept.reports.get_mut(&site) else {
            return Ok(());
        };
        how(report);
        write(&file_of(&folder, &site), report)
    })
    .await?;
    let _ = told.emit(CHANGED, ());
    Ok(())
}

/// Leaves some findings alone, and why. With no reason, looks at them again.
#[tauri::command]
pub async fn security_ignore(
    app: AppHandle,
    site: String,
    ids: Vec<String>,
    why: Option<String>,
) -> Result<(), GuiError> {
    change(app, site, move |report| {
        for known in &mut report.findings {
            if ids.contains(&known.finding.id) {
                known.ignored = why.clone().map(|why| Ignored { at: now(), why });
            }
        }
    })
    .await
}

/// The user has had what was found in front of them.
#[tauri::command]
pub async fn security_seen(app: AppHandle, site: String) -> Result<(), GuiError> {
    change(app, site, |report| {
        for known in &mut report.findings {
            known.seen = true;
        }
    })
    .await
}

/// Looks after the sites for as long as the app runs.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut wait = FIRST;
        loop {
            tokio::select! {
                () = tokio::time::sleep(wait) => {}
                () = WAKE.notified() => {}
            }
            wait = TICK;
            while let Some((site, cause)) = pick(&app).await {
                let done = tokio::select! {
                    done = scan(&app, &site, cause) => done,
                    () = STOP.notified() => Ok(Vec::new()),
                };
                *hold(&RUNNING) = None;
                match done {
                    Ok(news) => tell(&app, &site, cause, &news),
                    Err(e) => tracing::warn!(%site, error = %e.message, "the scan did not end"),
                }
                let _ = app.emit(CHANGED, ());
            }
        }
    });
}

/// What to look at now: what the user asked for, or what the watch says.
async fn pick(app: &AppHandle) -> Option<(String, Cause)> {
    if let Some(site) = hold(&QUEUE).pop_front() {
        return Some((site, Cause::Asked));
    }
    let folder = folder(app);
    let on = blocking(move || Ok(kept(&folder).watch.on)).await.ok()?;
    if !on {
        return None;
    }
    // With the daemon stopped the sites are not known, and do not answer.
    let sites = site_env::all().await.ok()?;
    let folder = self::folder(app);
    blocking(move || {
        let mut kept = kept(&folder);
        let here: Vec<&str> = sites.iter().map(site_env::SiteEnv::name).collect();
        let gone: Vec<String> = kept
            .reports
            .keys()
            .filter(|name| !here.contains(&name.as_str()))
            .cloned()
            .collect();
        for site in gone {
            kept.reports.remove(&site);
            let _ = std::fs::remove_file(file_of(&folder, &site));
        }
        let seen: Vec<Seen> = sites
            .iter()
            .map(|site| Seen {
                site: site.name().to_owned(),
                mark: cipi_guard::mark(site.root()),
                last: kept
                    .reports
                    .get(site.name())
                    .map(|r| (r.ended, r.mark.clone())),
            })
            .collect();
        Ok(cipi_guard::next(&kept.watch, &seen, now()).map(|(s, cause)| (s.to_owned(), cause)))
    })
    .await
    .ok()?
}

/// Says what is new to somebody who is not looking.
fn tell(app: &AppHandle, site: &str, cause: Cause, news: &[Finding]) {
    let serious: Vec<&Finding> = news
        .iter()
        .filter(|f| f.severity <= Severity::High)
        .collect();
    if cause == Cause::Asked || serious.is_empty() || !hold(&KEPT).watch.tell {
        return;
    }
    let (title, body) = words(site, &serious);
    let sent = app.notification().builder().title(title).body(body).show();
    if let Err(e) = sent {
        tracing::warn!(error = %e, "the notification was not shown");
    }
}

fn words(site: &str, serious: &[&Finding]) -> (String, String) {
    let first = serious.first().map_or("", |f| f.title.as_str());
    match serious.len() {
        1 => (format!("A new problem in {site}"), first.to_owned()),
        n => (
            format!("{n} new problems in {site}"),
            format!("{first}, and {} more.", n - 1),
        ),
    }
}

/// How the scan is going, for who is looking.
struct Going<'a> {
    app: &'a AppHandle,
    began: Instant,
}

impl Going<'_> {
    fn emit(&self) {
        let now = hold(&RUNNING).clone();
        let _ = self.app.emit(PROGRESS, now);
    }

    fn enter(&mut self, stage: Stage) {
        self.began = Instant::now();
        if let Some(running) = hold(&RUNNING).as_mut() {
            running.stage = stage;
            running.note = None;
        }
        self.emit();
    }

    fn note(&self, note: &str) {
        if let Some(running) = hold(&RUNNING).as_mut() {
            running.note = Some(note.to_owned());
        }
        self.emit();
    }

    fn leave(&self, stage: Stage, looked: Option<String>, problems: Vec<String>) {
        let report = StageReport {
            stage,
            state: if problems.is_empty() {
                State::Done
            } else {
                State::Partial
            },
            took: millis(self.began),
            looked,
            problem: (!problems.is_empty()).then(|| problems.join(" ")),
        };
        if let Some(running) = hold(&RUNNING).as_mut() {
            running.done.push(report);
        }
        self.emit();
    }
}

/// What a stage needs of the site and of this computer.
struct Place {
    site: site_env::SiteEnv,
    root: PathBuf,
    kind: Kind,
    proxy: ResolvedProxy,
    local: Local,
}

async fn scan(app: &AppHandle, name: &str, cause: Cause) -> Result<Vec<Finding>, GuiError> {
    let site = site_env::find(name).await?;
    let root = site.root().to_path_buf();
    let started = now();
    *hold(&RUNNING) = Some(Running {
        site: name.to_owned(),
        cause,
        started,
        stage: Stage::Dependencies,
        note: None,
        done: Vec::new(),
    });
    let _ = app.emit(CHANGED, ());
    let (proxy, local) = toolbox::surroundings().await?;
    let (kind, mark) = {
        let root = root.clone();
        blocking(move || Ok((Kind::of(&root), cipi_guard::mark(&root)))).await?
    };
    let place = Place {
        site,
        root,
        kind,
        proxy,
        local,
    };
    let mut going = Going {
        app,
        began: Instant::now(),
    };
    let mut found = Vec::new();

    going.enter(Stage::Dependencies);
    let audited = dependencies(&place, started, &going, &mut found).await;

    going.enter(Stage::Secrets);
    let at = place.root.clone();
    found.extend(blocking(move || Ok(cipi_guard::look_for_secrets(&at))).await?);
    if let Some(names) = tracked(&place).await {
        found.extend(cipi_guard::tracked(names.split('\0')));
    }
    going.leave(Stage::Secrets, None, Vec::new());

    going.enter(Stage::Settings);
    let at = place.root.clone();
    found.extend(blocking(move || Ok(cipi_guard::look_at_settings(&at, kind))).await?);
    going.leave(Stage::Settings, None, Vec::new());

    going.enter(Stage::Code);
    let checkpoint = code(app, &place, audited, &going, &mut found).await?;

    going.enter(Stage::Exposure);
    exposure(app, &place, started, &going, &mut found).await;

    let stages = hold(&RUNNING)
        .as_ref()
        .map_or_else(Vec::new, |r| r.done.clone());
    let (folder, name) = (folder(app), name.to_owned());
    blocking(move || {
        let mut kept = kept(&folder);
        let report = kept
            .reports
            .entry(name.clone())
            .or_insert_with(|| Report::new(&name));
        report.started = started;
        report.cause = cause;
        report.mark = mark;
        let without = kind == Kind::Laravel && checkpoint.is_none();
        report.checkpoint = checkpoint;
        let news = report.take_in(found, stages, without, now());
        write(&file_of(&folder, &name), report)?;
        Ok(news)
    })
    .await
}

/// Packages, versions, and the plugins of `WordPress`. Says whether osv.dev
/// answered.
async fn dependencies(place: &Place, at: u64, going: &Going<'_>, found: &mut Vec<Finding>) -> bool {
    let root = place.root.clone();
    let (packages, private, project) = blocking(move || {
        let (packages, private) = cipi_checks::installed(&root);
        Ok((packages, private, cipi_checks::look_at(&root)))
    })
    .await
    .unwrap_or_else(|_| (Vec::new(), 0, cipi_checks::look_at(Path::new(""))));
    let mut problems = Vec::new();
    let mut looked = Vec::new();
    let mut audited = true;
    if !packages.is_empty() {
        looked.push(counted(packages.len(), "package"));
        going.note("osv.dev");
        match cipi_checks::audit(packages, private, &place.proxy).await {
            Ok(audit) => found.extend(cipi_guard::from_audit(&audit)),
            Err(e) => {
                audited = false;
                problems.push(format!("osv.dev did not answer: {e}"));
            }
        }
    }
    if place.kind == Kind::WordPress {
        going.note("wordpress.org");
        match cipi_guard::look_at_wordpress(&place.root, at, &place.proxy).await {
            Ok((of_it, extensions)) => {
                looked.push(counted(extensions, "plugin and theme"));
                found.extend(of_it);
            }
            Err(e) => problems.push(format!("wordpress.org did not answer: {e}")),
        }
    }
    if place.kind != Kind::Laravel {
        // Checkpoint tells this of a Laravel site.
        going.note("endoflife.date");
        let php = place.site.entry.site.php();
        let mut versions = project.versions;
        if place.kind == Kind::WordPress || project.composer {
            versions.push(Version {
                product: "php".to_owned(),
                name: "PHP".to_owned(),
                version: format!("{}.{}", php.major, php.minor),
                from: "the site".to_owned(),
            });
        }
        // wordpress.org has just said it better.
        versions.retain(|v| v.product != "wordpress");
        for version in &versions {
            if let Ok(Some(releases)) = cipi_checks::lifecycle(&version.product, &place.proxy).await
            {
                found.extend(cipi_guard::lifecycle(version, &releases, at));
            }
        }
    }
    let looked = (!looked.is_empty()).then(|| looked.join(", "));
    going.leave(Stage::Dependencies, looked, problems);
    audited
}

fn counted(n: usize, what: &str) -> String {
    match (n, what.split_once(" and ")) {
        (1, None) => format!("1 {what}"),
        (n, None) => format!("{n} {what}s"),
        (n, Some((one, other))) => format!("{n} {one}s and {other}s"),
    }
}

/// The names of the files Git keeps, or nothing without a repository.
async fn tracked(place: &Place) -> Option<String> {
    if !place.root.join(".git").exists() {
        return None;
    }
    let out = place
        .site
        .command("git")
        // A repository can name a program to run at each command.
        .args(["-c", "core.fsmonitor=false", "ls-files", "-z"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .await
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Checkpoint for Laravel, the rules of `cipi_guard` for the rest. Brings back
/// the version of the Checkpoint that read the site.
async fn code(
    app: &AppHandle,
    place: &Place,
    audited: bool,
    going: &Going<'_>,
    found: &mut Vec<Finding>,
) -> Result<Option<String>, GuiError> {
    let mut problems = Vec::new();
    let mut looked = None;
    let mut version = None;
    if place.kind == Kind::Laravel {
        match checkpoint(app, place, audited, going).await {
            Ok((mut of_it, checks, with)) => {
                // A key may be in a file both read.
                let places: Vec<_> = found
                    .iter()
                    .filter(|f| f.stage == Stage::Secrets)
                    .filter_map(|f| f.place.clone())
                    .collect();
                of_it.retain(|f| {
                    f.stage != Stage::Secrets
                        || f.place.as_ref().is_none_or(|p| !places.contains(p))
                });
                found.extend(of_it);
                looked = Some(format!("{} of Checkpoint {with}", counted(checks, "check")));
                version = Some(with);
            }
            Err(e) => problems.push(e.message),
        }
    }
    if version.is_none() {
        let (root, kind) = (place.root.clone(), place.kind);
        found.extend(blocking(move || Ok(cipi_guard::look_at_code(&root, kind))).await?);
    }
    going.leave(Stage::Code, looked, problems);
    Ok(version)
}

fn said(code: &str, message: impl Into<String>) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.into(),
    }
}

/// Runs Checkpoint on a site: what it found, how many checks it made, and its
/// version.
async fn checkpoint(
    app: &AppHandle,
    place: &Place,
    audited: bool,
    going: &Going<'_>,
) -> Result<(Vec<Finding>, usize, String), GuiError> {
    let php = place.site.entry.site.php();
    if (php.major, php.minor) < (8, 1) {
        return Err(said(
            "php_old",
            format!("Checkpoint needs PHP 8.1, and this site is on {php}."),
        ));
    }
    if !place.root.join("vendor/autoload.php").is_file() {
        return Err(said(
            "not_installed",
            "Checkpoint needs the packages of the site: run composer install, then look again.",
        ));
    }
    let path = place.site.path_with(&local_shell::login_path().await);
    let folder = folder(app).join("checkpoint");
    let own = place.root.join("vendor");
    let (package, installed) = if own.join(SCANNER).is_file() {
        (own.join(PACKAGE), own)
    } else {
        going.note("Getting Checkpoint");
        bring(&folder, &path).await?;
        (folder.join("vendor").join(PACKAGE), folder.join("vendor"))
    };
    let version = version_in(&installed).unwrap_or_else(|| "1".to_owned());
    let runner = folder.join("run.php");
    assistants::put(&runner, cipi_guard::RUNNER.as_bytes())?;

    let mut args = vec![
        // What a package says of its own age would be among the answers.
        "-d".into(),
        "display_errors=stderr".into(),
        "-d".into(),
        "memory_limit=-1".into(),
        runner.into_os_string(),
        place.root.clone().into_os_string(),
        package.into_os_string(),
    ];
    args.extend(MADE_HERE.iter().map(Into::into));
    if audited {
        args.extend(ON_PACKAGES.iter().map(Into::into));
    }
    let mut command = place.site.php_command(args)?;
    command
        .env("PATH", path)
        .env("XDEBUG_MODE", "off")
        .env("COMPOSER_NO_INTERACTION", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|e| said("php", format!("Checkpoint did not start: {e}")))?;
    let (out, err) = (child.stdout.take(), child.stderr.take());
    let mut found = Vec::new();
    let mut checks = 0;
    let heard = async {
        let Some(out) = out else { return };
        let mut lines = BufReader::new(out).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let Ok(heard) = serde_json::from_str::<Heard>(&line) else {
                continue;
            };
            if heard.status.is_none() {
                going.note(&heard.check);
                continue;
            }
            checks += 1;
            found.extend(cipi_guard::from_checkpoint(&heard));
        }
    };
    let complaint = async {
        let mut last = String::new();
        if let Some(err) = err {
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if line.contains("Fatal error") || last.is_empty() {
                    last = line;
                }
            }
        }
        last
    };
    let ended = tokio::time::timeout(CHECKPOINT_LIMIT, async {
        let ((), complaint) = tokio::join!(heard, complaint);
        (child.wait().await, complaint)
    })
    .await;
    match ended {
        Err(_) => Err(said("slow", "Checkpoint took too long, and was stopped.")),
        Ok((_, complaint)) if checks == 0 => Err(said(
            "broken",
            format!("Checkpoint could not read the site: {}", complaint.trim()),
        )),
        Ok(_) => Ok((found, checks, version)),
    }
}

const PACKAGE: &str = "andreapollastri/checkpoint";
const SCANNER: &str = "andreapollastri/checkpoint/src/Scanner.php";

/// The version of Checkpoint in a `vendor` folder.
fn version_in(vendor: &Path) -> Option<String> {
    let text = std::fs::read_to_string(vendor.join("composer/installed.json")).ok()?;
    let all: serde_json::Value = serde_json::from_str(&text).ok()?;
    all.get("packages")?
        .as_array()?
        .iter()
        .find(|p| p.get("name").and_then(serde_json::Value::as_str) == Some(PACKAGE))?
        .get("version")?
        .as_str()
        .map(|v| v.trim_start_matches('v').to_owned())
}

/// Gets Checkpoint in a folder of its own, and a newer one once a week.
async fn bring(folder: &Path, path: &std::ffi::OsStr) -> Result<(), GuiError> {
    let has = folder.join("vendor").join(SCANNER).is_file();
    let lock = folder.join("composer.lock");
    let young = std::fs::metadata(&lock)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age.as_secs() < WEEK);
    if has && young {
        return Ok(());
    }
    assistants::put(
        &folder.join("composer.json"),
        cipi_guard::CHECKPOINT_JSON.as_bytes(),
    )?;
    let out = tokio::process::Command::new("composer")
        .args([
            "update",
            "--no-interaction",
            "--no-progress",
            "--no-plugins",
            "--no-scripts",
            "--prefer-dist",
        ])
        .current_dir(folder)
        .env("PATH", path)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .output()
        .await;
    if folder.join("vendor").join(SCANNER).is_file() {
        if out.is_ok_and(|o| o.status.success()) {
            // Composer leaves the file alone when nothing is newer.
            if let Ok(bytes) = std::fs::read(&lock) {
                let _ = assistants::put(&lock, &bytes);
            }
        }
        // Offline, the one from last week does.
        return Ok(());
    }
    Err(match out {
        Err(_) => said(
            "no_composer",
            "Composer brings Checkpoint, and it is not on this computer. Install it in Local, Tools.",
        ),
        Ok(out) => {
            let why = String::from_utf8_lossy(&out.stderr);
            let why = why.lines().map(str::trim).find(|l| !l.is_empty());
            said(
                "composer",
                format!("Checkpoint could not be downloaded: {}", why.unwrap_or("no answer")),
            )
        }
    })
}

/// The address the site has on this computer.
pub(super) fn address(entry: &cipi_ipc::SiteEntry, tld: &str, status: &StatusReport) -> String {
    let host = entry
        .primary_domain
        .clone()
        .unwrap_or_else(|| format!("{}.{tld}", entry.site.name()));
    let (scheme, bound, usual) = if entry.site.secure() {
        ("https", status.https.bound, 443)
    } else {
        ("http", status.http.bound, 80)
    };
    let plain = status.port_redirect == Some(true) || bound == 0 || bound == usual;
    if plain {
        format!("{scheme}://{host}")
    } else {
        format!("{scheme}://{host}:{bound}")
    }
}

/// What the site answers here, and online when the user gave its address.
async fn exposure(
    app: &AppHandle,
    place: &Place,
    at: u64,
    going: &Going<'_>,
    found: &mut Vec<Finding>,
) {
    let mut places = Vec::new();
    let mut problems = Vec::new();
    match exchange(&Request::Status).await {
        Ok(Response::Status { report: status }) => places.push(Outside {
            url: address(&place.site.entry, &place.local.tld, &status),
            public: false,
        }),
        _ => problems.push("The address of the site is not known.".to_owned()),
    }
    let (folder, name) = (folder(app), place.site.name().to_owned());
    let public = blocking(move || Ok(kept(&folder).watch.addresses.get(&name).cloned())).await;
    if let Ok(Some(url)) = public {
        places.push(Outside { url, public: true });
    }
    let mut looked = Vec::new();
    for outside in places {
        let host = outside
            .url
            .split_once("://")
            .map_or(outside.url.as_str(), |(_, host)| host)
            .to_owned();
        going.note(&host);
        match cipi_guard::look_from_outside(&outside, place.kind, at, &place.proxy, &place.local)
            .await
        {
            Ok(of_it) => {
                found.extend(of_it);
                looked.push(host);
            }
            Err(e) => problems.push(e.to_string()),
        }
    }
    let looked = (!looked.is_empty()).then(|| looked.join(", "));
    going.leave(Stage::Exposure, looked, problems);
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn tells_how_many_in_words() {
        assert_eq!(counted(1, "package"), "1 package");
        assert_eq!(counted(212, "package"), "212 packages");
        assert_eq!(counted(14, "plugin and theme"), "14 plugins and themes");
    }

    #[test]
    fn a_notification_says_the_first_and_how_many() {
        let finding = |title: &str| Finding::new("r", title, Stage::Code, Severity::High, title);
        let (one, two) = (finding("A hole"), finding("Another"));
        assert_eq!(
            words("shop", &[&one]),
            ("A new problem in shop".to_owned(), "A hole".to_owned())
        );
        assert_eq!(
            words("shop", &[&one, &two]),
            (
                "2 new problems in shop".to_owned(),
                "A hole, and 1 more.".to_owned()
            )
        );
    }

    #[test]
    fn knows_which_checkpoint_it_has() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("composer")).unwrap();
        std::fs::write(
            dir.path().join("composer/installed.json"),
            r#"{"packages":[{"name":"a/b","version":"1"},{"name":"andreapollastri/checkpoint","version":"v1.3.1"}]}"#,
        )
        .unwrap();
        assert_eq!(version_in(dir.path()).as_deref(), Some("1.3.1"));
    }
}
