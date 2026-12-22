use std::ffi::OsString;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::config::Config;
use crate::diff::{self, FileDiff};
use crate::log;
use crate::remote::{check_clone_url, folder_name};
use crate::runner::{Call, Output, Quiet, Runner, Watch};
use crate::{
    branch, conflict, Block, Branch, Commit, CommitDetail, CommitFile, Compare, GitError, LogPage,
    LogQuery, Remote, Status,
};

/// A file bigger than this is not read into a screen.
const MAX_FILE: u64 = 2 * 1024 * 1024;

/// How many commits a comparison lists.
const MAX_COMPARED: usize = 200;

/// What every diff is made with, whatever the user's or the repository's
/// settings say, so that it can be read, and applied again.
const PLAIN_DIFF: &[&str] = &[
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--no-relative",
    "--submodule=short",
    "--ignore-submodules=dirty",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--inter-hunk-context=0",
    "-M",
];

/// A repository on this computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    /// Names it in addresses of the app: short, and the same every time.
    pub id: String,
    /// The name of its folder.
    pub name: String,
    /// Its top folder.
    pub root: PathBuf,
}

impl Found {
    /// The entry of the folder `root`, whether it is a repository or not.
    #[must_use]
    pub fn at(root: &Path) -> Self {
        let name = root.file_name().map_or_else(
            || root.display().to_string(),
            |n| n.to_string_lossy().into_owned(),
        );
        let slug: String = name
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() {
                    c.to_ascii_lowercase()
                } else {
                    '-'
                }
            })
            .collect();
        let hash = hex::encode(Sha256::digest(root.as_os_str().as_encoded_bytes()));
        let short = hash.get(..6).unwrap_or(&hash);
        Self {
            id: format!("{}-{short}", slug.trim_matches('-')),
            name,
            root: root.to_path_buf(),
        }
    }
}

/// The repository `folder` is in, found without running anything: the closest
/// folder with a `.git`. Neither `home` nor anything above it counts, so that a
/// home folder kept in Git does not swallow every project.
#[must_use]
pub fn discover(folder: &Path, home: Option<&Path>) -> Option<Found> {
    let folder = folder.canonicalize().ok()?;
    let home = home.and_then(|h| h.canonicalize().ok());
    folder
        .ancestors()
        .take_while(|dir| home.as_deref() != Some(*dir) && dir.parent().is_some())
        .find(|dir| dir.join(".git").exists())
        .map(Found::at)
}

/// Clones `url` into a new folder `name` of `parent`, and says where it is.
pub fn clone(
    git: &dyn Runner,
    url: &str,
    parent: &Path,
    name: &str,
    watch: &dyn Watch,
) -> Result<PathBuf, GitError> {
    let url = check_clone_url(url)?;
    let name = if name.trim().is_empty() {
        folder_name(url)
    } else {
        name.trim().to_owned()
    };
    if name.is_empty() || name.starts_with(['.', '-']) || name.contains(['/', '\\', '\0']) {
        return Err(GitError::Impossible("Choose a name for the folder."));
    }
    let target = parent.join(&name);
    let empty = std::fs::read_dir(&target).is_ok_and(|mut dir| dir.next().is_none());
    if target.exists() && !empty {
        return Err(GitError::Exists(target.display().to_string()));
    }
    let call = Call::clone_into(parent)
        .args(["clone", "--progress", "--", url])
        .args([&target]);
    git.run(&call, watch)?.ok()?;
    Ok(target)
}

/// Starts a repository in `folder`.
pub fn init(git: &dyn Runner, folder: &Path) -> Result<(), GitError> {
    let asked = git.run(
        &Call::look(folder).args(["config", "--get", "init.defaultBranch"]),
        &Quiet,
    )?;
    let mut call = Call::act(folder);
    if asked.code != 0 {
        call = call.args(["-c", "init.defaultBranch=main"]);
    }
    git.run(&call.args(["init", "-q"]), &Quiet)?.ok()?;
    Ok(())
}

