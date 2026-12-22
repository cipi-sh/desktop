use std::path::Path;

use thiserror::Error;

use crate::hostkey::{HostKey, KnownKey};

/// Why something over SSH did not work. The messages are written for the
/// person who tried, and none carries a secret.
#[derive(Debug, Error)]
#[non_exhaustive]
pub enum SshError {
    /// The host name does not resolve.
    #[error("{host} was not found. Check the name, your network and your VPN.")]
    HostNotFound {
        /// The name looked up.
        host: String,
    },
    /// Nothing listens on the port.
    #[error("{host} refused the connection on port {port}. Is that the port of its SSH server?")]
    Refused {
        /// The host.
        host: String,
        /// The port tried.
        port: u16,
    },
    /// No answer in time.
    #[error("{host} did not answer on port {port} in {seconds} seconds. It may be down, or a firewall is in the way.")]
    TimedOut {
        /// The host.
        host: String,
        /// The port tried.
        port: u16,
        /// How long it was given.
        seconds: u64,
    },
    /// The network says no.
    #[error("{host} can't be reached: {reason}.")]
    Unreachable {
        /// The host.
        host: String,
        /// What the system said.
        reason: String,
    },
    /// Something answered, but it does not speak SSH or not a dialect we know.
    #[error("{host} did not complete the SSH handshake: {reason}.")]
    Handshake {
        /// The host.
        host: String,
        /// What went wrong.
        reason: String,
    },
    /// The host shows a key nobody has accepted yet.
    #[error("The key of {} is not known yet: {}.", .0.host, .0.fingerprint)]
    HostKeyUnknown(Box<HostKey>),
    /// The host shows another key than the one accepted.
    #[error("The key of {} changed: it was {}, now it shows {}.", presented.host, known.fingerprint, presented.fingerprint)]
    HostKeyChanged {
        /// The key it shows.
        presented: Box<HostKey>,
        /// The key accepted before.
        known: Box<KnownKey>,
    },
    /// The key is marked `@revoked` in `known_hosts`.
    #[error("The key of {} is marked as revoked in your known_hosts file.", .0.host)]
    HostKeyRevoked(Box<HostKey>),
    /// The server did not accept who we are.
    #[error("{}", auth_failed(host, username, tried, accepted, detail.as_deref()))]
    AuthFailed {
        /// The host.
        host: String,
        /// The user tried.
        username: String,
        /// What was tried, e.g. `password`.
        tried: Vec<String>,
        /// The methods the server accepts.
        accepted: Vec<String>,
        /// Anything more there is to say.
        detail: Option<String>,
    },
    /// There is no agent to ask.
    #[error("No SSH agent is running and there is no key in ~/.ssh. Sign in with a key of the vault or a password.")]
    NoAgent,
    /// The agent has no keys.
    #[error("The SSH agent has no keys and there is none in ~/.ssh. Add one with ssh-add, or sign in with a key of the vault or a password.")]
    AgentEmpty,
    /// The key needs its passphrase, or got the wrong one.
    #[error("{}", if *wrong { format!("Wrong passphrase for {key}.") } else { format!("{key} needs its passphrase.") })]
    KeyPassphrase {
        /// What the key is called.
        key: String,
        /// Whether one was given.
        wrong: bool,
    },
    /// The key can't be used.
    #[error("{0}")]
    KeyUnreadable(String),
    /// The key's file can't be read.
    #[error("The key file {path} can't be read: {reason}.")]
    KeyFile {
        /// The path.
        path: String,
        /// Why not.
        reason: String,
    },
    /// The server asked something and nobody was there to answer.
    #[error(
        "{host} asks for something only you can give: \"{what}\". Connect to it in a terminal."
    )]
    NeedsAnswer {
        /// The host asking.
        host: String,
        /// What it asked for.
        what: String,
    },
    /// The user gave up.
    #[error("Cancelled.")]
    Cancelled,
    /// A jump host did not let us through.
    #[error("On the way, at {hop}: {source}")]
    Through {
        /// The jump host.
        hop: String,
        /// What happened there.
        source: Box<SshError>,
    },
    /// The jump host can't reach the next one, or the server the tunnel's end.
    #[error("{via} can't open a connection to {host} on port {port}: {reason}.")]
    Forward {
        /// The server asked.
        via: String,
        /// Where it should connect.
        host: String,
        /// On which port.
        port: u16,
        /// What it said.
        reason: String,
    },
    /// The connection is over.
    #[error("The connection is closed: {0}")]
    Closed(String),
    /// The server does not let files through.
    #[error("{host} does not offer SFTP, which the files need.")]
    NoSftp {
        /// The host.
        host: String,
    },
    /// The server could not do something to a file.
    #[error("{message}")]
    File {
        /// The kind of problem.
        problem: FileProblem,
        /// The file on the server.
        path: String,
        /// The sentence for the user.
        message: String,
    },
    /// A file on this computer.
    #[error("{path} on this computer: {reason}.")]
    Local {
        /// The path.
        path: String,
        /// Why not.
        reason: String,
    },
    /// A command on the server failed.
    #[error("The server answered: {0}")]
    Remote(String),
    /// Anything else of the protocol.
    #[error("SSH: {0}")]
    Protocol(String),
}

