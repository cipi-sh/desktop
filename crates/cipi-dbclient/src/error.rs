use std::time::Duration;

use serde::Serialize;

/// How far a connection got. The order is the order things happen in, so
/// everything before the stage that failed worked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    /// Opening the way there: the SSH tunnel, or the name to an address.
    Find,
    /// Reaching the port, or the file.
    Reach,
    /// Agreeing on TLS.
    Encrypt,
    /// Signing in.
    SignIn,
    /// Opening the database.
    Database,
}

/// What a server said about a statement it refused.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
pub struct ServerError {
    /// Its message, untouched.
    pub message: String,
    /// Its code: an SQLSTATE, a `MySQL` error number, an `SQLite` result code.
    pub code: String,
    /// Where in the statement, in characters from 1.
    pub position: Option<u32>,
    /// More about it (`PostgreSQL`).
    pub detail: Option<String>,
    /// What to try (`PostgreSQL`).
    pub hint: Option<String>,
}

/// Everything that can go wrong here. Messages are meant to be read by the
/// user, and never hold a password.
#[derive(Debug, thiserror::Error)]
pub enum DbError {
    /// The connection did not open.
    #[error("{message}")]
    Connect {
        /// Where it stopped.
        stage: Stage,
        /// What happened.
        message: String,
        /// The server's or the system's code, if any.
        code: String,
    },
    /// The server refused a statement.
    #[error("{}", .0.message)]
    Server(Box<ServerError>),
    /// The connection is read-only and the statement is not.
    #[error("This connection is read-only, and {0}")]
    ReadOnly(String),
    /// The user stopped it.
    #[error("Stopped.")]
    Cancelled,
    /// It ran for longer than allowed, and was stopped on the server.
    #[error("Stopped after {} seconds, the limit of this connection.", .0.as_secs())]
    Timeout(Duration),
    /// The connection went away.
    #[error("The connection was lost: {0}")]
    Lost(String),
    /// The request makes no sense.
    #[error("{0}")]
    Invalid(String),
    /// This engine cannot do that.
    #[error("{0}")]
    Unsupported(String),
    /// A file could not be read or written.
    #[error("{path}: {message}")]
    File {
        /// The file.
        path: String,
        /// What happened.
        message: String,
    },
    /// An import stopped at a statement.
    #[error("Line {line}: {cause}")]
    Import {
        /// The line the statement starts at.
        line: u64,
        /// The start of the statement.
        statement: String,
        /// Why.
        cause: Box<DbError>,
    },
}

impl DbError {
    /// A stable word for the UI.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::Connect { .. } => "connect",
            Self::Server(_) => "server",
            Self::ReadOnly(_) => "read_only",
            Self::Cancelled => "cancelled",
            Self::Timeout(_) => "timeout",
            Self::Lost(_) => "lost",
            Self::Invalid(_) => "invalid",
            Self::Unsupported(_) => "unsupported",
            Self::File { .. } => "file",
            Self::Import { .. } => "import",
        }
    }

    pub(crate) fn connect(stage: Stage, message: impl Into<String>) -> Self {
        Self::Connect {
            stage,
            message: message.into(),
            code: String::new(),
        }
    }

    pub(crate) fn invalid(message: impl Into<String>) -> Self {
        Self::Invalid(message.into())
    }

    pub(crate) fn file(path: &std::path::Path, error: &std::io::Error) -> Self {
        Self::File {
            path: path.display().to_string(),
            message: error.to_string(),
        }
    }

    /// Whether the connection it happened on is of no more use.
    #[must_use]
    pub fn is_lost(&self) -> bool {
        match self {
            Self::Lost(_) | Self::Connect { .. } => true,
            Self::Import { cause, .. } => cause.is_lost(),
            _ => false,
        }
    }

    /// The code of a failure that ends once the user opens the SSH server on
    /// the way, to look at its key or to answer it. A [`crate::Dialer`] reports
    /// these codes as they are.
    #[must_use]
    pub fn ssh_code(&self) -> Option<&str> {
        match self {
            Self::Connect { code, .. }
                if matches!(
                    code.as_str(),
                    "host_key_unknown" | "host_key_changed" | "needs_answer"
                ) =>
            {
                Some(code)
            }
            _ => None,
        }
    }

    /// What the user can try, for the failures that have a usual cause.
    #[must_use]
    pub fn advice(&self, through_ssh: bool) -> Option<&'static str> {
        let Self::Connect { stage, code, .. } = self else {
            return None;
        };
        match (stage, code.as_str()) {
            (Stage::Find, "needs_answer") => Some("Leave it open and come back: the database goes through that same connection."),
            (Stage::Find, _) if self.ssh_code().is_some() => None,
            (Stage::Find, _) if through_ssh => Some("Open the SSH connection on its own first: once that works, the database can go through it."),
            (Stage::Find, _) => Some("Check the host for a typo. A name that only the server knows needs an SSH tunnel."),
            (Stage::Reach, "refused") if through_ssh => Some("The SSH server was reached, but nothing answered there. The host is the one the server sees: usually 127.0.0.1."),
            (Stage::Reach, "refused") => Some("Nothing listens on that port, or it only listens locally. Check the port, or go through SSH."),
            (Stage::Reach, "timeout") => Some("A firewall is probably in the way. Databases are rarely open to the internet: go through SSH, or allow your address."),
            (Stage::Encrypt, "certificate") => Some("The server's certificate is not from an authority this computer trusts, or it is for another name. Through an SSH tunnel you can turn TLS off."),
            (Stage::Encrypt, "no_tls") => Some("This server does not offer TLS. Choose \"If available\", or go through SSH."),
            (Stage::SignIn, _) => Some("Check the username and the password. A server can also refuse a user by the address they come from."),
            (Stage::Database, _) => Some("The credentials are right. Check the database's name, or leave it empty to choose one after connecting."),
            _ => None,
        }
    }
}