/// Remembers for the user that a folder of someone else is safe to work in.
pub fn trust(git: &dyn Runner, root: &Path) -> Result<(), GitError> {
    let call = Call::act(root)
        .args(["config", "--global", "--add", "safe.directory"])
        .args([root]);
    git.run(&call, &Quiet)?.ok()?;
    Ok(())
}

/// What git is in the middle of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OperationKind {
    /// Bringing another branch in.
    Merge,
    /// Putting commits on top of others, as a pull does.
    Rebase,
    /// Copying a commit.
    CherryPick,
    /// Undoing a commit.
    Revert,
    /// Applying patches from mails.
    Patches,
}

/// Something git started and could not finish on its own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Operation {
    /// What it is.
    pub kind: OperationKind,
    /// The branch it is done to.
    pub branch: Option<String>,
    /// What it brings: a branch, or a commit.
    pub other: Option<String>,
    /// Which commit of how many it is at.
    pub step: Option<(u32, u32)>,
    /// The message git prepared.
    pub message: Option<String>,
}

/// Work put aside.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Stash {
    /// Its place in the list, 0 for the newest.
    pub index: u32,
    /// Its commit, which stays the same when others come and go.
    pub hash: String,
    /// When, in Unix seconds.
    pub date: i64,
    /// The branch it was made on.
    pub branch: Option<String>,
    /// What the user called it.
    pub message: String,
}

/// Who commits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Identity {
    /// Their name.
    pub name: String,
    /// Their address.
    pub email: String,
}

/// What the list of repositories says about one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Summary {
    /// The branch checked out.
    pub branch: Option<String>,
    /// The commit it is at.
    pub head: Option<String>,
    /// The branch it follows.
    pub upstream: Option<String>,
    /// Commits to push.
    pub ahead: u32,
    /// Commits to pull.
    pub behind: u32,
    /// How many files changed.
    pub changes: usize,
    /// There are more of them.
    pub more: bool,
    /// How many of them are in conflict.
    pub conflicts: usize,
    /// What git is in the middle of.
    pub operation: Option<OperationKind>,
    /// Commits that are on no remote, on a branch that follows none.
    pub unpublished: u32,
    /// The last commit.
    pub last: Option<Commit>,
    /// Its remotes, `origin` first.
    pub remotes: Vec<Remote>,
}

/// Everything the screens of one repository show at the top.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    /// The branch and the changed files.
    pub status: Status,
    /// What git is in the middle of.
    pub operation: Option<Operation>,
    /// Its remotes, `origin` first.
    pub remotes: Vec<Remote>,
    /// The last commit.
    pub last: Option<Commit>,
    /// The last commit is on a remote, so it is not changed any more.
    pub pushed: bool,
    /// The branch the remote shows first.
    pub default_branch: Option<String>,
    /// Who commits here, when git knows.
    pub identity: Option<Identity>,
}

/// Which changes to show.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "of", rename_all = "snake_case")]
pub enum DiffTarget {
    /// What is not staged.
    Unstaged,
    /// What the next commit holds.
    Staged,
    /// What a commit changed.
    Commit {
        /// Its hash.
        hash: String,
    },
    /// What a stash holds.
    Stash {
        /// Its hash.
        hash: String,
    },
    /// What separates two commits.
    Range {
        /// The older one.
        from: String,
        /// The newer one.
        to: String,
    },
}

/// How to show them.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct DiffOptions {
    /// Only these files: where one is, and where it was if it was renamed.
    pub paths: Vec<String>,
    /// How many lines around a change; 3 when not said.
    pub context: Option<u32>,
    /// Changes of white space alone do not count.
    pub ignore_space: bool,
}

/// One repository, for looking at and working on.
pub struct Repo<'a> {
    pub(crate) git: &'a dyn Runner,
    pub(crate) root: PathBuf,
    pub(crate) git_dir: PathBuf,
    pub(crate) config: Config,
    off: Vec<(String, String)>,
}

impl std::fmt::Debug for Repo<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Repo")
            .field("root", &self.root)
            .finish_non_exhaustive()
    }
}

