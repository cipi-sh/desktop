//! Cipi's Git: the user's own `git` run behind [`Runner`], its machine-readable
//! output parsed, and the few guards a deploy platform adds (no force push, no
//! `.env` or secret committed by accident).
//!
//! Running the user's git rather than a library means that hooks, signing, LFS
//! and credentials work as they do in a terminal.
//!
//! Every call is one of two kinds. *Looking* at a repository must be safe even
//! for a folder that came from somewhere else, so nothing its own configuration
//! names is run: no file system monitor, no filters, no external diff, no
//! hooks, no transport. *Acting* on it is the user's decision and runs what the
//! terminal would.

mod actions;
mod branch;
mod compare;
mod config;
mod conflict;
mod diff;
mod error;
mod guard;
mod log;
mod patch;
mod registry;
mod remote;
mod repo;
mod runner;
mod status;

pub use actions::{Action, Outcome, Side};
pub use branch::Branch;
pub use compare::Compare;
pub use conflict::{Block, Choice};
pub use diff::{Change, DiffLine, FileDiff, Hunk, LineKind};
pub use error::GitError;
pub use guard::is_env_file;
pub use log::{Commit, CommitDetail, CommitFile, LogPage, LogQuery, RefKind, RefName};
pub use patch::{Part, Pick};
pub use registry::Registry;
pub use remote::{check_clone_url, folder_name, normalize_remote, redact, Remote};
pub use repo::{
    clone, discover, init, trust, DiffOptions, DiffTarget, Found, Identity, Operation,
    OperationKind, Repo, Snapshot, Stash, Summary,
};
pub use runner::{search_path, Call, Output, Quiet, Runner, SystemGit, Watch};
pub use status::{Conflict, File, Status};

#[cfg(test)]
mod testing;
