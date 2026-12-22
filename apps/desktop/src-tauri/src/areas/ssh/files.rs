//! The files of a server, and what moves between it and this computer.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use cipi_ssh::{Conflict, Counters, Files, Listing, Snapshot, SshError, TextRead};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::AppHandle;
use tokio::time::interval;
use tokio_util::sync::CancellationToken;

use super::super::blocking;
use super::{held, ssh};
use crate::error::GuiError;

/// The largest file that opens in the editor.
const EDITABLE: u64 = 2 * 1024 * 1024;

/// How often progress is told.
const TICK: Duration = Duration::from_millis(150);

async fn files(app: &AppHandle, session: &str) -> Result<Files, GuiError> {
    let session = ssh(app).session(session)?;
    Ok(session.browsing().await?.clone())
}

/// A folder with where the user's home is.
#[derive(Debug, Serialize)]
pub struct Folder {
    #[serde(flatten)]
    listing: Listing,
    home: String,
    /// Free and total bytes of its disk, when the server says.
    space: Option<(u64, u64)>,
}

/// Lists a folder; `path: null` is where the connection starts, or the home
/// when that is not there.
#[tauri::command]
pub async fn ssh_files_list(
    app: AppHandle,
    session: String,
    path: Option<String>,
) -> Result<Folder, GuiError> {
    let start = ssh(&app).session(&session)?.directory.clone();
    let files = files(&app, &session).await?;
    let listing = match path {
        Some(path) => files.list(&path).await?,
        None => match files.list(&start).await {
            Ok(listing) => listing,
            Err(SshError::File { .. }) => files.list(files.home()).await?,
            Err(e) => return Err(e.into()),
        },
    };
    let space = files.free_space(&listing.path).await;
    Ok(Folder {
        listing,
        home: files.home().to_owned(),
        space,
    })
}

#[tauri::command]
pub async fn ssh_files_create(
    app: AppHandle,
    session: String,
    path: String,
    folder: bool,
) -> Result<(), GuiError> {
    let files = files(&app, &session).await?;
    if folder {
        files.create_folder(&path).await?;
    } else {
        files.create_file(&path).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_files_rename(
    app: AppHandle,
    session: String,
    from: String,
    to: String,
) -> Result<(), GuiError> {
    Ok(files(&app, &session).await?.rename(&from, &to).await?)
}

/// Sets the permissions of files and folders, with `inside` those of all that
/// is in the folders too.
#[tauri::command]
pub async fn ssh_files_mode(
    app: AppHandle,
    session: String,
    paths: Vec<String>,
    mode: u32,
    inside: bool,
) -> Result<(), GuiError> {
    let files = files(&app, &session).await?;
    for path in &paths {
        files.set_mode(path, mode, inside).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_files_read(
    app: AppHandle,
    session: String,
    path: String,
) -> Result<TextRead, GuiError> {
    Ok(files(&app, &session)
        .await?
        .read_text(&path, EDITABLE)
        .await?)
}

/// Saves a text file and returns its new version. The code `changed` says that
/// it is not the `version` that was opened; `version: null` saves anyway.
#[tauri::command]
pub async fn ssh_files_write(
    app: AppHandle,
    session: String,
    path: String,
    text: String,
    crlf: bool,
    version: Option<String>,
) -> Result<String, GuiError> {
    Ok(files(&app, &session)
        .await?
        .write_text(&path, &text, crlf, version.as_deref())
        .await?)
}

/// The names that are taken in a folder of the server.
#[tauri::command]
pub async fn ssh_files_taken(
    app: AppHandle,
    session: String,
    folder: String,
    names: Vec<String>,
) -> Result<Vec<String>, GuiError> {
    Ok(files(&app, &session).await?.taken(&folder, &names).await?)
}

/// The names that are taken in a folder of this computer.
#[tauri::command]
pub async fn ssh_local_taken(folder: PathBuf, names: Vec<String>) -> Result<Vec<String>, GuiError> {
    blocking(move || {
        Ok(names
            .into_iter()
            .filter(|name| folder.join(name).exists())
            .collect())
    })
    .await
}

/// Something that takes a while.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Job {
    /// Files and folders of this computer into a folder of the server.
    Upload {
        sources: Vec<PathBuf>,
        folder: String,
        conflict: Conflict,
    },
    /// The other way round.
    Download {
        sources: Vec<String>,
        folder: PathBuf,
        conflict: Conflict,
    },
    /// Deleting files and folders of the server.
    Delete { paths: Vec<String> },
}

/// How far a [`Job`] is.
#[derive(Clone, Serialize)]
pub struct Progress {
    #[serde(flatten)]
    snapshot: Snapshot,
    /// `running`, `done`, `cancelled` or `failed`.
    state: &'static str,
    /// Why it failed.
    problem: Option<String>,
}

/// Starts a job and returns its id at once; `progress` follows it to its end.
#[tauri::command]
pub async fn ssh_transfer_start(
    app: AppHandle,
    session: String,
    job: Job,
    progress: Channel<Progress>,
) -> Result<String, GuiError> {
    let session = ssh(&app).session(&session)?;
    let files = session.moving().await?.clone();
    let id = cipi_vault::new_id();
    let cancel = CancellationToken::new();
    held(&ssh(&app).transfers).insert(id.clone(), cancel.clone());
    tauri::async_runtime::spawn({
        let id = id.clone();
        async move {
            let counters = Arc::new(Counters::default());
            let result = follow(&files, &job, &counters, &cancel, &progress).await;
            held(&ssh(&app).transfers).remove(&id);
            let (state, problem) = match result {
                Ok(()) => ("done", None),
                Err(SshError::Cancelled) => ("cancelled", None),
                Err(error) => ("failed", Some(error.to_string())),
            };
            let _ = progress.send(Progress {
                snapshot: counters.snapshot(),
                state,
                problem,
            });
        }
    });
    Ok(id)
}

/// Runs a job, telling how far it is on the way.
async fn follow(
    files: &Files,
    job: &Job,
    counters: &Counters,
    cancel: &CancellationToken,
    progress: &Channel<Progress>,
) -> Result<(), SshError> {
    let work = run(files, job, counters, cancel);
    tokio::pin!(work);
    let mut tick = interval(TICK);
    let mut last = None;
    loop {
        tokio::select! {
            result = &mut work => return result,
            _ = tick.tick() => {
                let snapshot = counters.snapshot();
                if last.as_ref() != Some(&snapshot) {
                    last = Some(snapshot.clone());
                    let _ = progress.send(Progress { snapshot, state: "running", problem: None });
                }
            }
        }
    }
}

async fn run(
    files: &Files,
    job: &Job,
    counters: &Counters,
    cancel: &CancellationToken,
) -> Result<(), SshError> {
    match job {
        Job::Upload {
            sources,
            folder,
            conflict,
        } => {
            files
                .upload(sources, folder, *conflict, counters, cancel)
                .await
        }
        Job::Download {
            sources,
            folder,
            conflict,
        } => {
            files
                .download(sources, folder, *conflict, counters, cancel)
                .await
        }
        Job::Delete { paths } => files.remove(paths, counters, cancel).await,
    }
}

#[tauri::command]
pub async fn ssh_transfer_cancel(app: AppHandle, transfer: String) -> Result<(), GuiError> {
    if let Some(cancel) = held(&ssh(&app).transfers).get(&transfer) {
        cancel.cancel();
    }
    Ok(())
}
