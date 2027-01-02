//! What the sites say about themselves, and what they take of the computer:
//! the logs, the errors in them, and the processes. `cipi-observe` reads them;
//! this finds the sites.

use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, PoisonError};

use cipi_observe::app::{self, App};
use cipi_observe::faults::{self, Fault, Faults, Site};
use cipi_observe::logs::{self, Entry, Log, Source, Whose};
use cipi_observe::machine::{Machine, Places, View};
use cipi_platform::{ActivePaths, Paths, PlatformDirs};
use serde::Serialize;

use super::site_env::{self, SiteEnv};
use crate::error::GuiError;

static FAULTS: LazyLock<Faults> = LazyLock::new(Faults::default);
static MACHINE: LazyLock<Mutex<Machine>> = LazyLock::new(Mutex::default);

/// What is read of a log at a time.
const PAGE: u64 = 384 * 1024;

fn dirs() -> Result<PlatformDirs, GuiError> {
    ActivePaths::new()
        .resolve()
        .map_err(|e| GuiError::internal(e.to_string()))
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, GuiError> + Send + 'static,
) -> Result<T, GuiError> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| GuiError::internal(e.to_string()))?
}

/// A site, and where Cipi keeps what its processes write.
fn looked_at(env: &SiteEnv, dirs: &PlatformDirs) -> Site {
    Site {
        name: env.name().to_owned(),
        root: env.root().to_path_buf(),
        beside: vec![dirs.state.join("site-processes").join(env.name())],
    }
}

/// What a site is made with.
#[derive(Debug, Serialize)]
pub struct Made {
    site: String,
    app: App,
}

/// What each site is made with: each has its own queue and its own schedule.
#[tauri::command]
pub async fn observe_apps() -> Result<Vec<Made>, GuiError> {
    let sites = site_env::all().await?;
    blocking(move || {
        Ok(sites
            .iter()
            .map(|s| Made {
                site: s.name().to_owned(),
                app: App::of(s.root()),
            })
            .collect())
    })
    .await
}

/// The site of this name, or all of them.
async fn sites(named: Option<String>) -> Result<(Vec<Site>, PathBuf), GuiError> {
    let dirs = dirs()?;
    let found = match named {
        Some(name) => vec![site_env::find(&name).await?],
        None => site_env::all().await?,
    };
    let found = found.iter().map(|s| looked_at(s, &dirs)).collect();
    Ok((found, dirs.state))
}

/// The errors in the logs of `site`, or of all, since `since`.
#[tauri::command]
pub async fn observe_faults(site: Option<String>, since: i64) -> Result<Vec<Fault>, GuiError> {
    let (sites, state) = sites(site).await?;
    blocking(move || Ok(FAULTS.of(&sites, &app::of_php(&state), since))).await
}

/// A log, and whose it is: of nobody when more sites share it.
#[derive(Debug, Serialize)]
pub struct Found {
    site: Option<String>,
    #[serde(flatten)]
    source: Source,
}

fn logs_of(sites: &[Site], state: &Path) -> Vec<Found> {
    let mut all: Vec<Found> = sites
        .iter()
        .flat_map(|site| {
            App::of(&site.root)
                .logs(&site.root, &site.beside)
                .into_iter()
                .map(|source| Found {
                    site: Some(site.name.clone()),
                    source,
                })
        })
        .collect();
    all.extend(
        app::of_php(state)
            .into_iter()
            .map(|source| Found { site: None, source }),
    );
    all
}

/// PHP starts a new log each time Cipi does. The last of each version is the
/// one to look at.
fn last_of_php(all: Vec<Found>) -> Vec<Found> {
    let mut shown: Vec<Found> = Vec::new();
    for log in all {
        let held = shown
            .iter_mut()
            .find(|s| log.site.is_none() && s.site.is_none() && s.source.name == log.source.name);
        match held {
            Some(held) if held.source.at < log.source.at => *held = log,
            Some(_) => {}
            None => shown.push(log),
        }
    }
    shown
}

/// The logs of a site, or of all, and those of PHP.
#[tauri::command]
pub async fn observe_logs(site: Option<String>) -> Result<Vec<Found>, GuiError> {
    let (sites, state) = sites(site).await?;
    blocking(move || Ok(last_of_php(logs_of(&sites, &state)))).await
}

/// Runs `work` on a log Cipi knows: the UI names one by its path, and no other
/// file is opened. Without a site it is one that all of them share.
async fn on_log<T: Send + 'static>(
    site: Option<String>,
    path: PathBuf,
    work: impl FnOnce(Whose<'_>, &Path) -> std::io::Result<T> + Send + 'static,
) -> Result<T, GuiError> {
    let alone = site.is_some();
    let (sites, state) = sites(site).await?;
    blocking(move || {
        let known = logs_of(&sites, &state)
            .iter()
            .any(|log| log.source.path == path && log.site.is_some() == alone);
        if !known {
            return Err(GuiError {
                code: "gone".to_owned(),
                message: "This log is not there any more.".to_owned(),
            });
        }
        let names: Vec<(String, PathBuf)> = sites
            .iter()
            .map(|s| (s.name.clone(), s.root.clone()))
            .collect();
        let whose = match sites.first() {
            Some(site) if alone => Whose::Of(&site.root),
            _ => Whose::Shared(&names),
        };
        work(whose, &path)
            .map_err(|e| GuiError::internal(format!("The log could not be read: {e}")))
    })
    .await
}

/// The last entries of a log, or the last before `before`.
#[tauri::command]
pub async fn observe_log(
    site: Option<String>,
    path: PathBuf,
    before: Option<u64>,
) -> Result<Log, GuiError> {
    on_log(site, path, move |whose, path| {
        logs::read(whose, path, before, PAGE)
    })
    .await
}

/// The entry an error was last seen in.
#[tauri::command]
pub async fn observe_entry(
    site: Option<String>,
    path: PathBuf,
    offset: u64,
) -> Result<Option<Entry>, GuiError> {
    on_log(site, path, move |whose, path| {
        faults::at(whose, path, offset)
    })
    .await
}

/// Empties a log. The file stays: what writes it may have it open.
#[tauri::command]
pub async fn observe_empty_log(site: Option<String>, path: PathBuf) -> Result<(), GuiError> {
    on_log(site, path, |_, path| {
        std::fs::OpenOptions::new()
            .write(true)
            .open(path)?
            .set_len(0)
    })
    .await
}

/// The computer, and what Cipi and the sites take of it.
#[tauri::command]
pub async fn observe_machine() -> Result<View, GuiError> {
    let places = Places {
        data: dirs()?.data,
        sites: site_env::all()
            .await?
            .iter()
            .map(|s| (s.name().to_owned(), s.root().to_path_buf()))
            .collect(),
    };
    blocking(move || {
        let mut machine = MACHINE.lock().unwrap_or_else(PoisonError::into_inner);
        Ok(machine.look(&places))
    })
    .await
}
