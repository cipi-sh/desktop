//! Cipi's vault: one encrypted file with the user's projects and everything
//! they need to reach them - passwords, API tokens, SSH keys, and SSH and
//! database connections.
//!
//! The contents ([`VaultData`]) are plain data with pure operations on them.
//! [`Vault`] adds the lock and the file: contents are sealed with a random key
//! (XChaCha20-Poly1305), and that key is either in the system's secret store or
//! wrapped by a master password (Argon2id). Every change is written before it
//! is visible, so what is on screen is what is on disk.
//!
//! [`transfer`] is what goes in and out: encrypted backups, other password
//! managers' exports, `~/.ssh/config`.

mod crypto;
mod error;
mod generate;
mod guard;
mod key_text;
mod model;
mod ops;
mod storage;
mod strength;
mod totp;
pub mod transfer;
mod vault;
mod view;

pub use crypto::{KdfParams, Protection};
pub use error::VaultError;
pub use generate::{generate, Generated, Recipe};
pub use guard::{Clipboard, Copies, Watch};
pub use key_text::{key_facts, public_key_facts, KeyFacts};
pub use model::{
    new_id, CodeKey, CustomField, DatabaseConnection, Engine, Environment, Id, Item, ItemData,
    KnownHost, Login, OldPassword, Project, SavedQuery, Secret, Settings, Snippet, SshAuth,
    SshConnection, SshKey, TlsMode, Token, VaultData,
};
pub use ops::{ItemDraft, ProjectDraft, ProjectRemoval};
pub use storage::{save_private, FileStorage, MemoryStorage, Storage};
pub use strength::{strength, Strength};
pub use totp::{Code, Totp};
pub use vault::{LockReason, Vault, VaultStatus};
pub use view::{address, host_of, Field, FieldValue, ItemView, Reference, Summary};
