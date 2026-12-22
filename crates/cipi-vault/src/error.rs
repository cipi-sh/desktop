use thiserror::Error;

/// Why the vault could not do something. No variant carries a secret.
#[derive(Debug, Error)]
pub enum VaultError {
    /// The vault is locked: ask for the master password first.
    #[error("The vault is locked.")]
    Locked,
    /// The master password does not open this vault.
    #[error("This is not the master password.")]
    WrongPassword,
    /// The master password is too short to protect anything.
    #[error("Use a master password of at least {min} characters.")]
    WeakPassword {
        /// The fewest characters accepted.
        min: usize,
    },
    /// The key does not fit the file, or the file was changed.
    #[error(
        "The vault could not be decrypted: its file is damaged, or its key is not the right one."
    )]
    Damaged,
    /// The file was written by a newer Cipi.
    #[error("This vault was written by a newer version of Cipi. Update the app to open it.")]
    Newer,
    /// The file is not a vault.
    #[error("This is not a vault that this version of Cipi can read: {0}")]
    Format(String),
    /// No item or project has this id; it says which of the two.
    #[error("This {0} is not in the vault any more.")]
    NotFound(String),
    /// A field the user has to fix; the message says how.
    #[error("{0}")]
    Invalid(String),
    /// The system's secret store refused.
    #[error(transparent)]
    Secrets(#[from] cipi_secrets::SecretError),
    /// The vault's file could not be read or written.
    #[error("The file of the vault could not be read or written: {0}")]
    Io(#[from] std::io::Error),
}