/// Refuses anything git could take for an option or a range.
pub(crate) fn check_revision(revision: &str) -> Result<&str, GitError> {
    let bad = revision.is_empty()
        || revision.starts_with('-')
        || revision.contains("..")
        || revision
            .chars()
            .any(|c| c.is_control() || c == ' ' || c == ':');
    if bad {
        Err(GitError::BadBranchName(revision.to_owned()))
    } else {
        Ok(revision)
    }
}

impl<'a> Repo<'a> {
    /// Opens the repository whose top folder is `root`.
    pub fn open(git: &'a dyn Runner, root: &Path) -> Result<Self, GitError> {
        let asked = git
            .run(
                &Call::look(root).args(["rev-parse", "--is-bare-repository", "--absolute-git-dir"]),
                &Quiet,
            )?
            .ok()?;
        let text = asked.text();
        let mut lines = text.lines();
        if lines.next() == Some("true") {
            return Err(GitError::Bare);
        }
        let git_dir = PathBuf::from(lines.next().unwrap_or_default());
        let listed = git
            .run(
                &Call::look(root).args(["config", "--show-scope", "-z", "--list"]),
                &Quiet,
            )?
            .ok()?;
        let config = Config::parse(&listed.text());
        Ok(Self {
            git,
            root: root.to_path_buf(),
            git_dir,
            off: config.without_own_filters(),
            config,
        })
    }

    /// Runs a command that only reads, whatever its exit code.
    pub(crate) fn ask<S: AsRef<std::ffi::OsStr>>(
        &self,
        args: impl IntoIterator<Item = S>,
    ) -> Result<Output, GitError> {
        let call = Call::look(&self.root).settings(&self.off).args(args);
        self.git.run(&call, &Quiet)
    }

    /// Runs a command that only reads and must go well.
    pub(crate) fn look<S: AsRef<std::ffi::OsStr>>(
        &self,
        args: impl IntoIterator<Item = S>,
    ) -> Result<Output, GitError> {
        self.ask(args)?.ok()
    }

    /// The branch and the changed files, every untracked one on its own.
    pub fn status(&self) -> Result<Status, GitError> {
        self.status_with("--untracked-files=all")
    }

    fn status_with(&self, untracked: &str) -> Result<Status, GitError> {
        let output = self.look([
            "status",
            "--porcelain=v2",
            "--branch",
            "--show-stash",
            "--ignore-submodules=dirty",
            "--find-renames",
            untracked,
            "-z",
        ])?;
        Ok(Status::parse(&output.text()))
    }

    /// What the list of repositories says about this one.
    pub fn summary(&self) -> Result<Summary, GitError> {
        let status = self.status_with("--untracked-files=normal")?;
        let remotes = self.config.remotes();
        let unpublished =
            if status.upstream.is_none() && status.head.is_some() && !remotes.is_empty() {
                self.count(&["HEAD", "--not", "--remotes"])?
            } else {
                0
            };
        Ok(Summary {
            last: self.last(&status)?,
            operation: self.operation(&status).map(|o| o.kind),
            conflicts: status.files.iter().filter(|f| f.conflict.is_some()).count(),
            changes: status.files.len(),
            more: status.more,
            branch: status.branch,
            head: status.head,
            upstream: status.upstream,
            ahead: status.ahead,
            behind: status.behind,
            unpublished,
            remotes,
        })
    }

    /// Everything about where the repository is now.
    pub fn snapshot(&self) -> Result<Snapshot, GitError> {
        let status = self.status()?;
        let pushed = status.head.is_some() && self.is_pushed("HEAD")?;
        let text = |key: &str| self.config.get(key).filter(|v| !v.trim().is_empty());
        Ok(Snapshot {
            operation: self.operation(&status),
            last: self.last(&status)?,
            pushed,
            default_branch: self.default_branch(),
            identity: text("user.name")
                .zip(text("user.email"))
                .map(|(name, email)| Identity {
                    name: name.to_owned(),
                    email: email.to_owned(),
                }),
            remotes: self.config.remotes(),
            status,
        })
    }

