//! The Git area for the UI. Everything runs the user's own git through
//! `cipi_git`; this module knows which repositories there are, runs one action
//! at a time in each, and passes progress on.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};

use cipi_git::{
    Action, Block, Branch, CommitDetail, CommitFile, Compare, DiffOptions, DiffTarget, FileDiff,
    Found, GitError, LogPage, LogQuery, Outcome, Quiet, Registry, Repo, Snapshot, Stash, Summary,
    SystemGit, Watch,
};
use cipi_platform::IdeLauncher;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use super::{blocking, Areas};
use crate::error::GuiError;

/// Sent while git works, with the task it is about.
const PROGRESS: &str = "git-progress";

/// What the commands share. The webview names a repository by the id it was
/// given in the list, so that the folders worked on are the ones found here.
#[derive(Default)]
struct State {
    roots: BTreeMap<String, PathBuf>,
    /// One action at a time in each repository.
    locks: BTreeMap<String, Arc<Mutex<()>>>,
    /// The tasks the user gave up on.
    cancelled: BTreeSet<String>,
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(Mutex::default);

fn state() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(PoisonError::into_inner)
}

impl From<GitError> for GuiError {
    /// The details, when there are any, follow the message after an empty line.
    fn from(error: GitError) -> Self {
        let message = match error.detail() {
            Some(detail) => format!("{error}\n\n{detail}"),
            None => error.to_string(),
        };
        Self {
            code: error.code().to_owned(),
            message,
        }
    }
}

fn io(error: std::io::Error) -> GuiError {
    GitError::Io(error).into()
}

fn system_git() -> SystemGit {
    let home = crate::daemon::home_dir();
    let path = cipi_git::search_path(std::env::var_os("PATH").as_deref(), home.as_deref());
    SystemGit::new(&path, home.as_deref())
}

fn registry(app: &AppHandle) -> Registry {
    Registry::new(app.state::<Areas>().dir.join("git.json"))
}

/// The state file of version 2.0, which lists take over once.
pub(super) fn old_state_file() -> Option<PathBuf> {
    let home = crate::daemon::home_dir()?;
    let dir = if cfg!(target_os = "macos") {
        home.join("Library/Application Support")
    } else {
        home.join(".config")
    };
    Some(dir.join("Cipi/cipi-desktop.json"))
}

fn root_of(id: &str) -> Result<PathBuf, GuiError> {
    state().roots.get(id).cloned().ok_or_else(|| GuiError {
        code: "unknown_repository".to_owned(),
        message: "This repository is not in the list any more.".to_owned(),
    })
}

/// Runs `f` with an open repository, off the async runtime.
async fn with_repo<T: Send + 'static>(
    repo: String,
    f: impl FnOnce(&Repo<'_>) -> Result<T, GitError> + Send + 'static,
) -> Result<T, GuiError> {
    blocking(move || {
        let git = system_git();
        Ok(f(&Repo::open(&git, &root_of(&repo)?)?)?)
    })
    .await
}

/// A local site and the folder it is served from.
#[derive(Debug, Deserialize)]
pub struct Site {
    name: String,
    path: PathBuf,
}

/// A repository of the list.
#[derive(Debug, Clone, Serialize)]
pub struct Listed {
    #[serde(flatten)]
    found: Found,
    /// The local sites served from it.
    sites: Vec<String>,
    /// The user added it by hand.
    added: bool,
    /// Its folder is gone, or is no repository any more.
    missing: bool,
}

/// One entry for each repository, however many sites are in it.
fn list(sites: &[Site], added: &[PathBuf], home: Option<&Path>) -> Vec<Listed> {
    let mut all: Vec<Listed> = Vec::new();
    for site in sites {
        let Some(found) = cipi_git::discover(&site.path, home) else {
            continue;
        };
        if let Some(known) = all.iter_mut().find(|l| l.found.root == found.root) {
            known.sites.push(site.name.clone());
        } else {
            all.push(Listed {
                found,
                sites: vec![site.name.clone()],
                added: false,
                missing: false,
            });
        }
    }
    for path in added {
        let found = cipi_git::discover(path, home);
        let missing = found.is_none();
        let found = found.unwrap_or_else(|| Found::at(path));
        if let Some(known) = all.iter_mut().find(|l| l.found.root == found.root) {
            known.added = true;
        } else {
            all.push(Listed {
                found,
                sites: Vec::new(),
                added: true,
                missing,
            });
        }
    }
    all.sort_by_key(|l| (l.found.name.to_lowercase(), l.found.root.clone()));
    all
}

