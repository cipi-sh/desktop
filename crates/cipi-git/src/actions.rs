//! What a user does to a repository.

use serde::{Deserialize, Serialize};

use crate::branch::check_name;
use crate::diff::split;
use crate::patch::{is_everything, part_of};
use crate::remote::{check_clone_url, redact};
use crate::repo::check_revision;
use crate::runner::{Call, Output, Quiet, Watch};
use crate::{
    conflict, guard, is_env_file, Choice, Conflict, DiffOptions, DiffTarget, GitError,
    OperationKind, Part, Pick, Repo, Status,
};

/// How many paths one command is given as arguments, for the ones that do not
/// read them from standard input.
const PATHS_AT_ONCE: usize = 200;

/// Branches that are never deleted from here, whatever the remote calls its
/// own: apps are deployed from them.
const PROTECTED: &[&str] = &["main", "master", "production", "prod"];

/// Which side a file in conflict takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    /// The one of the branch checked out.
    Ours,
    /// The one that comes in.
    Theirs,
    /// What the file says now.
    AsItIs,
    /// None yet: the conflict is put back.
    Again,
}

/// One thing to do.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "do", rename_all = "snake_case")]
pub enum Action {
    /// Puts files in the next commit.
    Stage {
        /// Which ones.
        paths: Vec<String>,
    },
    /// Puts every changed file in, except environment files.
    StageAll,
    /// Takes files out of the next commit.
    Unstage {
        /// Which ones.
        paths: Vec<String>,
    },
    /// Takes every file out.
    UnstageAll,
    /// Undoes what is not staged; a new file is deleted.
    Discard {
        /// Which files.
        paths: Vec<String>,
    },
    /// Stages, unstages or undoes a part of a file.
    Pick {
        /// Where the file is, and where it was if it was renamed.
        paths: Vec<String>,
        /// What to do with the part.
        pick: Pick,
        /// The diff it was chosen in.
        digest: String,
        /// How many lines around a change that diff had.
        #[serde(default)]
        context: Option<u32>,
        /// The part.
        parts: Vec<Part>,
    },
    /// Adds a file or folder to `.gitignore`.
    Ignore {
        /// Which one.
        path: String,
    },
    /// Commits what is staged.
    Commit {
        /// The message.
        message: String,
        /// Changes the last commit instead of adding one.
        #[serde(default)]
        amend: bool,
        /// Even if it seems to hold a secret.
        #[serde(default)]
        anyway: bool,
    },
    /// Undoes the last commit and keeps its changes staged.
    Undo,
    /// Asks every remote what is new.
    Fetch,
    /// Brings the new commits of the remote in, under the ones made here.
    Pull,
    /// Sends the commits to the remote. Never by force.
    Push,
    /// Checks a branch out; one of a remote gets a branch here.
    Switch {
        /// Which one.
        branch: String,
        /// Stashes the changes first.
        #[serde(default)]
        stash: bool,
    },
    /// Makes a branch.
    CreateBranch {
        /// Its name.
        name: String,
        /// The branch or commit it starts at; the current one when not said.
        #[serde(default)]
        from: Option<String>,
        /// Checks it out.
        #[serde(default)]
        switch: bool,
    },
    /// Gives a branch another name.
    RenameBranch {
        /// The one it has.
        from: String,
        /// The one it gets.
        to: String,
    },
    /// Deletes a branch.
    DeleteBranch {
        /// Which one.
        name: String,
        /// Even with commits that are in no other branch.
        #[serde(default)]
        force: bool,
        /// On the remote too.
        #[serde(default)]
        remote: bool,
    },
    /// Deletes a branch of a remote, e.g. `origin/old`.
    DeleteRemoteBranch {
        /// Which one.
        name: String,
    },
    /// Brings another branch into the current one.
    Merge {
        /// Which one.
        branch: String,
    },
    /// Merges a branch into another one and pushes that, then comes back.
    Promote {
        /// The branch with the work.
        from: String,
        /// The branch it goes to.
        to: String,
    },
    /// Copies a commit onto the current branch.
    CherryPick {
        /// Which one.
        commit: String,
    },
    /// Makes a commit that undoes another one.
    Revert {
        /// Which one.
        commit: String,
    },
    /// Settles a file in conflict with one side.
    Resolve {
        /// The file.
        path: String,
        /// The side.
        side: Side,
    },
    /// Settles the conflicts of a file one by one.
    ResolveBlocks {
        /// The file.
        path: String,
        /// The contents the choices were made on.
        digest: String,
        /// A choice for each conflict, in order.
        choices: Vec<Choice>,
    },
    /// Goes on after the conflicts are settled.
    Continue {
        /// The message of a merge; the prepared one when not said.
        #[serde(default)]
        message: Option<String>,
    },
    /// Leaves the commit in conflict out and goes on.
    Skip,
    /// Goes back to how it was before.
    Abort,
    /// Puts the changes aside, new files too.
    Stash {
        /// What to call them.
        #[serde(default)]
        message: String,
        /// Only these files; all when empty.
        #[serde(default)]
        paths: Vec<String>,
    },
    /// Brings a stash back.
    StashApply {
        /// Its hash.
        hash: String,
        /// Drops it when it came back whole.
        #[serde(default)]
        drop: bool,
    },
    /// Deletes a stash.
    StashDrop {
        /// Its hash.
        hash: String,
    },
    /// Adds a remote.
    AddRemote {
        /// Its name.
        name: String,
        /// Its address.
        url: String,
    },
    /// Changes the address of a remote.
    SetRemote {
        /// Its name.
        name: String,
        /// Its new address.
        url: String,
    },
    /// Forgets a remote.
    RemoveRemote {
        /// Its name.
        name: String,
    },
    /// Says who commits.
    Identity {
        /// Their name.
        name: String,
        /// Their address.
        email: String,
        /// In every repository, not only in this one.
        #[serde(default)]
        everywhere: bool,
    },
}