    fn last(&self, status: &Status) -> Result<Option<Commit>, GitError> {
        match &status.head {
            Some(head) => Ok(Some(self.one(head)?)),
            None => Ok(None),
        }
    }

    fn one(&self, revision: &str) -> Result<Commit, GitError> {
        let output = self.look([
            "log",
            "-z",
            "-1",
            "--decorate=full",
            log::FORMAT,
            revision,
            "--",
        ])?;
        log::parse(&output.text())
            .into_iter()
            .next()
            .ok_or(GitError::Impossible(
                "This commit is not in the repository.",
            ))
    }

    fn count(&self, revisions: &[&str]) -> Result<u32, GitError> {
        let args = ["rev-list", "--count"].iter().chain(revisions);
        let output = self.look(args.copied().chain(["--"]))?;
        Ok(output.text().trim().parse().unwrap_or(0))
    }

    /// Whether a commit is on a remote.
    pub(crate) fn is_pushed(&self, revision: &str) -> Result<bool, GitError> {
        let output = self.look([
            "for-each-ref",
            "--count=1",
            "--format=%(refname)",
            &format!("--contains={revision}"),
            "refs/remotes",
        ])?;
        Ok(!output.stdout.is_empty())
    }

    /// The branch the remote shows first, as far as the clone knows.
    pub(crate) fn default_branch(&self) -> Option<String> {
        let output = self
            .ask([
                "symbolic-ref",
                "--quiet",
                "--short",
                "refs/remotes/origin/HEAD",
            ])
            .ok()?;
        let name = output.text();
        name.trim().strip_prefix("origin/").map(str::to_owned)
    }

    fn git_file(&self, name: &str) -> Option<String> {
        let text = std::fs::read_to_string(self.git_dir.join(name)).ok()?;
        Some(text.trim().to_owned()).filter(|t| !t.is_empty())
    }

    /// A name for a commit: a branch that is there, or its short hash.
    fn call_it(&self, hash: &str) -> String {
        let named = self.ask([
            "name-rev",
            "--name-only",
            "--no-undefined",
            "--refs=refs/heads/*",
            "--refs=refs/remotes/*",
            "--exclude=refs/remotes/*/HEAD",
            hash,
        ]);
        let name = named
            .ok()
            .filter(|o| o.code == 0)
            .map(|o| o.text().trim().to_owned());
        name.map(|n| n.strip_prefix("remotes/").map(str::to_owned).unwrap_or(n))
            .filter(|n| !n.is_empty() && !n.contains(['~', '^']))
            .unwrap_or_else(|| hash.get(..7).unwrap_or(hash).to_owned())
    }

    fn operation(&self, status: &Status) -> Option<Operation> {
        let message = || {
            let text = self.git_file("MERGE_MSG")?;
            let kept: Vec<&str> = text.lines().filter(|l| !l.starts_with('#')).collect();
            Some(kept.join("\n").trim().to_owned())
        };
        let short = |name: String| name.trim_start_matches("refs/heads/").to_owned();
        let number = |dir: &str, name: &str| self.git_file(&format!("{dir}/{name}"))?.parse().ok();
        for (dir, at, of) in [
            ("rebase-merge", "msgnum", "end"),
            ("rebase-apply", "next", "last"),
        ] {
            if !self.git_dir.join(dir).is_dir() {
                continue;
            }
            let patches = self.git_dir.join(dir).join("applying").exists();
            return Some(Operation {
                kind: if patches {
                    OperationKind::Patches
                } else {
                    OperationKind::Rebase
                },
                branch: self.git_file(&format!("{dir}/head-name")).map(short),
                other: self
                    .git_file(&format!("{dir}/onto"))
                    .map(|h| self.call_it(&h)),
                step: number(dir, at).zip(number(dir, of)),
                message: message(),
            });
        }
        let kinds = [
            ("MERGE_HEAD", OperationKind::Merge),
            ("CHERRY_PICK_HEAD", OperationKind::CherryPick),
            ("REVERT_HEAD", OperationKind::Revert),
        ];
        kinds.into_iter().find_map(|(file, kind)| {
            let head = self.git_file(file)?;
            let first = head.lines().next()?.to_owned();
            Some(Operation {
                kind,
                branch: status.branch.clone(),
                other: Some(match kind {
                    OperationKind::Merge => self.call_it(&first),
                    _ => first.get(..7).unwrap_or(&first).to_owned(),
                }),
                step: None,
                message: message(),
            })
        })
    }