/// What is wrong with a file on the server.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileProblem {
    /// It is not there.
    NotFound,
    /// The user may not.
    Denied,
    /// There is one already.
    Exists,
    /// It changed on the server since it was read.
    Changed,
    /// The server does not say.
    Failed,
}

/// The names people know the methods by.
fn method_name(method: &str) -> &str {
    match method {
        "publickey" => "a key",
        "password" => "a password",
        "keyboard-interactive" => "a password or code typed in",
        other => other,
    }
}

fn list(names: &[&str]) -> String {
    match names {
        [] => String::new(),
        [one] => (*one).to_owned(),
        [head @ .., last] => format!("{} or {last}", head.join(", ")),
    }
}

fn auth_failed(
    host: &str,
    username: &str,
    tried: &[String],
    accepted: &[String],
    detail: Option<&str>,
) -> String {
    let mut text = format!("{host} did not accept {username}");
    if !tried.is_empty() {
        text.push_str(" with ");
        text.push_str(&tried.join(" and "));
    }
    text.push('.');
    if !accepted.is_empty() {
        let names: Vec<&str> = accepted.iter().map(|m| method_name(m)).collect();
        text.push_str(" It accepts ");
        text.push_str(&list(&names));
        text.push('.');
    }
    if let Some(detail) = detail {
        text.push(' ');
        text.push_str(detail);
    }
    text
}

impl SshError {
    /// A stable name for the kind of failure, for the UI.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::HostNotFound { .. } => "host_not_found",
            Self::Refused { .. } => "refused",
            Self::TimedOut { .. } => "timed_out",
            Self::Unreachable { .. } => "unreachable_host",
            Self::Handshake { .. } => "handshake",
            Self::HostKeyUnknown(_) => "host_key_unknown",
            Self::HostKeyChanged { .. } => "host_key_changed",
            Self::HostKeyRevoked(_) => "host_key_revoked",
            Self::AuthFailed { .. } => "auth_failed",
            Self::NoAgent | Self::AgentEmpty => "agent",
            Self::KeyPassphrase { .. } => "key_passphrase",
            Self::KeyUnreadable(_) | Self::KeyFile { .. } => "key_unreadable",
            Self::NeedsAnswer { .. } => "needs_answer",
            Self::Cancelled => "cancelled",
            Self::Through { source, .. } => source.code(),
            Self::Forward { .. } => "forward",
            Self::Closed(_) => "closed",
            Self::NoSftp { .. } => "no_sftp",
            Self::File { problem, .. } => match problem {
                FileProblem::NotFound => "not_found",
                FileProblem::Denied => "denied",
                FileProblem::Exists => "exists",
                FileProblem::Changed => "changed",
                FileProblem::Failed => "file",
            },
            Self::Local { .. } => "local_file",
            Self::Remote(_) => "remote",
            Self::Protocol(_) => "protocol",
        }
    }

    /// The host key this failure is about, when accepting it would help.
    #[must_use]
    pub fn host_key(&self) -> Option<&HostKey> {
        match self {
            Self::HostKeyUnknown(key) => Some(key),
            Self::HostKeyChanged { presented, .. } => Some(presented),
            _ => None,
        }
    }

    pub(crate) fn local(path: &Path, error: &std::io::Error) -> Self {
        Self::Local {
            path: path.display().to_string(),
            reason: io_reason(error),
        }
    }
}