/// The repositories the sites are in, and the ones added by hand.
#[tauri::command]
pub async fn git_repositories(app: AppHandle, sites: Vec<Site>) -> Result<Vec<Listed>, GuiError> {
    blocking(move || {
        let added = registry(&app)
            .load(old_state_file().as_deref())
            .map_err(io)?;
        let all = list(&sites, &added, crate::daemon::home_dir().as_deref());
        let roots = all
            .iter()
            .map(|l| (l.found.id.clone(), l.found.root.clone()));
        state().roots = roots.collect();
        Ok(all)
    })
    .await
}

/// Puts the repository `folder` is in on the list.
fn remember(app: &AppHandle, folder: &Path) -> Result<Listed, GuiError> {
    let found = cipi_git::discover(folder, crate::daemon::home_dir().as_deref())
        .ok_or(GitError::NotARepository)?;
    registry(app).add(&found.root).map_err(io)?;
    state().roots.insert(found.id.clone(), found.root.clone());
    Ok(Listed {
        found,
        sites: Vec::new(),
        added: true,
        missing: false,
    })
}

#[tauri::command]
pub async fn git_add(app: AppHandle, path: PathBuf) -> Result<Listed, GuiError> {
    blocking(move || remember(&app, &path)).await
}

/// Starts a repository in a folder and puts it on the list.
#[tauri::command]
pub async fn git_init(app: AppHandle, path: PathBuf) -> Result<Listed, GuiError> {
    blocking(move || {
        cipi_git::init(&system_git(), &path)?;
        remember(&app, &path)
    })
    .await
}

/// Takes a repository off the list. Its files stay.
#[tauri::command]
pub async fn git_forget(app: AppHandle, repo: String) -> Result<(), GuiError> {
    blocking(move || registry(&app).remove(&root_of(&repo)?).map_err(io)).await
}

#[tauri::command]
pub async fn git_trust(repo: String) -> Result<(), GuiError> {
    blocking(move || Ok(cipi_git::trust(&system_git(), &root_of(&repo)?)?)).await
}

#[tauri::command]
pub async fn git_summary(repo: String) -> Result<Summary, GuiError> {
    with_repo(repo, |r| r.summary()).await
}

#[tauri::command]
pub async fn git_snapshot(repo: String) -> Result<Snapshot, GuiError> {
    with_repo(repo, |r| r.snapshot()).await
}

#[tauri::command]
pub async fn git_branches(repo: String) -> Result<Vec<Branch>, GuiError> {
    with_repo(repo, |r| r.branches()).await
}

#[tauri::command]
pub async fn git_log(repo: String, query: LogQuery) -> Result<LogPage, GuiError> {
    with_repo(repo, move |r| r.log(&query)).await
}

#[tauri::command]
pub async fn git_commit(repo: String, hash: String) -> Result<CommitDetail, GuiError> {
    with_repo(repo, move |r| r.commit(&hash)).await
}

#[tauri::command]
pub async fn git_diff(
    repo: String,
    target: DiffTarget,
    options: DiffOptions,
) -> Result<Vec<FileDiff>, GuiError> {
    with_repo(repo, move |r| r.diff(&target, &options)).await
}

#[tauri::command]
pub async fn git_stashes(repo: String) -> Result<Vec<Stash>, GuiError> {
    with_repo(repo, |r| r.stashes()).await
}

#[tauri::command]
pub async fn git_stash_files(repo: String, hash: String) -> Result<Vec<CommitFile>, GuiError> {
    with_repo(repo, move |r| r.stash_files(&hash)).await
}

/// A file in conflict, cut into what both sides agree on and what not.
#[derive(Debug, Serialize)]
pub struct ConflictedFile {
    blocks: Vec<Block>,
    digest: String,
}

#[tauri::command]
pub async fn git_conflict(repo: String, path: String) -> Result<ConflictedFile, GuiError> {
    with_repo(repo, move |r| {
        let (blocks, digest) = r.conflict(&path)?;
        Ok(ConflictedFile { blocks, digest })
    })
    .await
}

#[tauri::command]
pub async fn git_compare(
    repo: String,
    from: String,
    to: String,
) -> Result<Option<Compare>, GuiError> {
    with_repo(repo, move |r| r.compare(&from, &to)).await
}

/// Passes what git says on to the windows, and the user's cancel on to git.
struct Follow {
    app: AppHandle,
    task: String,
}

#[derive(Clone, Serialize)]
struct Progress<'a> {
    task: &'a str,
    line: &'a str,
}