    /// What git is in the middle of, asked on its own.
    pub(crate) fn current_operation(&self) -> Option<Operation> {
        self.operation(&Status::default())
    }

    /// The branches, the ones used last first.
    pub fn branches(&self) -> Result<Vec<Branch>, GitError> {
        let refs = ["refs/heads", "refs/remotes"];
        let output = self.look(
            ["for-each-ref", "--sort=-committerdate", branch::FORMAT]
                .into_iter()
                .chain(refs),
        )?;
        let merged = self.ask(
            ["for-each-ref", "--merged=HEAD", "--format=%(refname)"]
                .into_iter()
                .chain(refs),
        )?;
        Ok(branch::parse(&output.text(), &merged.text()))
    }

    /// The remotes, `origin` first.
    #[must_use]
    pub fn remotes(&self) -> Vec<Remote> {
        self.config.remotes()
    }

    /// A page of the history.
    pub fn log(&self, query: &LogQuery) -> Result<LogPage, GitError> {
        let from = match query.from.as_deref().filter(|f| !f.is_empty()) {
            Some(from) => check_revision(from)?,
            None => "HEAD",
        };
        if self.resolve(from)?.is_none() {
            return Ok(LogPage::default());
        }
        let limit = query.limit.clamp(1, 500) as usize;
        let search = query
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let is_hash = |s: &str| s.len() >= 6 && s.chars().all(|c| c.is_ascii_hexdigit());
        if let Some(hash) = search.filter(|s| is_hash(s)) {
            if self.resolve(hash)?.is_some() {
                return Ok(LogPage {
                    commits: vec![self.one(hash)?],
                    ..LogPage::default()
                });
            }
        }
        let mut args: Vec<OsString> = ["log", "-z", "--decorate=full", log::FORMAT]
            .map(OsString::from)
            .to_vec();
        args.push(format!("--max-count={}", limit + 1).into());
        args.push(format!("--skip={}", query.skip).into());
        if search.is_some() || query.author.is_some() {
            args.push("--fixed-strings".into());
            args.push("--regexp-ignore-case".into());
        }
        if let Some(words) = search {
            args.push(format!("--grep={words}").into());
        }
        if let Some(author) = query.author.as_deref().filter(|a| !a.trim().is_empty()) {
            args.push(format!("--author={}", author.trim()).into());
        }
        args.push(from.into());
        args.push("--".into());
        if let Some(path) = query.path.as_deref().filter(|p| !p.is_empty()) {
            args.push(path.into());
        }
        let mut commits = log::parse(&self.look(args)?.text());
        let more = commits.len() > limit;
        commits.truncate(limit);
        let unpushed = if self.config.remotes().is_empty() {
            Vec::new()
        } else {
            let output = self.look([
                "rev-list",
                "--max-count=1000",
                from,
                "--not",
                "--remotes",
                "--",
            ])?;
            output.text().lines().map(str::to_owned).collect()
        };
        Ok(LogPage {
            commits,
            more,
            unpushed,
        })
    }

    /// The hash of a commit, or none when it is not here.
    pub(crate) fn resolve(&self, revision: &str) -> Result<Option<String>, GitError> {
        let name = format!("{}^{{commit}}", check_revision(revision)?);
        let output = self.ask([
            "rev-parse",
            "--verify",
            "--quiet",
            "--end-of-options",
            &name,
        ])?;
        Ok((output.code == 0).then(|| output.text().trim().to_owned()))
    }

    fn known(&self, revision: &str) -> Result<String, GitError> {
        self.resolve(revision)?.ok_or(GitError::Impossible(
            "This commit is not in the repository.",
        ))
    }

