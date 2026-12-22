//! Local port forwarding: a port of this computer that leads to a port only
//! the server can reach.

use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex, PoisonError};

use tokio::net::{TcpListener, TcpStream};
use tokio::task::{JoinHandle, JoinSet};

use crate::auth::{Observer, Silent};
use crate::connection::{connect, Connection, Options};
use crate::error::{io_reason, SshError};
use crate::hostkey::HostKeys;
use crate::target::Target;

/// A port of this computer that leads through a server. Any number of
/// connections share the one SSH connection. Dropping it closes the port and
/// every connection through it.
#[derive(Debug)]
pub struct Tunnel {
    address: SocketAddr,
    connection: Connection,
    task: JoinHandle<()>,
    problem: Arc<Mutex<Option<String>>>,
}

impl Drop for Tunnel {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl Tunnel {
    /// Where it listens, on `127.0.0.1`.
    #[must_use]
    pub fn local_addr(&self) -> SocketAddr {
        self.address
    }

    /// The SSH connection it runs over.
    #[must_use]
    pub fn connection(&self) -> &Connection {
        &self.connection
    }

    /// Whether the SSH connection has ended, which ends the tunnel.
    #[must_use]
    pub fn is_closed(&self) -> bool {
        self.connection.is_closed()
    }

    /// Waits for the end of the SSH connection and says why it ended.
    pub async fn closed(&self) -> String {
        self.connection.closed().await
    }

    /// Why the server failed to reach the other end, when that is how the last
    /// connection went. A client of the tunnel only sees its connection close;
    /// by then this says what happened.
    #[must_use]
    pub fn last_problem(&self) -> Option<String> {
        self.problem
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }
}

/// Connects to `target` and opens a tunnel through it to `remote_host`, as the
/// server sees it, on a free local port. For connections that ask the user
/// something on the way, use [`connect`] and [`Connection::tunnel`].
pub async fn open_tunnel(
    target: &Target,
    keys: Arc<dyn HostKeys>,
    options: &Options,
    remote_host: &str,
    remote_port: u16,
) -> Result<Tunnel, SshError> {
    let silent: Arc<dyn Observer> = Arc::new(Silent);
    connect(target, keys, silent, options)
        .await?
        .tunnel(remote_host, remote_port)
        .await
}

impl Connection {
    /// Opens a tunnel over this connection, on a free local port.
    pub async fn tunnel(&self, remote_host: &str, remote_port: u16) -> Result<Tunnel, SshError> {
        self.forward(0, remote_host, remote_port).await
    }

    /// Opens a tunnel over this connection on a local port of choice.
    pub async fn forward(
        &self,
        local_port: u16,
        remote_host: &str,
        remote_port: u16,
    ) -> Result<Tunnel, SshError> {
        let failed = |e: std::io::Error| SshError::Local {
            path: format!("Port {local_port}"),
            reason: match e.kind() {
                std::io::ErrorKind::AddrInUse => "something else is using it".to_owned(),
                _ => io_reason(&e),
            },
        };
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, local_port))
            .await
            .map_err(failed)?;
        let address = listener.local_addr().map_err(failed)?;
        let problem = Arc::new(Mutex::new(None));
        let task = tokio::spawn(serve(
            listener,
            self.clone(),
            remote_host.to_owned(),
            remote_port,
            Arc::clone(&problem),
        ));
        Ok(Tunnel {
            address,
            connection: self.clone(),
            task,
            problem,
        })
    }
}

/// Takes connections until the SSH one ends. The set aborts them all when this
/// future is dropped.
async fn serve(
    listener: TcpListener,
    connection: Connection,
    host: String,
    port: u16,
    problem: Arc<Mutex<Option<String>>>,
) {
    let mut open = JoinSet::new();
    loop {
        tokio::select! {
            accepted = listener.accept() => {
                let Ok((stream, from)) = accepted else { continue };
                let (connection, host) = (connection.clone(), host.clone());
                let problem = Arc::clone(&problem);
                open.spawn(async move {
                    carry(stream, from, &connection, &host, port, &problem).await;
                });
            }
            Some(_) = open.join_next(), if !open.is_empty() => {}
            _ = connection.closed() => return,
        }
    }
}

/// Carries one connection to its end. The problem is written down before the
/// stream closes, so whoever sees it close can read why.
async fn carry(
    mut stream: TcpStream,
    from: SocketAddr,
    connection: &Connection,
    host: &str,
    port: u16,
    problem: &Mutex<Option<String>>,
) {
    let _ = stream.set_nodelay(true);
    let opened = connection
        .forward_channel(host, port, (from.ip().to_string(), from.port()))
        .await;
    *problem.lock().unwrap_or_else(PoisonError::into_inner) =
        opened.as_ref().err().map(ToString::to_string);
    match opened {
        Ok(channel) => {
            let mut remote = channel.into_stream();
            let _ = tokio::io::copy_bidirectional(&mut stream, &mut remote).await;
        }
        Err(e) => tracing::debug!(error = %e, "tunnel connection failed"),
    }
}
