use thiserror::Error;

/// Why the vault could not do something. No variant carries a secret.
#[derive(Debug, Error)]
pub enum VaultError {
    /// The vault is locked: ask for the master password first.
    #[error("the vault is locked")]
    Locked,
    /// The master password does not open this vault.
    #[error("wrong master password")]
    WrongPassword,
    /// The master password is too short to protect anything.
    #[error("use a master password of at least {min} characters")]
    WeakPassword {
        /// The fewest characters accepted.
        min: usize,
    },
    /// The key does not fit the file, or the file was changed.
    #[error(
        "the vault could not be decrypted: its file is damaged or its key is not the right one"
    )]
    Damaged,
    /// The file was written by a newer Cipi.
    #[error("this vault was written by a newer version of Cipi: update the app to open it")]
    Newer,
    /// The file is not a vault.
    #[error("not a vault this version of Cipi can read: {0}")]
    Format(String),
    /// No item, project, query or snippet has this id.
    #[error("not in the vault any more: {0}")]
    NotFound(String),
    /// A field the user has to fix; the message says how.
    #[error("{0}")]
    Invalid(String),
    /// The system's secret store refused.
    #[error(transparent)]
    Secrets(#[from] cipi_secrets::SecretError),
    /// The vault's file could not be read or written.
    #[error("the vault's file: {0}")]
    Io(#[from] std::io::Error),
}