/// How an action went.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Outcome {
    /// What happened, for the user.
    pub message: String,
    /// It left conflicts to resolve.
    pub conflicts: bool,
    /// A page the remote suggests, usually to open a pull request.
    pub link: Option<String>,
}

impl Outcome {
    fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            ..Self::default()
        }
    }

    fn conflicts(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            conflicts: true,
            link: None,
        }
    }
}

type Done = Result<Outcome, GitError>;

const NO_REMOTE: GitError =
    GitError::Impossible("This repository has no remote yet. Add one first.");
const NO_BRANCH: GitError =
    GitError::Impossible("No branch is checked out, only a commit. Create a branch first.");
const NO_COMMIT: GitError = GitError::Impossible("There is no commit yet.");

fn many(count: u32, what: &str) -> String {
    if count == 1 {
        format!("1 {what}")
    } else {
        format!("{count} {what}s")
    }
}

/// The page a remote suggests after a push.
fn suggested(stderr: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(stderr);
    text.lines()
        .filter_map(|l| l.strip_prefix("remote:"))
        .flat_map(str::split_whitespace)
        .find(|w| w.starts_with("https://"))
        .map(redact)
}

/// A line of `.gitignore` for exactly one path.
fn ignore_line(path: &str) -> String {
    let mut line = String::from("/");
    for c in path.chars() {
        if matches!(c, '*' | '?' | '[' | '\\') {
            line.push('\\');
        }
        line.push(c);
    }
    if line.ends_with(' ') {
        line.pop();
        line.push_str("\\ ");
    }
    line
}

