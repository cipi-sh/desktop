//! Real repositories in a temporary folder, away from the user's settings.

#![allow(clippy::unwrap_used, clippy::panic)]

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use crate::{Action, GitError, Outcome, Quiet, Repo, SystemGit};

pub(crate) struct Sandbox {
    dir: tempfile::TempDir,
    pub(crate) git: SystemGit,
}

impl Sandbox {
    /// A repository `here` with one commit, on `main`.
    pub(crate) fn new() -> Self {
        let sandbox = Self::empty();
        sandbox.write("readme.md", "one\ntwo\nthree\n");
        sandbox.git(&["add", "-A"]);
        sandbox.git(&["commit", "-q", "-m", "First"]);
        sandbox
    }

    /// The same, cloned from a bare repository `origin.git` beside it.
    pub(crate) fn with_remote() -> Self {
        let sandbox = Self::new();
        let origin = sandbox.path("origin.git");
        sandbox.run_in(
            sandbox.dir.path(),
            &["clone", "-q", "--bare", "here", "origin.git"],
        );
        sandbox.git(&["remote", "add", "origin", origin.to_str().unwrap()]);
        sandbox.git(&["fetch", "-q"]);
        sandbox.git(&["branch", "-q", "--set-upstream-to=origin/main"]);
        sandbox.git(&["remote", "set-head", "origin", "main"]);
        sandbox
    }

    /// A repository without a commit.
    pub(crate) fn empty() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("gitconfig");
        std::fs::write(
            &config,
            "[user]\n\tname = Alex\n\temail = alex@example.com\n[init]\n\tdefaultBranch = main\n",
        )
        .unwrap();
        let path = std::env::var_os("PATH").unwrap_or_default();
        let git = SystemGit::new(OsStr::new(&path), None)
            .with_env("GIT_CONFIG_GLOBAL", &config)
            .with_env("GIT_CONFIG_NOSYSTEM", "1")
            .with_env("HOME", dir.path());
        let sandbox = Self { dir, git };
        std::fs::create_dir(sandbox.root()).unwrap();
        sandbox.git(&["init", "-q"]);
        sandbox
    }

    pub(crate) fn path(&self, name: &str) -> PathBuf {
        self.dir.path().canonicalize().unwrap().join(name)
    }

    pub(crate) fn root(&self) -> PathBuf {
        self.path("here")
    }

    pub(crate) fn repo(&self) -> Repo<'_> {
        Repo::open(&self.git, &self.root()).unwrap()
    }

    pub(crate) fn act(&self, action: Action) -> Result<Outcome, GitError> {
        self.repo().act(&action, &Quiet)
    }

    pub(crate) fn done(&self, action: Action) -> Outcome {
        self.act(action.clone())
            .unwrap_or_else(|e| panic!("{action:?}: {e}"))
    }

    /// Runs git as a terminal would and gives what it printed.
    pub(crate) fn git(&self, args: &[&str]) -> String {
        self.run_in(&self.root(), args)
    }

    pub(crate) fn run_in(&self, dir: &Path, args: &[&str]) -> String {
        let output = std::process::Command::new("git")
            .args(args)
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", self.dir.path().join("gitconfig"))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("HOME", self.dir.path())
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    }

    pub(crate) fn write(&self, name: &str, text: impl AsRef<[u8]>) {
        let file = self.root().join(name);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }

    pub(crate) fn read(&self, name: &str) -> String {
        std::fs::read_to_string(self.root().join(name)).unwrap()
    }

    /// Writes a file and commits it.
    pub(crate) fn commit(&self, name: &str, text: &str, message: &str) {
        self.write(name, text);
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "-m", message]);
    }

    /// Commits a file on the remote's `main`, as someone else.
    pub(crate) fn commit_elsewhere(&self, name: &str, text: &str, message: &str) {
        let other = self.path("other");
        if !other.exists() {
            self.run_in(self.dir.path(), &["clone", "-q", "origin.git", "other"]);
        }
        self.run_in(&other, &["pull", "-q", "--rebase"]);
        std::fs::write(other.join(name), text).unwrap();
        self.run_in(&other, &["add", "-A"]);
        self.run_in(&other, &["commit", "-q", "-m", message]);
        self.run_in(&other, &["push", "-q"]);
    }

    /// Two branches that changed the same line, `main` checked out.
    pub(crate) fn diverged(&self) {
        self.git(&["switch", "-q", "-c", "feature"]);
        self.commit("readme.md", "one\nTHEIRS\nthree\n", "Theirs");
        self.git(&["switch", "-q", "main"]);
        self.commit("readme.md", "one\nOURS\nthree\n", "Ours");
    }
}