/// An I/O error as the end of a sentence.
pub(crate) fn io_reason(error: &std::io::Error) -> String {
    use std::io::ErrorKind;
    match error.kind() {
        ErrorKind::NotFound => "it does not exist".to_owned(),
        ErrorKind::PermissionDenied => "permission denied".to_owned(),
        ErrorKind::AlreadyExists => "it already exists".to_owned(),
        ErrorKind::StorageFull => "the disk is full".to_owned(),
        ErrorKind::HostUnreachable => "there is no route to it".to_owned(),
        ErrorKind::NetworkUnreachable | ErrorKind::NetworkDown => {
            "this computer is offline, or has no route to that network".to_owned()
        }
        _ => {
            let text = error.to_string();
            let text = text.split(" (os error").next().unwrap_or(&text);
            let mut chars = text.chars();
            chars.next().map_or_else(String::new, |first| {
                first.to_lowercase().collect::<String>() + chars.as_str()
            })
        }
    }
}

impl From<russh::Error> for SshError {
    fn from(error: russh::Error) -> Self {
        match error {
            russh::Error::Disconnect
            | russh::Error::HUP
            | russh::Error::SendError
            | russh::Error::RecvError => Self::Closed("the server ended it.".to_owned()),
            russh::Error::KeepaliveTimeout | russh::Error::InactivityTimeout => {
                Self::Closed("the server stopped answering.".to_owned())
            }
            russh::Error::IO(e) => Self::Closed(match e.kind() {
                std::io::ErrorKind::UnexpectedEof | std::io::ErrorKind::ConnectionReset => {
                    "the server ended it.".to_owned()
                }
                _ => format!("{}.", io_reason(&e)),
            }),
            russh::Error::NoCommonAlgo { kind, theirs, .. } => Self::Protocol(format!(
                "no {} in common with the server, which offers only {}",
                match kind {
                    russh::AlgorithmKind::Kex => "key exchange",
                    russh::AlgorithmKind::Key => "host key type",
                    russh::AlgorithmKind::Cipher => "cipher",
                    russh::AlgorithmKind::Compression => "compression",
                    russh::AlgorithmKind::Mac => "integrity check",
                },
                theirs.join(", ")
            )),
            other => Self::Protocol(other.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refused_sign_in_names_what_the_server_accepts() {
        let error = SshError::AuthFailed {
            host: "web.example.com".to_owned(),
            username: "deploy".to_owned(),
            tried: vec!["a password".to_owned()],
            accepted: vec!["publickey".to_owned(), "keyboard-interactive".to_owned()],
            detail: None,
        };
        assert_eq!(
            error.to_string(),
            "web.example.com did not accept deploy with a password. \
             It accepts a key or a password or code typed in."
        );
        assert_eq!(error.code(), "auth_failed");
    }

    #[test]
    fn a_failure_on_the_way_keeps_its_code() {
        let error = SshError::Through {
            hop: "bastion".to_owned(),
            source: Box::new(SshError::Refused {
                host: "bastion".to_owned(),
                port: 22,
            }),
        };
        assert_eq!(error.code(), "refused");
        assert!(error.to_string().starts_with("On the way, at bastion: "));
    }

    #[test]
    fn system_errors_read_as_the_end_of_a_sentence() {
        let error = std::io::Error::from_raw_os_error(28);
        assert_eq!(io_reason(&error), "the disk is full");
        let error = std::io::Error::other("Something odd (os error 99)");
        assert_eq!(io_reason(&error), "something odd");
    }
}