impl Repo<'_> {
    /// Does `action` and says how it went.
    pub fn act(&self, action: &Action, watch: &dyn Watch) -> Done {
        match action {
            Action::Stage { paths } => self.stage(paths),
            Action::StageAll => self.stage_all(),
            Action::Unstage { paths } => self.unstage(paths),
            Action::UnstageAll => {
                self.act_on(&["reset", "-q"])?;
                Ok(Outcome::new("Nothing is staged any more."))
            }
            Action::Discard { paths } => self.discard(paths),
            Action::Pick {
                paths,
                pick,
                digest,
                context,
                parts,
            } => self.pick(paths, *pick, digest, *context, parts),
            Action::Ignore { path } => self.ignore(path),
            Action::Commit {
                message,
                amend,
                anyway,
            } => self.commit_staged(message, *amend, *anyway, watch),
            Action::Undo => self.undo(),
            Action::Fetch => self.fetch(watch),
            Action::Pull => self.pull(watch),
            Action::Push => self.push(watch),
            Action::Switch { branch, stash } => self.switch(branch, *stash),
            Action::CreateBranch { name, from, switch } => {
                self.create_branch(name, from.as_deref(), *switch)
            }
            Action::RenameBranch { from, to } => self.rename_branch(from, to),
            Action::DeleteBranch {
                name,
                force,
                remote,
            } => self.delete_branch(name, *force, *remote, watch),
            Action::DeleteRemoteBranch { name } => self.delete_remote_branch(name, watch),
            Action::Merge { branch } => self.merge(branch, watch),
            Action::Promote { from, to } => self.promote(from, to, watch),
            Action::CherryPick { commit } => self.cherry_pick(commit, watch),
            Action::Revert { commit } => self.revert(commit, watch),
            Action::Resolve { path, side } => self.settle(path, *side),
            Action::ResolveBlocks {
                path,
                digest,
                choices,
            } => self.settle_blocks(path, digest, choices),
            Action::Continue { message } => self.go_on(message.as_deref(), watch),
            Action::Skip => self.skip(watch),
            Action::Abort => self.abort(),
            Action::Stash { message, paths } => self.put_aside(message, paths),
            Action::StashApply { hash, drop } => self.bring_back(hash, *drop),
            Action::StashDrop { hash } => {
                let name = self.stash_name(hash)?;
                self.act_on(&["stash", "drop", "-q", &name])?;
                Ok(Outcome::new("The stash is deleted."))
            }
            Action::AddRemote { name, url } => self.add_remote(name, url),
            Action::SetRemote { name, url } => {
                self.act_on(&[
                    "remote",
                    "set-url",
                    remote_name(name)?,
                    check_clone_url(url)?,
                ])?;
                Ok(Outcome::new(format!("{name} has a new address.")))
            }
            Action::RemoveRemote { name } => {
                self.act_on(&["remote", "remove", remote_name(name)?])?;
                Ok(Outcome::new(format!("{name} is forgotten.")))
            }
            Action::Identity {
                name,
                email,
                everywhere,
            } => self.identify(name, email, *everywhere),
        }
    }

    fn call(&self, args: &[&str]) -> Call {
        Call::act(&self.root).args(args)
    }

    fn act_on(&self, args: &[&str]) -> Result<Output, GitError> {
        self.git.run(&self.call(args), &Quiet)?.ok()
    }

    fn act_on_files(&self, args: &[&str], paths: &[String]) -> Result<Output, GitError> {
        for path in paths {
            self.inside(path)?;
        }
        self.git.run(&self.call(args).paths(paths), &Quiet)?.ok()
    }

    /// Runs something that can end in conflicts; `true` when it did.
    fn may_conflict(&self, args: &[&str], watch: &dyn Watch) -> Result<(Output, bool), GitError> {
        let output = self.git.run(&self.call(args), watch)?;
        if output.code == 0 {
            return Ok((output, false));
        }
        match GitError::from_output(&output) {
            GitError::Conflicts => Ok((output, true)),
            error => Err(error),
        }
    }

    fn has(&self, reference: &str) -> Result<bool, GitError> {
        Ok(self.resolve(reference)?.is_some())
    }

    fn current(&self) -> Result<(String, Status), GitError> {
        let status = self.status()?;
        let branch = status.branch.clone().ok_or(NO_BRANCH)?;
        Ok((branch, status))
    }

    /// The paths with where each was before it was renamed: both sides of a
    /// rename move together.
    fn with_origins(&self, paths: &[String]) -> Result<Vec<String>, GitError> {
        let status = self.status()?;
        let mut all = paths.to_vec();
        for file in status.files.iter().filter(|f| paths.contains(&f.path)) {
            all.extend(file.from.clone().filter(|_| file.staged.is_some()));
        }
        Ok(all)
    }

    fn stage(&self, paths: &[String]) -> Done {
        if paths.is_empty() {
            return Err(GitError::Impossible("Choose a file first."));
        }
        self.act_on_files(&["add", "-A"], paths)?;
        Ok(Outcome::new(match paths {
            [one] => format!("{one} is staged."),
            _ => format!("{} files are staged.", paths.len()),
        }))
    }

    fn stage_all(&self) -> Done {
        let status = self.status()?;
        let (secret, rest): (Vec<_>, Vec<_>) = status
            .files
            .iter()
            .filter(|f| f.unstaged.is_some() && f.conflict.is_none())
            .map(|f| f.path.clone())
            .partition(|path| is_env_file(path));
        if status.more && !status.conflicted() {
            self.act_on(&["add", "-A"])?;
            if !secret.is_empty() {
                self.act_on_files(&["reset", "-q"], &secret)?;
            }
        } else if !rest.is_empty() {
            self.act_on_files(&["add", "-A"], &rest)?;
        }
        Ok(Outcome::new(if secret.is_empty() {
            "Everything is staged.".to_owned()
        } else {
            format!("Everything is staged, except {}.", secret.join(" and "))
        }))
    }

    fn unstage(&self, paths: &[String]) -> Done {
        if paths.is_empty() {
            return Err(GitError::Impossible("Choose a file first."));
        }
        self.act_on_files(&["reset", "-q"], &self.with_origins(paths)?)?;
        Ok(Outcome::new(match paths {
            [one] => format!("{one} is not staged any more."),
            _ => format!("{} files are not staged any more.", paths.len()),
        }))
    }

    fn discard(&self, paths: &[String]) -> Done {
        let status = self.status()?;
        let chosen = || {
            status
                .files
                .iter()
                .filter(|f| paths.contains(&f.path) && f.conflict.is_none())
        };
        let (new, changed): (Vec<_>, Vec<_>) = chosen()
            .filter(|f| f.unstaged.is_some())
            .partition(|f| f.unstaged == Some(crate::Change::Untracked));
        let names =
            |files: Vec<&crate::File>| files.iter().map(|f| f.path.clone()).collect::<Vec<_>>();
        let (new, changed) = (names(new), names(changed));
        if new.is_empty() && changed.is_empty() {
            return Err(GitError::Impossible("There is nothing to discard."));
        }
        if !changed.is_empty() {
            self.act_on_files(&["restore", "--worktree"], &changed)?;
        }
        for some in new.chunks(PATHS_AT_ONCE) {
            let call = self.call(&["clean", "-f", "-q", "--"]).literal().args(some);
            self.git.run(&call, &Quiet)?.ok()?;
        }
        Ok(Outcome::new(match (new.len(), changed.len()) {
            (1, 0) => "The file is deleted.".to_owned(),
            (n, 0) => format!("{n} files are deleted."),
            _ => "The changes are discarded.".to_owned(),
        }))
    }

    fn pick(
        &self,
        paths: &[String],
        pick: Pick,
        digest: &str,
        context: Option<u32>,
        parts: &[Part],
    ) -> Done {
        let target = if pick == Pick::Unstage {
            DiffTarget::Staged
        } else {
            DiffTarget::Unstaged
        };
        let options = DiffOptions {
            paths: paths.to_vec(),
            context,
            ignore_space: false,
        };
        let patch = self.patch(&target, &options)?;
        let files = split(&patch);
        let file = files
            .iter()
            .find(|f| f.digest() == digest)
            .ok_or(GitError::Outdated)?;
        if is_everything(file, parts) {
            return match pick {
                Pick::Stage => self.stage(paths),
                Pick::Unstage => self.unstage(paths),
                Pick::Discard => self.discard(paths),
            };
        }
        let part = part_of(file, parts, pick.undoes())?;
        let mut args = vec!["apply", "--whitespace=nowarn"];
        if pick != Pick::Discard {
            args.push("--cached");
        }
        if pick.undoes() {
            args.push("--reverse");
        }
        args.push("-");
        let output = self.git.run(&self.call(&args).stdin(part), &Quiet)?;
        if output.code != 0 {
            return match GitError::from_output(&output) {
                GitError::Failed(_) => Err(GitError::Inseparable),
                error => Err(error),
            };
        }
        Ok(Outcome::new(match pick {
            Pick::Stage => "The part is staged.",
            Pick::Unstage => "The part is not staged any more.",
            Pick::Discard => "The part is discarded.",
        }))
    }

    fn ignore(&self, path: &str) -> Done {
        self.inside(path.trim_end_matches('/'))?;
        let file = self.root.join(".gitignore");
        let mut text = match std::fs::read_to_string(&file) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(e.into()),
        };
        let line = ignore_line(path);
        if !text.lines().any(|l| l == line) {
            if !text.is_empty() && !text.ends_with('\n') {
                text.push('\n');
            }
            text.push_str(&line);
            text.push('\n');
            std::fs::write(&file, text)?;
        }
        Ok(Outcome::new(format!("{path} is in .gitignore.")))
    }

    fn commit_staged(&self, message: &str, amend: bool, anyway: bool, watch: &dyn Watch) -> Done {
        let status = self.status()?;
        if status.conflicted() {
            return Err(GitError::Conflicts);
        }
        if message.trim().is_empty() && !amend {
            return Err(GitError::Impossible("Write a message for the commit."));
        }
        if amend {
            self.may_change_last()?;
        }
        if !anyway {
            let options = DiffOptions {
                context: Some(0),
                ..DiffOptions::default()
            };
            guard::check(&self.patch(&DiffTarget::Staged, &options)?)?;
        }
        let mut call = self.call(&["commit"]);
        if amend {
            call = call.args(["--amend"]);
        }
        call = if message.trim().is_empty() {
            call.args(["--no-edit"])
        } else {
            call.args(["-F", "-"])
                .stdin(message.trim().as_bytes().to_vec())
        };
        self.git.run(&call, watch)?.ok()?;
        Ok(Outcome::new(match (amend, status.branch) {
            (true, _) => "The last commit is changed.".to_owned(),
            (false, Some(branch)) => format!("Committed to {branch}."),
            (false, None) => "Committed.".to_owned(),
        }))
    }

    /// Whether the last commit can still change: once it is on a remote, that
    /// would take a forced push.
    fn may_change_last(&self) -> Result<(), GitError> {
        if !self.has("HEAD")? {
            return Err(NO_COMMIT);
        }
        if self.current_operation().is_some() {
            return Err(GitError::Impossible(
                "Finish what Git is in the middle of first.",
            ));
        }
        if self.is_pushed("HEAD")? {
            return Err(GitError::Impossible(
                "The last commit is on the remote already. Make a new one instead of changing it.",
            ));
        }
        Ok(())
    }

    fn undo(&self) -> Done {
        self.may_change_last()?;
        if self.has("HEAD^1")? {
            self.act_on(&["reset", "--soft", "HEAD^1"])?;
        } else {
            self.act_on(&["update-ref", "-d", "HEAD"])?;
        }
        Ok(Outcome::new(
            "The commit is undone. Its changes are staged.",
        ))
    }

    fn fetch(&self, watch: &dyn Watch) -> Done {
        if self.remotes().is_empty() {
            return Err(NO_REMOTE);
        }
        let call = self.call(&["fetch", "--all", "--prune", "--progress"]);
        self.git.run(&call, watch)?.ok()?;
        let status = self.status()?;
        Ok(Outcome::new(if status.behind > 0 {
            format!("Fetched. {} to pull.", many(status.behind, "new commit"))
        } else {
            "Fetched. Nothing new on this branch.".to_owned()
        }))
    }

    /// Whether the uncommitted changes came back is read from the repository:
    /// what git says about it differs between its versions.
    fn pull(&self, watch: &dyn Watch) -> Done {
        let (branch, status) = self.current()?;
        if self.remotes().is_empty() {
            return Err(NO_REMOTE);
        }
        let Some(upstream) = status.upstream else {
            return Err(GitError::Impossible(
                "This branch is not on the remote yet. Push it first.",
            ));
        };
        if status.upstream_gone {
            return Err(GitError::Impossible(
                "The branch this one follows was deleted on the remote.",
            ));
        }
        let mut args = vec!["pull", "--progress", "--autostash"];
        if !self.config.says_how_to_pull(&branch) {
            args.push("--rebase");
        }
        let (_, conflicts) = self.may_conflict(&args, watch)?;
        let after = self.status()?;
        if after.stashes > status.stashes {
            return Ok(if after.files.iter().any(|f| f.conflict.is_some()) {
                Outcome::conflicts(
                    "Pulled. Your uncommitted changes conflict with it; a copy of them is in the stash.",
                )
            } else {
                Outcome::new(
                    "Pulled. Your uncommitted changes did not fit back; they are in the stash.",
                )
            });
        }
        if conflicts {
            return Ok(Outcome::conflicts(format!(
                "{upstream} and your commits conflict."
            )));
        }
        let new = match &status.head {
            Some(head) => self.count_between(head, &upstream)?,
            None => self.count_between("", &upstream)?,
        };
        Ok(Outcome::new(if new == 0 {
            "Already up to date.".to_owned()
        } else {
            format!("Pulled {} from {upstream}.", many(new, "commit"))
        }))
    }

    /// How many commits of `to` are not in `from`.
    fn count_between(&self, from: &str, to: &str) -> Result<u32, GitError> {
        let to = check_revision(to)?;
        let mut args = vec!["rev-list", "--count", to];
        if !from.is_empty() {
            args.extend(["--not", check_revision(from)?]);
        }
        args.push("--");
        Ok(self.look(args)?.text().trim().parse().unwrap_or(0))
    }

    /// The remote a branch is pushed to, as git would choose it.
    fn push_remote(&self, branch: &str, upstream: Option<&str>) -> Result<String, GitError> {
        let remotes = self.remotes();
        let known = |name: &str| remotes.iter().any(|r| r.name == name);
        let followed = upstream.and_then(|u| {
            let names = remotes.iter().map(|r| r.name.as_str());
            names
                .filter(|n| u.strip_prefix(n).is_some_and(|r| r.starts_with('/')))
                .max_by_key(|n| n.len())
        });
        self.config
            .get(&format!("branch.{branch}.pushremote"))
            .or_else(|| self.config.get("remote.pushdefault"))
            .or(followed)
            .filter(|name| known(name))
            .or_else(|| remotes.first().map(|r| r.name.as_str()))
            .map(str::to_owned)
            .ok_or(NO_REMOTE)
    }

    fn push(&self, watch: &dyn Watch) -> Done {
        let (branch, status) = self.current()?;
        if status.head.is_none() {
            return Err(NO_COMMIT);
        }
        let remote = self.push_remote(&branch, status.upstream.as_deref())?;
        let there = format!("{remote}/{branch}");
        let new = if self.has(&format!("refs/remotes/{there}"))? {
            Some(self.count_between(&format!("refs/remotes/{there}"), "HEAD")?)
        } else {
            None
        };
        let whole = format!("refs/heads/{branch}:refs/heads/{branch}");
        let mut args = vec!["push", "--progress"];
        if status.upstream.is_none() || status.upstream_gone {
            args.push("--set-upstream");
        }
        args.extend([remote.as_str(), whole.as_str()]);
        let output = self.git.run(&self.call(&args), watch)?.ok()?;
        Ok(Outcome {
            link: suggested(&output.stderr),
            ..Outcome::new(match new {
                None => format!("{branch} is on {remote} now."),
                Some(0) => format!("{there} is up to date."),
                Some(n) => format!("Pushed {} to {there}.", many(n, "commit")),
            })
        })
    }

    fn switch(&self, branch: &str, stash: bool) -> Done {
        check_name(branch)?;
        let local = if self.has(&format!("refs/heads/{branch}"))? {
            Some(branch)
        } else if self.has(&format!("refs/remotes/{branch}"))? {
            let name = branch.split_once('/').map_or(branch, |(_, name)| name);
            self.has(&format!("refs/heads/{name}"))?.then_some(name)
        } else {
            return Err(GitError::Impossible("This branch is gone."));
        };
        let mut stashed = false;
        if stash && !self.status()?.files.is_empty() {
            self.put_aside(&format!("Before switching to {branch}"), &[])?;
            stashed = true;
        }
        let name = if let Some(local) = local {
            self.act_on(&["switch", "-q", local])?;
            local
        } else {
            self.act_on(&["switch", "-q", "--track", branch])?;
            branch.split_once('/').map_or(branch, |(_, name)| name)
        };
        Ok(Outcome::new(if stashed {
            format!("You are on {name}. Your changes are in the stash.")
        } else {
            format!("You are on {name}.")
        }))
    }

    fn create_branch(&self, name: &str, from: Option<&str>, switch: bool) -> Done {
        check_name(name)?;
        if self.has(&format!("refs/heads/{name}"))? {
            return Err(GitError::Exists(name.to_owned()));
        }
        let mut args = if switch {
            vec!["switch", "-q", "--no-track", "-c", name]
        } else {
            vec!["branch", "--no-track", name]
        };
        if let Some(from) = from.filter(|f| !f.is_empty()) {
            args.push(check_revision(from)?);
        }
        self.act_on(&args)?;
        Ok(Outcome::new(if switch {
            format!("You are on the new branch {name}.")
        } else {
            format!("{name} is created.")
        }))
    }

    fn rename_branch(&self, from: &str, to: &str) -> Done {
        check_name(from)?;
        check_name(to)?;
        let same = from.eq_ignore_ascii_case(to);
        if !same && self.has(&format!("refs/heads/{to}"))? {
            return Err(GitError::Exists(to.to_owned()));
        }
        self.act_on(&["branch", "-m", from, to])?;
        Ok(Outcome::new(format!("{from} is called {to} now.")))
    }

    fn may_delete(&self, name: &str) -> Result<(), GitError> {
        check_name(name)?;
        if PROTECTED.contains(&name) || self.default_branch().as_deref() == Some(name) {
            return Err(GitError::Impossible(
                "Apps are deployed from this branch, so it is not deleted from here.",
            ));
        }
        Ok(())
    }

    fn delete_branch(&self, name: &str, force: bool, remote: bool, watch: &dyn Watch) -> Done {
        self.may_delete(name)?;
        if self.status()?.branch.as_deref() == Some(name) {
            return Err(GitError::Impossible(
                "This branch is checked out. Switch to another one first.",
            ));
        }
        let upstream = self
            .branches()?
            .into_iter()
            .find(|b| b.remote.is_none() && b.name == name)
            .and_then(|b| b.upstream.filter(|_| !b.gone));
        self.act_on(&["branch", if force { "-D" } else { "-d" }, name])?;
        if let Some(upstream) = upstream.filter(|_| remote) {
            self.delete_remote_branch(&upstream, watch)?;
            return Ok(Outcome::new(format!(
                "{name} is deleted, here and on the remote."
            )));
        }
        Ok(Outcome::new(format!("{name} is deleted.")))
    }

    fn delete_remote_branch(&self, name: &str, watch: &dyn Watch) -> Done {
        let remotes = self.remotes();
        let (remote, branch) = remotes
            .iter()
            .find_map(|r| {
                let branch = name.strip_prefix(r.name.as_str())?.strip_prefix('/')?;
                Some((r.name.as_str(), branch))
            })
            .ok_or(GitError::Impossible("This branch is gone."))?;
        self.may_delete(branch)?;
        let whole = format!("refs/heads/{branch}");
        let output = self
            .git
            .run(&self.call(&["push", "--delete", remote, &whole]), watch)?;
        if output.code != 0
            && String::from_utf8_lossy(&output.stderr).contains("remote ref does not exist")
        {
            self.act_on(&["update-ref", "-d", &format!("refs/remotes/{name}")])?;
        } else {
            output.ok()?;
        }
        Ok(Outcome::new(format!("{branch} is deleted on {remote}.")))
    }

    fn merge(&self, branch: &str, watch: &dyn Watch) -> Done {
        let (here, _) = self.current()?;
        let (output, conflicts) =
            self.may_conflict(&["merge", "--no-edit", check_revision(branch)?], watch)?;
        if conflicts {
            return Ok(Outcome::conflicts(format!("{branch} and {here} conflict.")));
        }
        Ok(Outcome::new(
            if output.text().contains("Already up to date") {
                format!("{here} already has everything of {branch}.")
            } else {
                format!("{branch} is merged into {here}.")
            },
        ))
    }

    fn promote(&self, from: &str, to: &str, watch: &dyn Watch) -> Done {
        check_name(from)?;
        check_name(to)?;
        let (back, status) = self.current()?;
        if status
            .files
            .iter()
            .any(|f| f.unstaged != Some(crate::Change::Untracked))
        {
            return Err(GitError::InTheWay {
                files: status.files.into_iter().map(|f| f.path).collect(),
            });
        }
        self.switch(to, false)?;
        let to = to.strip_prefix("origin/").unwrap_or(to);
        let result = self.merge_and_push(from, to, watch);
        if back != to {
            self.switch(&back, false)?;
        }
        result
    }

    /// The part of a promotion done on the branch it goes to, which is as it was
    /// when anything fails.
    fn merge_and_push(&self, from: &str, to: &str, watch: &dyn Watch) -> Done {
        self.git
            .run(&self.call(&["pull", "--ff-only", "--progress"]), watch)?
            .ok()?;
        let before = self.resolve("HEAD")?.ok_or(NO_COMMIT)?;
        let merged = self.may_conflict(&["merge", "--no-ff", "--no-edit", from], watch);
        if !matches!(merged, Ok((_, false))) {
            let _ = self.act_on(&["merge", "--abort"]);
            merged?;
            return Err(GitError::Impossible(
                "The two branches conflict. Merge the target into yours first, resolve the conflicts, then try again.",
            ));
        }
        if let Err(error) = self.push(watch) {
            self.act_on(&["reset", "--keep", &before])?;
            return Err(error);
        }
        Ok(Outcome::new(format!(
            "{from} is merged into {to} and pushed."
        )))
    }

    /// The hash of a commit, and what git needs to know to apply a merge.
    fn applicable(&self, commit: &str) -> Result<(String, Vec<&'static str>), GitError> {
        let hash = self.resolve(commit)?.ok_or(GitError::Impossible(
            "This commit is not in the repository.",
        ))?;
        let merge = self.has(&format!("{hash}^2"))?;
        Ok((hash, if merge { vec!["-m", "1"] } else { Vec::new() }))
    }

    fn cherry_pick(&self, commit: &str, watch: &dyn Watch) -> Done {
        let (here, _) = self.current()?;
        let (hash, mainline) = self.applicable(commit)?;
        let mut args = vec!["cherry-pick"];
        args.extend(mainline);
        args.push(&hash);
        let (_, conflicts) = self.may_conflict(&args, watch).map_err(|error| {
            if !matches!(error, GitError::NothingToCommit) {
                return error;
            }
            let _ = self.act_on(&["cherry-pick", "--skip"]);
            GitError::Impossible("The branch has these changes already.")
        })?;
        Ok(if conflicts {
            Outcome::conflicts(format!("The commit and {here} conflict."))
        } else {
            Outcome::new(format!("The commit is copied to {here}."))
        })
    }

    fn revert(&self, commit: &str, watch: &dyn Watch) -> Done {
        let (hash, mainline) = self.applicable(commit)?;
        let mut args = vec!["revert", "--no-edit"];
        args.extend(mainline);
        args.push(&hash);
        let (_, conflicts) = self.may_conflict(&args, watch)?;
        Ok(if conflicts {
            Outcome::conflicts(
                "Later commits changed the same lines, so undoing this one conflicts.",
            )
        } else {
            Outcome::new("A new commit undoes this one.")
        })
    }

    fn settle(&self, path: &str, side: Side) -> Done {
        let file = self.inside(path)?;
        let one = [path.to_owned()];
        if side == Side::Again {
            let call = self.call(&["checkout", "-q", "--merge"]).path(path);
            self.git.run(&call, &Quiet)?.ok()?;
            return Ok(Outcome::new(format!("{path} is in conflict again.")));
        }
        let status = self.status()?;
        let conflict = status
            .files
            .iter()
            .find(|f| f.path == path)
            .and_then(|f| f.conflict)
            .ok_or(GitError::Outdated)?;
        if side == Side::AsItIs {
            let marked = file.is_file()
                && self.conflict(path).is_ok_and(|(blocks, _)| {
                    blocks
                        .iter()
                        .any(|b| matches!(b, crate::Block::Differs { .. }))
                });
            if marked {
                return Err(GitError::Impossible(
                    "There are still conflicts marked in this file. Settle them first.",
                ));
            }
            self.act_on_files(&["add", "-A"], &one)?;
            return Ok(Outcome::new(format!("{path} is settled.")));
        }
        let there = match side {
            Side::Ours => !matches!(
                conflict,
                Conflict::DeletedByUs | Conflict::AddedByThem | Conflict::BothDeleted
            ),
            _ => !matches!(
                conflict,
                Conflict::DeletedByThem | Conflict::AddedByUs | Conflict::BothDeleted
            ),
        };
        if there {
            let which = if side == Side::Ours {
                "--ours"
            } else {
                "--theirs"
            };
            self.act_on_files(&["checkout", "-q", which], &one)?;
            self.act_on_files(&["add", "-A"], &one)?;
        } else {
            self.act_on_files(&["rm", "-q", "--ignore-unmatch"], &one)?;
        }
        Ok(Outcome::new(format!("{path} is settled.")))
    }

    fn settle_blocks(&self, path: &str, digest: &str, choices: &[Choice]) -> Done {
        let file = self.inside(path)?;
        let contents = std::fs::read(&file)?;
        if conflict::digest(&contents) != digest {
            return Err(GitError::Outdated);
        }
        let (contents, settled) = conflict::resolve(&contents, choices)?;
        std::fs::write(&file, contents)?;
        if settled {
            self.act_on_files(&["add", "-A"], &[path.to_owned()])?;
            return Ok(Outcome::new(format!("{path} is settled.")));
        }
        Ok(Outcome::new(format!("{path} still has conflicts.")))
    }

    fn go_on(&self, message: Option<&str>, watch: &dyn Watch) -> Done {
        let operation = self
            .current_operation()
            .ok_or(GitError::Impossible("There is nothing to continue."))?;
        if self.status()?.conflicted() {
            return Err(GitError::Conflicts);
        }
        let args: &[&str] = match operation.kind {
            OperationKind::Merge => {
                let message = message.map(str::trim).filter(|m| !m.is_empty());
                let call = match message {
                    Some(message) => self
                        .call(&["commit", "-F", "-"])
                        .stdin(message.as_bytes().to_vec()),
                    None => self.call(&["commit", "--no-edit"]),
                };
                self.git.run(&call, watch)?.ok()?;
                return Ok(Outcome::new("The merge is done."));
            }
            OperationKind::Rebase => &["rebase", "--continue"],
            OperationKind::CherryPick => &["cherry-pick", "--continue"],
            OperationKind::Revert => &["revert", "--continue"],
            OperationKind::Patches => &["am", "--continue"],
        };
        self.stepped(args, operation.kind, watch)
    }

    /// Runs a step of something that goes commit by commit.
    fn stepped(&self, args: &[&str], kind: OperationKind, watch: &dyn Watch) -> Done {
        let (_, conflicts) = self.may_conflict(args, watch).map_err(|error| match error {
            GitError::Failed(said) if said.contains("No changes") || said.contains("is now empty") => {
                GitError::Impossible(
                    "Nothing is left of this commit: the branch has the same changes already. Skip it.",
                )
            }
            GitError::NothingToCommit => GitError::Impossible(
                "Nothing is left of this commit: the branch has the same changes already. Skip it.",
            ),
            error => error,
        })?;
        if conflicts {
            return Ok(Outcome::conflicts("The next commit conflicts too."));
        }
        Ok(Outcome::new(match kind {
            OperationKind::Merge => "The merge is done.",
            OperationKind::Rebase => "Done. Your commits are on top of the new ones.",
            OperationKind::CherryPick => "The commit is copied.",
            OperationKind::Revert => "The commit is undone by a new one.",
            OperationKind::Patches => "The patches are applied.",
        }))
    }

    fn skip(&self, watch: &dyn Watch) -> Done {
        let operation = self
            .current_operation()
            .ok_or(GitError::Impossible("There is nothing to skip."))?;
        let args: &[&str] = match operation.kind {
            OperationKind::Merge => {
                return Err(GitError::Impossible("A merge has no commit to skip."));
            }
            OperationKind::Rebase => &["rebase", "--skip"],
            OperationKind::CherryPick => &["cherry-pick", "--skip"],
            OperationKind::Revert => &["revert", "--skip"],
            OperationKind::Patches => &["am", "--skip"],
        };
        let outcome = self.stepped(args, operation.kind, watch)?;
        Ok(
            if outcome.conflicts || operation.kind == OperationKind::Rebase {
                outcome
            } else {
                Outcome::new("The commit is skipped.")
            },
        )
    }

    fn abort(&self) -> Done {
        let operation = self
            .current_operation()
            .ok_or(GitError::Impossible("There is nothing to cancel."))?;
        let (command, message) = match operation.kind {
            OperationKind::Merge => ("merge", "The merge is cancelled."),
            OperationKind::Rebase => ("rebase", "Cancelled. The branch is as it was before."),
            OperationKind::CherryPick => ("cherry-pick", "The copy is cancelled."),
            OperationKind::Revert => ("revert", "Cancelled. The commit is not undone."),
            OperationKind::Patches => ("am", "The patches are not applied."),
        };
        self.act_on(&[command, "--abort"])?;
        Ok(Outcome::new(message))
    }

    fn put_aside(&self, message: &str, paths: &[String]) -> Done {
        if !self.has("HEAD")? {
            return Err(NO_COMMIT);
        }
        let mut args = vec!["stash", "push", "--include-untracked"];
        if !message.trim().is_empty() {
            args.extend(["-m", message.trim()]);
        }
        let output = if paths.is_empty() {
            self.act_on(&args)?
        } else {
            self.act_on_files(&args, &self.with_origins(paths)?)?
        };
        if output.text().contains("No local changes to save") {
            return Err(GitError::Impossible("There is nothing to stash."));
        }
        Ok(Outcome::new("The changes are in the stash."))
    }

    /// The name git has now for a stash; the number changes, the hash does not.
    fn stash_name(&self, hash: &str) -> Result<String, GitError> {
        self.stashes()?
            .iter()
            .find(|s| s.hash == hash)
            .map(|s| format!("stash@{{{}}}", s.index))
            .ok_or(GitError::Impossible("This stash is gone."))
    }

    fn bring_back(&self, hash: &str, drop: bool) -> Done {
        let name = self.stash_name(hash)?;
        let args = ["stash", if drop { "pop" } else { "apply" }, &name];
        let (_, conflicts) = self.may_conflict(&args, &Quiet)?;
        Ok(if conflicts {
            Outcome::conflicts(
                "The stash conflicts with what is here now. It is still in the list.",
            )
        } else if drop {
            Outcome::new("The changes are back.")
        } else {
            Outcome::new("The changes are back, and still in the stash.")
        })
    }

    fn add_remote(&self, name: &str, url: &str) -> Done {
        let name = remote_name(name)?;
        if self.remotes().iter().any(|r| r.name == name) {
            return Err(GitError::Exists(name.to_owned()));
        }
        self.act_on(&["remote", "add", name, check_clone_url(url)?])?;
        Ok(Outcome::new(format!("{name} is added.")))
    }

    fn identify(&self, name: &str, email: &str, everywhere: bool) -> Done {
        let (name, email) = (name.trim(), email.trim());
        let bad = |t: &str| t.is_empty() || t.starts_with('-') || t.contains(['<', '>', '\n']);
        if bad(name) || bad(email) || !email.contains('@') {
            return Err(GitError::Impossible("Write a name and an email address."));
        }
        let scope = if everywhere { "--global" } else { "--local" };
        self.act_on(&["config", scope, "user.name", name])?;
        self.act_on(&["config", scope, "user.email", email])?;
        Ok(Outcome::new(format!("Commits are made as {name}.")))
    }
}

