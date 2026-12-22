use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The repositories the user added by hand, in one file.
#[derive(Debug, Clone)]
pub struct Registry {
    path: PathBuf,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    repos: Vec<PathBuf>,
    /// The ones of version 2.0 were taken over already.
    imported: bool,
}

impl Registry {
    /// The list kept in the file at `path`, created on the first change.
    #[must_use]
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    /// Reads the list. The first time, the one of version 2.0 in the file `old`
    /// is taken over.
    pub fn load(&self, old: Option<&Path>) -> std::io::Result<Vec<PathBuf>> {
        let mut saved = self.read()?;
        if !saved.imported {
            for repo in old.and_then(read_old).unwrap_or_default() {
                if !saved.repos.contains(&repo) {
                    saved.repos.push(repo);
                }
            }
            saved.imported = true;
            self.write(&saved)?;
        }
        Ok(saved.repos)
    }

    /// Adds a folder; one that is there already stays where it is.
    pub fn add(&self, repo: &Path) -> std::io::Result<()> {
        let mut saved = self.read()?;
        if !saved.repos.iter().any(|r| r == repo) {
            saved.repos.push(repo.to_path_buf());
            self.write(&saved)?;
        }
        Ok(())
    }

    /// Takes a folder off the list. Nothing in it is touched.
    pub fn remove(&self, repo: &Path) -> std::io::Result<()> {
        let mut saved = self.read()?;
        saved.repos.retain(|r| r != repo);
        self.write(&saved)
    }

    fn read(&self) -> std::io::Result<Saved> {
        match std::fs::read(&self.path) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Saved::default()),
            Err(e) => Err(e),
        }
    }

    fn write(&self, saved: &Saved) -> std::io::Result<()> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let partial = self.path.with_extension("partial");
        std::fs::write(&partial, serde_json::to_vec_pretty(saved)?)?;
        std::fs::rename(&partial, &self.path)
    }
}

/// The repositories in the state file of version 2.0.
fn read_old(file: &Path) -> Option<Vec<PathBuf>> {
    let state: Value = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    let repos = state.get("git")?.get("repos")?.as_array()?;
    Some(
        repos
            .iter()
            .filter_map(Value::as_str)
            .map(PathBuf::from)
            .collect(),
    )
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn folders_are_kept_once_and_old_ones_taken_over_once() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("cipi-desktop.json");
        std::fs::write(&old, r#"{"git":{"repos":["/a","/b"]}}"#).unwrap();
        let registry = Registry::new(dir.path().join("areas/git.json"));
        registry.add(Path::new("/b")).unwrap();
        registry.add(Path::new("/c")).unwrap();
        registry.add(Path::new("/c")).unwrap();
        let all = ["/b", "/c", "/a"].map(PathBuf::from);
        assert_eq!(registry.load(Some(&old)).unwrap(), all);
        registry.remove(Path::new("/a")).unwrap();
        assert_eq!(registry.load(Some(&old)).unwrap(), all[..2]);
    }

    #[test]
    fn an_old_file_that_says_nothing_is_no_problem() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("old.json");
        for text in ["", "{}", r#"{"git":[]}"#] {
            std::fs::write(&old, text).unwrap();
            let registry = Registry::new(dir.path().join("git.json"));
            assert!(registry.load(Some(&old)).unwrap().is_empty());
        }
        assert!(Registry::new(dir.path().join("none.json"))
            .load(None)
            .unwrap()
            .is_empty());
    }
}
