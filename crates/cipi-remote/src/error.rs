use std::collections::BTreeMap;

use serde::Serialize;
use thiserror::Error;

/// What went wrong, for the UI to pick its advice by.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    /// No connection: the name does not resolve, nothing listens, no network.
    Unreachable,
    /// The server's certificate is not one to trust.
    Tls,
    /// The server took too long.
    Timeout,
    /// The token is wrong, expired or revoked.
    Unauthorized,
    /// The token lacks an ability, or the server refuses this action.
    Forbidden,
    /// The API only answers to addresses on its list, and this is not one.
    IpNotAllowed,
    /// There is no such thing on the server.
    NotFound,
    /// The server is in a state that does not allow this now.
    Conflict,
    /// Something typed is not valid; `errors` says which field.
    Invalid,
    /// The server's Cipi is older than this feature needs.
    NeedsNewerCipi,
    /// Too many calls in a short time.
    RateLimited,
    /// What answered is not Cipi's API.
    NotCipi,
    /// The server failed.
    Server,
    /// The user stopped it.
    Cancelled,
    /// A file or the secret store of this computer.
    Local,
}

/// A call that did not work, with the server's own words when it had any.
/// Never carries a token. The webview gets it as
/// `{ code, message, status, errors }`.
#[derive(Debug, Clone, PartialEq, Eq, Error, Serialize)]
#[error("{message}")]
pub struct RemoteError {
    /// The kind of failure.
    #[serde(rename = "code")]
    pub kind: ErrorKind,
    /// What to tell the user.
    pub message: String,
    /// The HTTP status, when the server answered.
    pub status: Option<u16>,
    /// What is wrong field by field, in the shape of the API's validation
    /// errors.
    pub errors: BTreeMap<String, Vec<String>>,
}

impl RemoteError {
    /// An error with a message only.
    pub fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            status: None,
            errors: BTreeMap::new(),
        }
    }

    /// Something typed in `field` is not valid.
    pub fn invalid(field: &str, message: impl Into<String>) -> Self {
        let message = message.into();
        Self {
            errors: BTreeMap::from([(field.to_owned(), vec![message.clone()])]),
            ..Self::new(ErrorKind::Invalid, message)
        }
    }

    /// The connection itself is in doubt, so the server's square turns red:
    /// it was not reached, refused the token, or failed.
    #[must_use]
    pub fn breaks_connection(&self) -> bool {
        matches!(
            self.kind,
            ErrorKind::Unreachable
                | ErrorKind::Tls
                | ErrorKind::Timeout
                | ErrorKind::Unauthorized
                | ErrorKind::IpNotAllowed
                | ErrorKind::NotCipi
                | ErrorKind::Server
        )
    }
}

impl From<cipi_secrets::SecretError> for RemoteError {
    fn from(error: cipi_secrets::SecretError) -> Self {
        Self::new(ErrorKind::Local, error.to_string())
    }
}
