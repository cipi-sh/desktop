//! How the files of a site were before an assistant worked on them, to see
//! what it changed and to take it back.
//!
//! They are kept in a Git store of the app, outside the site: the user's own
//! repository is never touched, and a site without one can be taken back too.
//! What the project tells Git to ignore is not kept.

use std::path::{Path, PathBuf};

use cipi_git::{Call, GitError, Quiet, Runner, SystemGit};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::{blocking, site_env, Areas};
use crate::error::GuiError;

/// Never kept, whatever the project says: large, or made by a command.
const LEFT_OUT: &str = "/vendor/\nnode_modules/\n/wp-content/uploads/\n/wp-content/cache/\n/storage/framework/\n/storage/logs/\n/public/build/\n/.git/\n*.sql\n*.sqlite\n*.zip\n*.gz\n*.mp4\n*.log\n";

struct Keep {
    git: SystemGit,
    store: PathBuf,
    root: PathBuf,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum What {
    Added,
    Changed,
    Removed,
}

/// A file that is not as it was.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Changed {
    path: String,
    what: What,
    added: usize,
    removed: usize,
    binary: bool,
}

/// A file then and now. None where there was or is none.
#[derive(Debug, Serialize)]
pub struct ThenAndNow {
    before: Option<String>,
    after: Option<String>,
}

fn broke(error: GitError) -> GuiError {
    GuiError::internal(error.to_string())
}

fn valid(token: &str) -> Result<&str, GuiError> {
    if token.len() >= 40 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(token)
    } else {
        Err(GuiError::internal("no such moment"))
    }
}

impl Keep {
    fn open(store: PathBuf, root: &Path) -> Result<Self, GuiError> {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        let path = cipi_git::search_path(std::env::var_os("PATH").as_deref(), home.as_deref());
        let keep = Self {
            git: SystemGit::new(&path, home.as_deref())
                .with_env("GIT_DIR", &store)
                .with_env("GIT_WORK_TREE", root),
            store,
            root: root.to_path_buf(),
        };
        if !keep.store.join("HEAD").is_file() {
            std::fs::create_dir_all(&keep.store).map_err(|e| GuiError::internal(e.to_string()))?;
            keep.git(&["init", "--quiet"])?;
            keep.git(&["config", "core.autocrlf", "false"])?;
            keep.git(&["config", "gc.auto", "400"])?;
        }
        let info = keep.store.join("info");
        let _ = std::fs::create_dir_all(&info);
        let _ = std::fs::write(info.join("exclude"), LEFT_OUT);
        Ok(keep)
    }

    fn git(&self, args: &[&str]) -> Result<String, GuiError> {
        let out = self
            .git
            .run(&Call::act(&self.root).args(args), &Quiet)
            .and_then(cipi_git::Output::ok)
            .map_err(broke)?;
        Ok(out.text())
    }

    /// The files as they are now.
    fn now(&self) -> Result<String, GuiError> {
        // A file that cannot be read does not keep the others from it.
        let add = Call::act(&self.root).args(["add", "--all", "--ignore-errors", "--", "."]);
        self.git.run(&add, &Quiet).map_err(broke)?;
        Ok(self.git(&["write-tree"])?.trim().to_owned())
    }

    fn changes(&self, then: &str) -> Result<Vec<Changed>, GuiError> {
        let now = self.now()?;
        let numbers = self.git(&[
            "diff-tree",
            "-r",
            "-z",
            "--no-renames",
            "--numstat",
            then,
            &now,
        ])?;
        let kinds = self.git(&[
            "diff-tree",
            "-r",
            "-z",
            "--no-renames",
            "--name-status",
            then,
            &now,
        ])?;
        Ok(read_changes(&numbers, &kinds))
    }

    fn at(&self, tree: &str, path: &str) -> Option<String> {
        let show = Call::act(&self.root).args(["cat-file", "blob", &format!("{tree}:{path}")]);
        let out = self.git.run(&show, &Quiet).ok()?.ok().ok()?;
        Some(out.text())
    }

    /// Puts `paths` back as they were: written again, or removed when they
    /// were not there.
    fn restore(&self, then: &str, paths: &[String]) -> Result<(), GuiError> {
        let changed = self.changes(then)?;
        let wanted = |c: &&Changed| paths.contains(&c.path);
        let (new, old): (Vec<&Changed>, Vec<&Changed>) = changed
            .iter()
            .filter(wanted)
            .partition(|c| c.what == What::Added);
        for file in new {
            let at = site_env::inside(&self.root, &file.path)?;
            std::fs::remove_file(at)
                .map_err(|e| GuiError::internal(format!("{}: {e}", file.path)))?;
        }
        if old.is_empty() {
            return Ok(());
        }
        let names: Vec<&str> = old.iter().map(|c| c.path.as_str()).collect();
        let call = Call::act(&self.root)
            .args(["checkout", "--quiet", then])
            .paths(&names);
        self.git
            .run(&call, &Quiet)
            .and_then(cipi_git::Output::ok)
            .map_err(broke)?;
        Ok(())
    }
}

