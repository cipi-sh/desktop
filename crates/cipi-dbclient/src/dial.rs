use std::io;
use std::net::SocketAddr;
use std::time::Duration;

use async_trait::async_trait;
use tokio::net::TcpStream;

use crate::error::{DbError, Stage};

/// Where to connect to reach a host, and what keeps that way open.
pub struct Endpoint {
    /// The addresses to try, in order. A tunnel has one, on this computer.
    pub addresses: Vec<SocketAddr>,
    /// Held while the client is in use; dropping it closes the way (an SSH
    /// tunnel). `Box::new(())` when there is nothing to keep.
    pub guard: Box<dyn Way>,
}

/// What keeps the way to a host open.
pub trait Way: Send + Sync {
    /// Why the other end was not reached, when that is what happened to the
    /// last connection. Behind a tunnel a client only sees it close.
    fn problem(&self) -> Option<String> {
        None
    }
}

impl Way for () {}

impl Endpoint {
    /// The failure of a connection made here, as it really was: a tunnel with
    /// nothing at its other end looks like a server that hangs up.
    pub(crate) fn explain(&self, error: DbError) -> DbError {
        match self.guard.problem() {
            Some(message) if error.is_lost() => DbError::Connect {
                stage: Stage::Reach,
                message,
                code: "refused".to_owned(),
            },
            _ => error,
        }
    }
}

/// Finds the way to a host. The client asks once, keeps the answer for all its
/// connections, and asks again when it stops working. A dialer over SSH opens
/// its tunnel here and returns its local address with the tunnel as the guard:
/// `host` is then the name as the SSH server sees it. Errors should be
/// [`DbError::Connect`] at [`Stage::Find`].
#[async_trait]
pub trait Dialer: Send + Sync {
    /// The way to `host`:`port`.
    async fn endpoint(&self, host: &str, port: u16) -> Result<Endpoint, DbError>;
}

/// Connects straight to the host.
#[derive(Debug, Clone, Copy, Default)]
pub struct Direct;

#[async_trait]
impl Dialer for Direct {
    async fn endpoint(&self, host: &str, port: u16) -> Result<Endpoint, DbError> {
        let addresses: Vec<SocketAddr> = tokio::net::lookup_host((host, port))
            .await
            .map_err(|e| {
                DbError::connect(Stage::Find, format!("No address found for {host}: {e}"))
            })?
            .collect();
        if addresses.is_empty() {
            return Err(DbError::connect(
                Stage::Find,
                format!("No address found for {host}"),
            ));
        }
        Ok(Endpoint {
            addresses,
            guard: Box::new(()),
        })
    }
}

/// Opens a TCP connection to the first address that answers.
pub(crate) async fn reach(
    addresses: &[SocketAddr],
    shown_as: &str,
    timeout: Duration,
) -> Result<TcpStream, DbError> {
    let mut last = None;
    for address in addresses {
        match tokio::time::timeout(timeout, TcpStream::connect(address)).await {
            Ok(Ok(stream)) => {
                let _ = stream.set_nodelay(true);
                return Ok(stream);
            }
            Ok(Err(e)) => last = Some(reach_error(shown_as, &e)),
            Err(_) => last = Some(timed_out(shown_as, timeout)),
        }
    }
    Err(last
        .unwrap_or_else(|| DbError::connect(Stage::Reach, format!("{shown_as} has no address"))))
}

pub(crate) fn timed_out(shown_as: &str, timeout: Duration) -> DbError {
    DbError::Connect {
        stage: Stage::Reach,
        message: format!(
            "{shown_as} did not answer within {} seconds",
            timeout.as_secs()
        ),
        code: "timeout".to_owned(),
    }
}

pub(crate) fn reach_error(shown_as: &str, error: &io::Error) -> DbError {
    let (message, code) = match error.kind() {
        io::ErrorKind::ConnectionRefused => {
            (format!("{shown_as} refused the connection"), "refused")
        }
        io::ErrorKind::TimedOut => (format!("{shown_as} did not answer"), "timeout"),
        _ => (format!("{shown_as} could not be reached: {error}"), ""),
    };
    DbError::Connect {
        stage: Stage::Reach,
        message,
        code: code.to_owned(),
    }
}