    /// The commit before `hash`, or the empty tree for the first one.
    fn before(&self, hash: &str) -> Result<String, GitError> {
        if let Some(parent) = self.resolve(&format!("{hash}^1"))? {
            return Ok(parent);
        }
        let call = Call::look(&self.root)
            .args(["hash-object", "-t", "tree", "--stdin"])
            .stdin(Vec::new());
        Ok(self.git.run(&call, &Quiet)?.ok()?.text().trim().to_owned())
    }

    fn files_between(&self, from: &str, to: &str) -> Result<Vec<CommitFile>, GitError> {
        let output = self.look(
            ["diff", "--raw", "--numstat", "-z"]
                .iter()
                .chain(PLAIN_DIFF)
                .chain(&[from, to, "--"]),
        )?;
        Ok(log::parse_files(&output.text()))
    }

    /// A commit and the files it changed.
    pub fn commit(&self, hash: &str) -> Result<CommitDetail, GitError> {
        let hash = self.known(hash)?;
        Ok(CommitDetail {
            files: self.files_between(&self.before(&hash)?, &hash)?,
            pushed: self.is_pushed(&hash)?,
            commit: self.one(&hash)?,
        })
    }

    /// The files a stash holds, the untracked ones too.
    pub fn stash_files(&self, hash: &str) -> Result<Vec<CommitFile>, GitError> {
        let hash = self.known(hash)?;
        let mut files = self.files_between(&self.before(&hash)?, &hash)?;
        if let Some(untracked) = self.resolve(&format!("{hash}^3"))? {
            files.extend(self.files_between(&self.before(&untracked)?, &untracked)?);
        }
        Ok(files)
    }

    /// What separates two commits, with what a deploy cares about told apart.
    /// None when one of them is not here: a commit deployed from another
    /// computer may have to be fetched first.
    pub fn compare(&self, from: &str, to: &str) -> Result<Option<Compare>, GitError> {
        let (Some(from), Some(to)) = (self.resolve(from)?, self.resolve(to)?) else {
            return Ok(None);
        };
        let output = self.look([
            "log",
            "-z",
            "--decorate=full",
            log::FORMAT,
            &format!("--max-count={}", MAX_COMPARED + 1),
            &format!("{from}..{to}"),
            "--",
        ])?;
        let mut commits = log::parse(&output.text());
        let more = commits.len() > MAX_COMPARED;
        commits.truncate(MAX_COMPARED);
        let lost = self.count(&[&format!("{to}..{from}")])?;
        Ok(Some(Compare::new(
            commits,
            more,
            lost,
            self.files_between(&from, &to)?,
        )))
    }

    /// The patch of `target` as git writes it.
    pub(crate) fn patch(
        &self,
        target: &DiffTarget,
        options: &DiffOptions,
    ) -> Result<Vec<u8>, GitError> {
        let mut args: Vec<OsString> = ["diff", "--patch"]
            .iter()
            .chain(PLAIN_DIFF)
            .map(OsString::from)
            .collect();
        args.push(format!("-U{}", options.context.unwrap_or(3).min(100_000)).into());
        if options.ignore_space {
            args.push("--ignore-all-space".into());
        }
        match target {
            DiffTarget::Unstaged => {}
            DiffTarget::Staged => args.push("--cached".into()),
            DiffTarget::Commit { hash } | DiffTarget::Stash { hash } => {
                let hash = self.known(hash)?;
                args.push(self.before(&hash)?.into());
                args.push(hash.into());
            }
            DiffTarget::Range { from, to } => {
                args.push(self.known(from)?.into());
                args.push(self.known(to)?.into());
            }
        }
        args.push("--".into());
        args.extend(options.paths.iter().map(OsString::from));
        Ok(self.look(args)?.stdout)
    }

