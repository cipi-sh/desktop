/// Why a check could not be made. The message is for the person who asked.
#[derive(Debug, thiserror::Error)]
pub enum CheckError {
    /// The address, or something else that was typed, is not one.
    #[error("{0}")]
    Invalid(String),
    /// Nothing answered, or not in time.
    #[error("{0}")]
    Unreachable(String),
    /// The certificate is not one a browser would accept.
    #[error("{0}")]
    Certificate(String),
    /// Something on this computer went wrong.
    #[error("{0}")]
    Local(String),
}

impl CheckError {
    /// A word for the kind, which the interface can tell apart.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Invalid(_) => "invalid",
            Self::Unreachable(_) => "unreachable_host",
            Self::Certificate(_) => "certificate",
            Self::Local(_) => "internal",
        }
    }
}

/// The whole of an HTTP error, with its causes: the first one alone only says
/// "error sending request".
fn reason(error: &reqwest::Error) -> String {
    let mut out = String::new();
    let mut cause: Option<&dyn std::error::Error> = std::error::Error::source(error);
    while let Some(e) = cause {
        out = e.to_string();
        cause = e.source();
    }
    if out.is_empty() {
        error.to_string()
    } else {
        out
    }
}

/// Puts a failed request in words, by what went wrong.
pub(crate) fn explain(error: &reqwest::Error, host: &str) -> CheckError {
    let why = reason(error);
    let lower = why.to_lowercase();
    if lower.contains("certificate") {
        let say = if lower.contains("expired") {
            "has expired"
        } else if lower.contains("not valid for name") || lower.contains("notvalidforname") {
            "is for another name"
        } else if lower.contains("unknownissuer") || lower.contains("unknown issuer") {
            "is signed by an authority this computer does not know"
        } else {
            return CheckError::Certificate(format!("The certificate of {host} is refused: {why}"));
        };
        return CheckError::Certificate(format!("The certificate of {host} {say}."));
    }
    if error.is_timeout() {
        return CheckError::Unreachable(format!("{host} did not answer in time."));
    }
    if lower.contains("dns") || lower.contains("lookup") || lower.contains("name or service") {
        return CheckError::Unreachable(format!("There is no address for {host}."));
    }
    if lower.contains("refused") {
        return CheckError::Unreachable(format!("{host} refuses the connection."));
    }
    CheckError::Unreachable(format!("{host} did not answer: {why}"))
}
