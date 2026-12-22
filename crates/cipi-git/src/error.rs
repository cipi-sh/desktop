use std::path::PathBuf;

use crate::remote::redact;
use crate::runner::Output;

/// Why git did not do what it was asked. The message of each is for the person
/// using the app: what happened, and what to do about it.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum GitError {
    /// No git on this computer.
    #[error("Git is not installed on this computer. On a Mac, run xcode-select --install in a terminal.")]
    NotInstalled,
    /// The folder is gone.
    #[error("{} is not there any more.", .0.display())]
    Missing(PathBuf),
    /// The folder is not in a repository.
    #[error("This folder is not a Git repository.")]
    NotARepository,
    /// It is a repository without files (`git init --bare`).
    #[error("This is a bare repository: it has no files to work on.")]
    Bare,
    /// The folder belongs to another user, and git refuses it (`safe.directory`).
    #[error("This folder belongs to another user of the computer, so Git does not read it until you say it is safe.")]
    Untrusted,
    /// The remote wants credentials git does not have.
    #[error("{host} did not accept your credentials. Sign in once from a terminal (for GitHub: gh auth login), or add your SSH key there, then try again.")]
    Credentials {
        /// Who asked for them.
        host: String,
        /// What git said.
        detail: String,
    },
    /// The SSH host is not known yet, or changed.
    #[error("The identity of the SSH server could not be verified. Connect to it once from a terminal, and accept its key if it is the right one.")]
    HostKey {
        /// What git said.
        detail: String,
    },
    /// The remote cannot be reached.
    #[error("The remote cannot be reached. Check the connection, then try again.")]
    Offline {
        /// What git said.
        detail: String,
    },
    /// The remote has commits this branch does not have.
    #[error("The remote has commits you do not have yet. Pull first, then push.")]
    Behind,
    /// The remote's own rules refused the push.
    #[error("The remote refused the push.")]
    Refused {
        /// What the remote said.
        detail: String,
    },
    /// Files with changes are in the way.
    #[error("Files you changed are in the way. Commit or stash them first.")]
    InTheWay {
        /// Which ones.
        files: Vec<String>,
    },
    /// Two changes meet in the same lines.
    #[error("Some changes conflict. Resolve them, then continue.")]
    Conflicts,
    /// Another git command is running, or one crashed.
    #[error("Another Git command is working on this repository. If none is, a crashed one left {} behind: delete it, then try again.", .lock)]
    Locked {
        /// The lock file.
        lock: String,
    },
    /// The branch has commits no other branch has.
    #[error("{0} has commits that are in no other branch.")]
    NotMerged(String),
    /// Git does not know who commits.
    #[error("Git does not know who you are yet. Set your name and email to commit.")]
    Identity,
    /// The commit could not be signed.
    #[error("The commit could not be signed.")]
    Signing {
        /// What git said.
        detail: String,
    },
    /// Nothing is staged.
    #[error("Nothing is staged, so there is nothing to commit.")]
    NothingToCommit,
    /// Something of that name is there already.
    #[error("{0} already exists.")]
    Exists(String),
    /// Not a name git accepts.
    #[error("“{0}” is not a name Git accepts for a branch.")]
    BadBranchName(String),
    /// Not an address of a repository.
    #[error("{0}")]
    BadUrl(&'static str),
    /// An environment file is staged.
    #[error("{0} is staged. Environment files hold secrets, so they stay out of Git: unstage it and add it to .gitignore.")]
    EnvironmentFile(String),
    /// The staged changes seem to hold a secret.
    #[error("{file} seems to hold a secret ({kind}). Once pushed, a secret has to be replaced.")]
    Secret {
        /// Where it is.
        file: String,
        /// What it looks like, never the secret itself.
        kind: &'static str,
    },
    /// The files changed since the screen was drawn.
    #[error("The file changed in the meantime. The diff is up to date now: choose again.")]
    Outdated,
    /// The chosen lines make no sense without the ones around them.
    #[error("These lines cannot be taken on their own. Take the whole hunk instead.")]
    Inseparable,
    /// The user asked for something this repository cannot do now.
    #[error("{0}")]
    Impossible(&'static str),
    /// The user gave up on it.
    #[error("Cancelled.")]
    Cancelled,
    /// It took too long.
    #[error("Git did not finish in time, so it was stopped.")]
    TimedOut,
    /// Anything else git said.
    #[error("{0}")]
    Failed(String),
    /// The disk, or starting git.
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Where a refused line starts, and what the rest says.
const REFUSALS: &[&str] = &[
    "Authentication failed",
    "could not read Username",
    "could not read Password",
    "terminal prompts disabled",
    "Permission denied (",
    "Repository not found",
    "The requested URL returned error: 401",
    "The requested URL returned error: 403",
    "HTTP Basic: Access denied",
    "Invalid username or token",
];

const UNREACHABLE: &[&str] = &[
    "Could not resolve host",
    "Connection refused",
    "Connection timed out",
    "Operation timed out",
    "Network is unreachable",
    "No route to host",
    "Failed to connect to",
    "Connection reset",
    "unable to access",
];

/// The host a message is about: the first address or `user@host:` in it.
fn host_in(text: &str) -> Option<String> {
    let after = |mark: &str| text.split_once(mark).map(|(_, rest)| rest);
    let rest = after("https://")
        .or_else(|| after("http://"))
        .or_else(|| after("ssh://"));
    let candidate = match rest {
        Some(rest) => rest,
        None => text
            .split_whitespace()
            .find(|w| w.contains('@') && w.contains(':'))?,
    };
    let host = candidate.rsplit_once('@').map_or(candidate, |(_, h)| h);
    let host: String = host
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
        .collect();
    (!host.is_empty()).then_some(host)
}

/// The names git lists, one per indented line, after a line with `mark`.
fn listed_after(text: &str, mark: &str) -> Vec<String> {
    text.lines()
        .skip_while(|l| !l.contains(mark))
        .skip(1)
        .take_while(|l| l.starts_with('\t'))
        .map(|l| l.trim().to_owned())
        .collect()
}

fn quoted(line: &str) -> Option<&str> {
    let (_, rest) = line.split_once('\'')?;
    rest.split_once('\'').map(|(name, _)| name)
}

/// What git said, without its advice for the command line.
fn plain(text: &str) -> String {
    let kept: Vec<&str> = text
        .lines()
        .filter(|l| !l.starts_with("hint:") && !l.trim().is_empty())
        .map(|l| {
            l.strip_prefix("fatal: ")
                .or_else(|| l.strip_prefix("error: "))
                .unwrap_or(l)
                .trim_end()
        })
        .collect();
    redact(&kept.join("\n"))
}

/// The lines the remote itself wrote.
fn from_remote(text: &str) -> String {
    let said: Vec<&str> = text
        .lines()
        .filter_map(|l| l.strip_prefix("remote:"))
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    redact(&said.join("\n"))
}

impl GitError {
    /// Reads what a failed command said.
    #[must_use]
    pub(crate) fn from_output(output: &Output) -> Self {
        let err = String::from_utf8_lossy(&output.stderr);
        let out = String::from_utf8_lossy(&output.stdout);
        let has = |mark: &str| err.contains(mark);
        let any = |marks: &[&str]| marks.iter().any(|m| err.contains(m));
        let both = || {
            let said = plain(&err);
            if said.is_empty() {
                plain(&out)
            } else {
                said
            }
        };

        if has("xcode-select") || has("xcrun: error") {
            return Self::NotInstalled;
        }
        if has("detected dubious ownership") {
            return Self::Untrusted;
        }
        if has("not a git repository") {
            return Self::NotARepository;
        }
        if has("cannot use bare repository") || has("must be run in a work tree") {
            return Self::Bare;
        }
        if has("Host key verification failed") || has("REMOTE HOST IDENTIFICATION HAS CHANGED") {
            return Self::HostKey { detail: both() };
        }
        if any(REFUSALS) {
            return Self::Credentials {
                host: host_in(&err).unwrap_or_else(|| "The remote".to_owned()),
                detail: both(),
            };
        }
        if any(UNREACHABLE) {
            return Self::Offline { detail: both() };
        }
        if has("(non-fast-forward)") || has("(fetch first)") {
            return Self::Behind;
        }
        if has("[remote rejected]") || has("pre-receive hook declined") {
            let said = from_remote(&err);
            return Self::Refused {
                detail: if said.is_empty() { both() } else { said },
            };
        }
        for mark in [
            "would be overwritten by",
            "Your local changes to the following files",
        ] {
            if has(mark) {
                return Self::InTheWay {
                    files: listed_after(&err, mark),
                };
            }
        }
        if has(".lock': File exists") {
            let lock = err.lines().find(|l| l.contains(".lock'")).and_then(quoted);
            return Self::Locked {
                lock: lock.unwrap_or("index.lock").to_owned(),
            };
        }
        if has("is not fully merged") {
            let name = err.lines().find(|l| l.contains("not fully merged"));
            return Self::NotMerged(name.and_then(quoted).unwrap_or("The branch").to_owned());
        }
        if has("Please tell me who you are") || has("unable to auto-detect email address") {
            return Self::Identity;
        }
        if has("failed to sign the data")
            || has("gpg failed")
            || has("failed to write commit object")
        {
            return Self::Signing { detail: both() };
        }
        if out.contains("CONFLICT (") || has("could not apply") || has("Resolve all conflicts") {
            return Self::Conflicts;
        }
        if out.contains("nothing to commit") || out.contains("nothing added to commit") {
            return Self::NothingToCommit;
        }
        let said = both();
        Self::Failed(if said.is_empty() {
            format!("Git stopped with code {}.", output.code)
        } else {
            said
        })
    }

    /// A stable name for the screens to act on.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::NotInstalled => "not_installed",
            Self::Missing(_) => "missing",
            Self::NotARepository => "not_a_repository",
            Self::Bare => "bare",
            Self::Untrusted => "untrusted",
            Self::Credentials { .. } => "credentials",
            Self::HostKey { .. } => "host_key",
            Self::Offline { .. } => "offline",
            Self::Behind => "behind",
            Self::Refused { .. } => "refused",
            Self::InTheWay { .. } => "in_the_way",
            Self::Conflicts => "conflicts",
            Self::Locked { .. } => "locked",
            Self::NotMerged(_) => "not_merged",
            Self::Identity => "identity",
            Self::Signing { .. } => "signing",
            Self::NothingToCommit => "nothing_to_commit",
            Self::Exists(_) => "exists",
            Self::BadBranchName(_) => "bad_branch_name",
            Self::BadUrl(_) => "bad_url",
            Self::EnvironmentFile(_) => "environment_file",
            Self::Secret { .. } => "secret",
            Self::Outdated => "outdated",
            Self::Inseparable => "inseparable",
            Self::Impossible(_) => "impossible",
            Self::Cancelled => "cancelled",
            Self::TimedOut => "timed_out",
            Self::Failed(_) => "failed",
            Self::Io(_) => "io",
        }
    }

    /// What git itself said, or the files it is about, when the message leaves
    /// it out.
    #[must_use]
    pub fn detail(&self) -> Option<String> {
        match self {
            Self::Credentials { detail, .. }
            | Self::HostKey { detail }
            | Self::Offline { detail }
            | Self::Refused { detail }
            | Self::Signing { detail } => Some(detail.clone()),
            Self::InTheWay { files } => Some(files.join("\n")),
            _ => None,
        }
        .filter(|d| !d.is_empty())
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn failed(stderr: &str, stdout: &str) -> GitError {
        GitError::from_output(&Output {
            code: 1,
            stdout: stdout.into(),
            stderr: stderr.into(),
            cut: false,
        })
    }

    #[test]
    fn what_git_says_becomes_something_to_act_on() {
        for (stderr, stdout, code) in [
            ("fatal: not a git repository (or any of the parent directories): .git", "", "not_a_repository"),
            ("fatal: detected dubious ownership in repository at '/srv/x'", "", "untrusted"),
            ("fatal: could not read Username for 'https://github.com': terminal prompts disabled", "", "credentials"),
            ("git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.", "", "credentials"),
            ("remote: Repository not found.\nfatal: repository 'https://github.com/a/b/' not found", "", "credentials"),
            ("Host key verification failed.\nfatal: Could not read from remote repository.", "", "host_key"),
            ("fatal: unable to access 'https://example.com/a.git/': Could not resolve host: example.com", "", "offline"),
            (" ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs", "", "behind"),
            (" ! [rejected]        main -> main (non-fast-forward)", "", "behind"),
            ("remote: error: GH006: Protected branch update failed.\n ! [remote rejected] main -> main (protected branch hook declined)", "", "refused"),
            ("error: Your local changes to the following files would be overwritten by checkout:\n\tapp.php\n\tb.php\nPlease commit", "", "in_the_way"),
            ("fatal: Unable to create '/r/.git/index.lock': File exists.", "", "locked"),
            ("error: the branch 'old' is not fully merged", "", "not_merged"),
            ("Author identity unknown\n\n*** Please tell me who you are.", "", "identity"),
            ("error: gpg failed to sign the data\nfatal: failed to write commit object", "", "signing"),
            ("", "Auto-merging a\nCONFLICT (content): Merge conflict in a\nAutomatic merge failed", "conflicts"),
            ("", "On branch main\nnothing to commit, working tree clean", "nothing_to_commit"),
            ("xcode-select: note: No developer tools were found, requesting install.", "", "not_installed"),
            ("fatal: something new", "", "failed"),
        ] {
            assert_eq!(failed(stderr, stdout).code(), code, "{stderr}{stdout}");
        }
    }

    #[test]
    fn the_details_name_the_host_the_files_and_the_remotes_reason() {
        let error = failed(
            "fatal: Authentication failed for 'https://me:tok@git.example.com/a.git/'",
            "",
        );
        assert!(error
            .to_string()
            .starts_with("git.example.com did not accept"));
        assert!(!error.detail().unwrap().contains("tok"));
        let error = failed("git@gitlab.example.com: Permission denied (publickey).", "");
        assert!(
            error.to_string().starts_with("gitlab.example.com"),
            "{error}"
        );
        let error = failed(
            "error: Your local changes to the following files would be overwritten by checkout:\n\tapp.php\n\tb c.php\nPlease commit your changes",
            "",
        );
        assert_eq!(error.detail().unwrap(), "app.php\nb c.php");
        let error = failed(
            "remote: error: GH006: Protected branch.\nremote: \n ! [remote rejected] main -> main",
            "",
        );
        assert_eq!(error.detail().unwrap(), "error: GH006: Protected branch.");
    }

    #[test]
    fn advice_for_the_command_line_is_left_out() {
        let error = failed("hint: Use git reset\nfatal: it broke\nhint: more", "");
        assert_eq!(error.to_string(), "it broke");
        assert_eq!(failed("", "").to_string(), "Git stopped with code 1.");
    }
}