/// A remote's name, which follows the rules of a branch's.
fn remote_name(name: &str) -> Result<&str, GitError> {
    let name = name.trim();
    check_name(name).map_err(|_| GitError::Impossible("This is not a name for a remote."))?;
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_push_can_suggest_a_page() {
        let said = b"remote: \nremote: Create a pull request for 'x' on GitHub by visiting:\nremote:      https://github.com/org/shop/pull/new/x\nTo https://example.com\n";
        assert_eq!(
            suggested(said).as_deref(),
            Some("https://github.com/org/shop/pull/new/x")
        );
        assert_eq!(suggested(b"To https://example.com/a\n"), None);
    }

    #[test]
    fn an_ignored_path_is_taken_literally() {
        for (path, line) in [
            (".env", "/.env"),
            ("a [1]*.txt", "/a \\[1]\\*.txt"),
            ("build/", "/build/"),
            ("trailing ", "/trailing\\ "),
        ] {
            assert_eq!(ignore_line(path), line);
        }
    }

    #[test]
    fn an_action_is_read_by_its_name() {
        let read = |json: &str| serde_json::from_str::<Action>(json).ok();
        assert_eq!(read(r#"{"do":"stage_all"}"#), Some(Action::StageAll));
        assert_eq!(
            read(r#"{"do":"commit","message":"x"}"#),
            Some(Action::Commit {
                message: "x".into(),
                amend: false,
                anyway: false
            })
        );
        assert_eq!(read(r#"{"do":"force_push"}"#), None);
    }
}
