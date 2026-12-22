use thiserror::Error;

/// Why a secret could not be read or written. No variant carries the secret.
#[derive(Debug, Error)]
pub enum SecretError {
    /// The service or account has characters a store may not keep.
    #[error("{service:?}/{account:?} cannot name a secret: use letters, digits, dots, dashes and underscores.")]
    InvalidName {
        /// The service asked for.
        service: String,
        /// The account asked for.
        account: String,
    },
    /// The secret is empty or spans more than one line.
    #[error("A secret must be one line of text.")]
    NotOneLine,
    /// The Keychain or the Secret Service refused.
    #[error("The keyring of the system refused: {0}")]
    Store(String),
    /// The fallback file could not be read or written.
    #[error("The file with the secrets could not be read or written: {0}")]
    Io(#[from] std::io::Error),
}