/// Joins the two lists `git diff-tree -z` gives of the same changes.
fn read_changes(numbers: &str, kinds: &str) -> Vec<Changed> {
    let mut kind = kinds.split('\0').filter(|p| !p.is_empty());
    let mut of = std::collections::HashMap::new();
    while let (Some(letter), Some(path)) = (kind.next(), kind.next()) {
        of.insert(path, letter);
    }
    numbers
        .split('\0')
        .filter_map(|line| {
            let mut parts = line.splitn(3, '\t');
            let (added, removed, path) = (parts.next()?, parts.next()?, parts.next()?);
            Some(Changed {
                what: match of.get(path) {
                    Some(&"A") => What::Added,
                    Some(&"D") => What::Removed,
                    _ => What::Changed,
                },
                path: path.to_owned(),
                binary: added == "-",
                added: added.parse().unwrap_or(0),
                removed: removed.parse().unwrap_or(0),
            })
        })
        .collect()
}

async fn with<T: Send + 'static>(
    app: &AppHandle,
    site: &str,
    f: impl FnOnce(&Keep) -> Result<T, GuiError> + Send + 'static,
) -> Result<T, GuiError> {
    let root = site_env::find(site).await?.root().to_path_buf();
    let store = app
        .state::<Areas>()
        .folder()
        .join("kept")
        .join(format!("{site}.git"));
    blocking(move || f(&Keep::open(store, &root)?)).await
}

/// Remembers the files of the site as they are. Returns the moment.
#[tauri::command]
pub async fn site_keep(app: AppHandle, site: String) -> Result<String, GuiError> {
    with(&app, &site, Keep::now).await
}

/// What changed since `moment`.
#[tauri::command]
pub async fn site_keep_changes(
    app: AppHandle,
    site: String,
    moment: String,
) -> Result<Vec<Changed>, GuiError> {
    with(&app, &site, move |keep| keep.changes(valid(&moment)?)).await
}

/// A file at `moment` and now.
#[tauri::command]
pub async fn site_keep_file(
    app: AppHandle,
    site: String,
    moment: String,
    path: String,
) -> Result<ThenAndNow, GuiError> {
    with(&app, &site, move |keep| {
        let after = site_env::inside(&keep.root, &path)
            .ok()
            .and_then(|at| std::fs::read_to_string(at).ok());
        Ok(ThenAndNow {
            before: keep.at(valid(&moment)?, &path),
            after,
        })
    })
    .await
}

/// Puts files back as they were at `moment`.
#[tauri::command]
pub async fn site_keep_restore(
    app: AppHandle,
    site: String,
    moment: String,
    paths: Vec<String>,
) -> Result<(), GuiError> {
    with(&app, &site, move |keep| {
        keep.restore(valid(&moment)?, &paths)
    })
    .await
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    #[test]
    fn takes_back_what_was_changed() {
        let home = std::env::temp_dir().join(format!("cipi-keep-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let root = home.join("shop");
        std::fs::create_dir_all(root.join("app")).unwrap();
        std::fs::create_dir_all(root.join("vendor")).unwrap();
        std::fs::write(root.join("app/a è.php"), "one\n").unwrap();
        std::fs::write(root.join("gone.php"), "x\n").unwrap();
        let root = root.canonicalize().unwrap();
        let keep = Keep::open(home.join("kept.git"), &root).unwrap();
        let then = keep.now().unwrap();
        assert!(keep.changes(&then).unwrap().is_empty());

        std::fs::write(root.join("app/a è.php"), "one\ntwo\n").unwrap();
        std::fs::write(root.join("new.php"), "n\n").unwrap();
        std::fs::write(root.join("vendor/v.php"), "v\n").unwrap();
        std::fs::remove_file(root.join("gone.php")).unwrap();
        let changes = keep.changes(&then).unwrap();
        let short: Vec<_> = changes
            .iter()
            .map(|c| (c.path.as_str(), &c.what, c.added))
            .collect();
        assert_eq!(
            short,
            [
                ("app/a è.php", &What::Changed, 1),
                ("gone.php", &What::Removed, 0),
                ("new.php", &What::Added, 1)
            ]
        );
        assert_eq!(keep.at(&then, "app/a è.php").unwrap(), "one\n");
        assert!(keep.at(&then, "new.php").is_none());

        keep.restore(
            &then,
            &["app/a è.php".into(), "gone.php".into(), "new.php".into()],
        )
        .unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("app/a è.php")).unwrap(),
            "one\n"
        );
        assert!(root.join("gone.php").exists() && !root.join("new.php").exists());
        assert!(keep.changes(&then).unwrap().is_empty());
        assert!(!root.join(".git").exists());
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn a_moment_is_only_a_hash() {
        assert!(valid("--output=/etc/passwd").is_err());
        assert!(valid(&"a".repeat(40)).is_ok());
    }
}
