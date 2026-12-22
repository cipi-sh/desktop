use cipi_secrets::SecretError;

/// Why the connectors did not do what they were asked. The text is for the
/// user, and never holds a credential.
#[derive(Debug, thiserror::Error)]
pub enum ConnectorsError {
    /// The package is not in this build.
    #[error("The connectors are not part of this build of Cipi.")]
    NotBundled,
    /// No PHP that is new enough is installed.
    #[error("The connectors run on PHP 8.3 or newer. Install it to use them.")]
    NoPhp,
    /// PHP did not start, or gave up at once.
    #[error("The connectors did not start. {0}")]
    Start(String),
    /// The host ended while it was working on something that may not be done
    /// twice.
    #[error("The connectors stopped while this was running. Look at the list before you try again: it may have been done.")]
    Interrupted,
    /// The host ended again and again.
    #[error("The connectors stopped answering. {0}")]
    Stopped(String),
    /// The provider took too long.
    #[error("There was no answer in time. The provider may be slow now: try again in a moment.")]
    TimedOut,
    /// What the provider answered.
    #[error("{0}")]
    Provider(String),
    /// What the connector refused before it asked the provider.
    #[error("{0}")]
    Refused(String),
    /// Something the connector did not expect.
    #[error("{0}")]
    Unexpected(String),
    /// There is no such account.
    #[error("This account is not in the list any more.")]
    NoAccount,
    /// The secret store has nothing for the account.
    #[error("The credentials of this account are gone from this computer. Edit the account to enter them again.")]
    NoCredentials,
    /// An account needs a name.
    #[error("Give the account a name.")]
    NoName,
    /// The secret store did not answer.
    #[error(transparent)]
    Secret(#[from] SecretError),
    /// The list of accounts could not be read or written.
    #[error("The list of accounts could not be read or saved: {0}")]
    Io(#[from] std::io::Error),
}

impl ConnectorsError {
    /// A stable name for the UI.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::NotBundled => "not_bundled",
            Self::NoPhp => "no_php",
            Self::Start(_) | Self::Stopped(_) => "stopped",
            Self::Interrupted => "interrupted",
            Self::TimedOut => "timed_out",
            Self::Provider(_) => "provider",
            Self::Refused(_) => "refused",
            Self::Unexpected(_) => "unexpected",
            Self::NoAccount => "no_account",
            Self::NoCredentials => "no_credentials",
            Self::NoName => "no_name",
            Self::Secret(_) => "secret",
            Self::Io(_) => "io",
        }
    }
}