impl Follow {
    fn start(app: AppHandle, task: String) -> Self {
        state().cancelled.remove(&task);
        Self { app, task }
    }
}

impl Watch for Follow {
    fn progress(&self, line: &str) {
        let line = cipi_git::redact(line);
        let _ = self.app.emit(
            PROGRESS,
            Progress {
                task: &self.task,
                line: &line,
            },
        );
    }

    fn cancelled(&self) -> bool {
        state().cancelled.contains(&self.task)
    }
}

impl Drop for Follow {
    fn drop(&mut self) {
        state().cancelled.remove(&self.task);
    }
}

/// Does one thing to a repository. With a `task` its progress is sent to the
/// windows and it can be cancelled.
#[tauri::command]
pub async fn git_act(
    app: AppHandle,
    repo: String,
    action: Action,
    task: Option<String>,
) -> Result<Outcome, GuiError> {
    blocking(move || {
        let lock = Arc::clone(state().locks.entry(repo.clone()).or_default());
        let _one_at_a_time = lock.lock().unwrap_or_else(PoisonError::into_inner);
        let git = system_git();
        let repo = Repo::open(&git, &root_of(&repo)?)?;
        let outcome = match task {
            Some(task) => repo.act(&action, &Follow::start(app, task))?,
            None => repo.act(&action, &Quiet)?,
        };
        Ok(outcome)
    })
    .await
}

/// Clones into a new folder of `parent` and puts it on the list.
#[tauri::command]
pub async fn git_clone(
    app: AppHandle,
    url: String,
    parent: PathBuf,
    name: String,
    task: String,
) -> Result<Listed, GuiError> {
    blocking(move || {
        let follow = Follow::start(app.clone(), task);
        let root = cipi_git::clone(&system_git(), &url, &parent, &name, &follow)?;
        remember(&app, &root)
    })
    .await
}

#[tauri::command]
pub fn git_cancel(task: String) {
    state().cancelled.insert(task);
}

/// Opens a repository, or a file of it, in one of the editors found here.
#[tauri::command]
pub async fn git_open_in_ide(
    repo: String,
    path: Option<String>,
    ide: String,
) -> Result<(), GuiError> {
    blocking(move || {
        let git = system_git();
        let repo = Repo::open(&git, &root_of(&repo)?)?;
        let target = match path {
            Some(path) => repo.inside(&path)?,
            None => repo.root().to_path_buf(),
        };
        let launcher = cipi_platform::ActiveIdeLauncher::new();
        let found = launcher.detect().into_iter().find(|i| i.id == ide);
        let found = found.ok_or_else(|| GuiError {
            code: "no_editor".to_owned(),
            message: "This editor is not installed any more. Choose another one in Settings."
                .to_owned(),
        })?;
        launcher
            .launch(&found, &target)
            .map_err(|e| GuiError::internal(e.to_string()))
    })
    .await
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn sites_of_one_repository_share_an_entry() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().canonicalize().unwrap();
        for folder in [
            "shop/.git",
            "shop/public",
            "shop/admin/public",
            "blog",
            "tools/.git",
        ] {
            std::fs::create_dir_all(home.join(folder)).unwrap();
        }
        let site = |name: &str, folder: &str| Site {
            name: name.to_owned(),
            path: home.join(folder),
        };
        let sites = [
            site("shop", "shop/public"),
            site("admin", "shop/admin/public"),
            site("blog", "blog"),
        ];
        let added = ["shop", "tools", "gone"].map(|f| home.join(f));
        let all = list(&sites, &added, Some(&home));
        let shown: Vec<_> = all
            .iter()
            .map(|l| (l.found.name.as_str(), l.sites.len(), l.added, l.missing))
            .collect();
        assert_eq!(
            shown,
            [
                ("gone", 0, true, true),
                ("shop", 2, true, false),
                ("tools", 0, true, false)
            ]
        );
    }

    #[test]
    fn what_git_said_follows_the_message() {
        let error: GuiError = GitError::InTheWay {
            files: vec!["a.php".to_owned(), "b.php".to_owned()],
        }
        .into();
        assert_eq!(error.code, "in_the_way");
        let (message, detail) = error.message.split_once("\n\n").unwrap();
        assert!(message.starts_with("Files you changed"));
        assert_eq!(detail, "a.php\nb.php");
    }

    #[test]
    fn a_repository_that_was_never_listed_is_unknown() {
        assert_eq!(
            root_of("nothing-000000").unwrap_err().code,
            "unknown_repository"
        );
    }
}