    /// The changes of `target`, file by file.
    pub fn diff(
        &self,
        target: &DiffTarget,
        options: &DiffOptions,
    ) -> Result<Vec<FileDiff>, GitError> {
        let mut files = diff::parse(&self.patch(target, options)?);
        if let DiffTarget::Stash { hash } = target {
            if let Some(untracked) = self.resolve(&format!("{}^3", check_revision(hash)?))? {
                let more = DiffTarget::Commit { hash: untracked };
                files.extend(diff::parse(&self.patch(&more, options)?));
            }
        }
        if *target == DiffTarget::Unstaged && !options.paths.is_empty() {
            files.extend(self.new_files(&options.paths)?);
        }
        Ok(files)
    }

    /// The ones of `paths` git does not know yet.
    fn new_files(&self, paths: &[String]) -> Result<Vec<FileDiff>, GitError> {
        let output = self.look(
            ["ls-files", "--others", "--exclude-standard", "-z", "--"]
                .into_iter()
                .chain(paths.iter().map(String::as_str)),
        )?;
        let text = output.text();
        let names = text
            .split('\0')
            .filter(|name| !name.is_empty() && !name.ends_with('/'));
        names
            .map(|name| {
                let (contents, cut) = read_some(&self.root.join(name))?;
                Ok(diff::of_new_file(name, &contents, cut))
            })
            .collect()
    }

    /// The work put aside, newest first.
    pub fn stashes(&self) -> Result<Vec<Stash>, GitError> {
        let output = self.look(["stash", "list", "-z", "--format=%H%x00%ct%x00%gs"])?;
        let text = output.text();
        let fields: Vec<&str> = text.split('\0').collect();
        Ok(fields
            .chunks_exact(3)
            .zip(0..)
            .filter_map(|(fields, index)| {
                let [hash, date, said] = fields else {
                    return None;
                };
                Some(stash(index, hash, date, said))
            })
            .collect())
    }

    /// Its top folder.
    #[must_use]
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// A path of the work tree, never outside of it.
    pub fn inside(&self, path: &str) -> Result<PathBuf, GitError> {
        let plain = Path::new(path)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)));
        if path.is_empty() || !plain {
            return Err(GitError::Impossible("This file is not in the repository."));
        }
        Ok(self.root.join(path))
    }

    /// The parts of a file in conflict, and a name for its contents.
    pub fn conflict(&self, path: &str) -> Result<(Vec<Block>, String), GitError> {
        let (contents, cut) = read_some(&self.inside(path)?)?;
        if cut || contents.contains(&0) {
            return Err(GitError::Impossible(
                "This file cannot be resolved here. Take one side, or open it in your editor.",
            ));
        }
        Ok((conflict::parse(&contents), conflict::digest(&contents)))
    }
}

/// `WIP on main: 1a2b3c4 Add carts` or `On main: my message`
fn stash(index: u32, hash: &str, date: &str, said: &str) -> Stash {
    let (automatic, rest) = match said.strip_prefix("WIP on ") {
        Some(rest) => (true, rest),
        None => (false, said.strip_prefix("On ").unwrap_or("")),
    };
    let (branch, message) = rest.split_once(": ").unwrap_or(("", said));
    Stash {
        index,
        hash: hash.to_owned(),
        date: date.parse().unwrap_or(0),
        branch: Some(branch)
            .filter(|b| !b.is_empty() && *b != "(no branch)")
            .map(str::to_owned),
        message: if automatic {
            let subject = message.split_once(' ').map_or(message, |(_, s)| s);
            format!("Changes after “{subject}”")
        } else {
            message.to_owned()
        },
    }
}

/// The start of a file, and whether there is more. A link is not followed: git
/// keeps where it points to.
fn read_some(path: &Path) -> Result<(Vec<u8>, bool), GitError> {
    use std::io::Read;
    let kind = std::fs::symlink_metadata(path)?;
    if kind.is_symlink() {
        let to = std::fs::read_link(path)?;
        return Ok((to.as_os_str().as_encoded_bytes().to_vec(), false));
    }
    if !kind.is_file() {
        return Ok((vec![0], false));
    }
    let mut contents = Vec::new();
    std::fs::File::open(path)?
        .take(MAX_FILE)
        .read_to_end(&mut contents)?;
    Ok((contents, kind.len() > MAX_FILE))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests;
