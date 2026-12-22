//! Cipi's vault: one encrypted file with the user's projects and everything
//! they need to reach them - passwords, API tokens, SSH keys, and SSH and
//! database connections.
//!
//! The contents ([`VaultData`]) are plain data with pure operations on them.
//! [`Vault`] adds the lock and the file: contents are sealed with a random key
//! (XChaCha20-Poly1305), and that key is either in the system's secret store or
//! wrapped by a master password (Argon2id). Every change is written before it
//! is visible, so what is on screen is what is on disk.

mod crypto;
mod error;
mod model;
mod ops;
mod storage;
mod vault;

pub use crypto::{KdfParams, Protection};
pub use error::VaultError;
pub use model::{
    new_id, CustomField, DatabaseConnection, Engine, Environment, Id, Item, ItemData, KnownHost,
    Login, OldPassword, Project, SavedQuery, Secret, Snippet, SshAuth, SshConnection, SshKey,
    TlsMode, Token, VaultData,
};
pub use ops::{ItemDraft, ProjectDraft, ProjectRemoval};
pub use storage::{FileStorage, MemoryStorage, Storage};
pub use vault::{LockReason, Vault, VaultStatus};
