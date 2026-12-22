//! Cipi's SSH client: terminals, files over SFTP, tunnels, host keys and the
//! user's own keys, in pure Rust. It knows nothing of the app: what to connect
//! to is a [`Target`], which host keys are trusted a [`HostKeys`], and what to
//! show or ask on the way an [`Observer`].
//!
//! ```no_run
//! # async fn demo() -> Result<(), cipi_ssh::SshError> {
//! use std::sync::Arc;
//! use cipi_ssh::{open_tunnel, Auth, KnownHostsFile, Options, Target};
//!
//! let target = Target::new("web.example.com", 22, "deploy", Auth::agent());
//! let keys = Arc::new(KnownHostsFile::of_user());
//! let tunnel = open_tunnel(&target, keys, &Options::default(), "127.0.0.1", 3306).await?;
//! println!("MySQL answers on {}", tunnel.local_addr());
//! # Ok(())
//! # }
//! ```

mod auth;
mod config;
mod connection;
mod error;
mod files;
mod hostkey;
mod install;
mod keys;
mod known_hosts;
mod reach;
mod secret;
mod shell;
mod target;
mod transfer;
mod tunnel;

pub use auth::{agent_keys, AgentKey, Observer, Prompt, Question, Silent, Stage};
pub use config::{ConfigHost, SshConfig};
pub use connection::{connect, Connection, ExecOutput, Options};
pub use error::{FileProblem, SshError};
pub use files::{Entry, Files, Kind, Link, Listing, TextFile, TextRead};
pub use hostkey::{judge, HostKey, HostKeys, KeySource, KnownKey, NoHostKeys, Verdict};
pub use install::{install_public_key, Installed};
pub use keys::{
    describe_public_key, generate_key, import_key, keys_of_user, read_key_file, KeyKind, KeyPair,
    LocalKey,
};
pub use known_hosts::KnownHostsFile;
pub use secret::Secret;
pub use shell::{Shell, ShellEvent, ShellInput, ShellOptions, ShellOutput};
pub use target::{Auth, Target};
pub use transfer::{Conflict, Counters, Snapshot};
pub use tunnel::{open_tunnel, Tunnel};
