//! One signed-in SSH connection, and what can be done on it.

use std::fmt;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use russh::client::{Config, DisconnectReason, Handle, Handler, Msg, Session};
use russh::keys::{Algorithm, PublicKeyOrCertificate};
use russh::{Channel, ChannelMsg, ChannelOpenFailure, Disconnect, Preferred};
use tokio::sync::watch;
use tokio::time::timeout;

use crate::auth::{sign_in, Observer, Stage};
use crate::error::SshError;
use crate::hostkey::{judge, HostKey, HostKeys, KnownKey, Verdict};
use crate::reach::reach;
use crate::target::Target;

/// The longest output [`Connection::exec`] keeps, per stream.
const EXEC_LIMIT: usize = 4 * 1024 * 1024;

/// The timings of a connection.
#[derive(Debug, Clone)]
pub struct Options {
    /// How long a host gets to answer, and then to shake hands.
    pub connect_timeout: Duration,
    /// How long a silent connection waits before asking for a sign of life.
    /// After three without an answer it counts as lost.
    pub keepalive: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            connect_timeout: Duration::from_secs(15),
            keepalive: Duration::from_secs(20),
        }
    }
}

/// The library's side of a connection: it checks the host key before anything
/// else is sent, and notes why the connection ended.
pub(crate) struct Client {
    host: String,
    port: u16,
    known: Vec<KnownKey>,
    observer: Arc<dyn Observer>,
    closed: watch::Sender<Option<String>>,
}

impl Handler for Client {
    type Error = SshError;

    async fn check_server_key(&mut self, key: &PublicKeyOrCertificate) -> Result<bool, SshError> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            return Err(SshError::Protocol(
                "the server showed a certificate, which was not asked for".to_owned(),
            ));
        };
        let shown = HostKey::new(&self.host, self.port, key);
        match judge(&shown, &self.known) {
            Verdict::Trusted(known) => {
                self.observer.stage(Stage::Recognised { key: shown, known });
                Ok(true)
            }
            Verdict::Unknown => Err(SshError::HostKeyUnknown(Box::new(shown))),
            Verdict::Changed(known) => Err(SshError::HostKeyChanged {
                presented: Box::new(shown),
                known: Box::new(known),
            }),
            Verdict::Revoked => Err(SshError::HostKeyRevoked(Box::new(shown))),
        }
    }

    async fn auth_banner(&mut self, banner: &str, _: &mut Session) -> Result<(), SshError> {
        self.observer.stage(Stage::Banner {
            host: self.host.clone(),
            text: banner.to_owned(),
        });
        Ok(())
    }

    async fn disconnected(&mut self, reason: DisconnectReason<SshError>) -> Result<(), SshError> {
        let text = match reason {
            DisconnectReason::ReceivedDisconnect(info) if !info.message.trim().is_empty() => {
                format!("the server said \"{}\".", info.message.trim())
            }
            DisconnectReason::ReceivedDisconnect(_) => "the server ended it.".to_owned(),
            DisconnectReason::Error(SshError::Closed(text)) => text,
            DisconnectReason::Error(e) => e.to_string(),
        };
        self.closed.send_replace(Some(text));
        Ok(())
    }
}

/// A signed-in connection. Cloning it is cheap and shares it: terminals, files
/// and tunnels all run over the one connection, which closes when the last of
/// them is dropped.
#[derive(Clone)]
pub struct Connection(Arc<Inner>);

struct Inner {
    handle: Handle<Client>,
    closed: watch::Receiver<Option<String>>,
    host: String,
    /// The jump host's connection, which must outlive this one.
    _via: Option<Connection>,
}

impl fmt::Debug for Connection {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Connection")
            .field("host", &self.0.host)
            .finish_non_exhaustive()
    }
}

/// What a command said.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExecOutput {
    /// Its exit status; `None` when a signal ended it.
    pub status: Option<u32>,
    /// What it wrote.
    pub stdout: Vec<u8>,
    /// What it wrote as errors.
    pub stderr: Vec<u8>,
}

impl ExecOutput {
    /// Whether it ended well.
    #[must_use]
    pub fn success(&self) -> bool {
        self.status == Some(0)
    }

    /// The output as text, without the last line break.
    #[must_use]
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.stdout).trim_end().to_owned()
    }
}

/// Connects to a server, through its jump hosts if it has any, and signs in.
///
/// A host whose key is not on record ends in [`SshError::HostKeyUnknown`]
/// before anything about the user is sent: show the key, record it, and
/// connect again. By then a different key counts as changed.
pub async fn connect(
    target: &Target,
    keys: Arc<dyn HostKeys>,
    observer: Arc<dyn Observer>,
    options: &Options,
) -> Result<Connection, SshError> {
    let route = target.route();
    let last = route.len();
    let mut via: Option<Connection> = None;
    for (i, hop) in route.into_iter().enumerate() {
        let next = connect_hop(hop, via.take(), &*keys, &observer, options).await;
        via = Some(match next {
            Ok(connection) => connection,
            Err(e) if i + 1 == last || on_its_own(&e) => return Err(e),
            Err(e) => {
                return Err(SshError::Through {
                    hop: hop.host.clone(),
                    source: Box::new(e),
                })
            }
        });
    }
    via.ok_or(SshError::Cancelled)
}

/// Whether an error already says which host it is about, or needs none.
fn on_its_own(error: &SshError) -> bool {
    matches!(
        error,
        SshError::HostKeyUnknown(_)
            | SshError::HostKeyChanged { .. }
            | SshError::HostKeyRevoked(_)
            | SshError::Cancelled
    )
}

async fn connect_hop(
    target: &Target,
    via: Option<Connection>,
    keys: &dyn HostKeys,
    observer: &Arc<dyn Observer>,
    options: &Options,
) -> Result<Connection, SshError> {
    let host = target.host.trim().to_owned();
    let port = target.port;
    observer.stage(Stage::Reaching {
        host: host.clone(),
        port,
        via: via.as_ref().map(|v| v.0.host.clone()),
    });
    let known = keys.known(&host, port);
    let config = Arc::new(Config {
        keepalive_interval: Some(options.keepalive),
        keepalive_max: 3,
        nodelay: true,
        preferred: preferred(&known),
        ..Config::default()
    });
    let (closed_tx, closed) = watch::channel(None);
    let client = Client {
        host: host.clone(),
        port,
        known,
        observer: Arc::clone(observer),
        closed: closed_tx,
    };
    let limit = options.connect_timeout;
    let handshake = async {
        match &via {
            None => {
                let stream = reach(&host, port, limit).await?;
                timeout(limit, russh::client::connect_stream(config, stream, client)).await
            }
            Some(via) => {
                let stream = timeout(limit, via.open_stream(&host, port))
                    .await
                    .map_err(|_| too_slow(&host, port, limit))??;
                timeout(limit, russh::client::connect_stream(config, stream, client)).await
            }
        }
        .map_err(|_| too_slow(&host, port, limit))?
    };
    let mut handle = handshake.await.map_err(|e| match e {
        SshError::Protocol(reason) | SshError::Closed(reason) => SshError::Handshake {
            host: host.clone(),
            reason: reason.trim_end_matches('.').to_owned(),
        },
        other => other,
    })?;
    sign_in(&mut handle, target, &**observer).await?;
    observer.stage(Stage::SignedIn { host: host.clone() });
    tracing::debug!(host = %host, port, "ssh connection signed in");
    Ok(Connection(Arc::new(Inner {
        handle,
        closed,
        host,
        _via: via,
    })))
}

fn too_slow(host: &str, port: u16, limit: Duration) -> SshError {
    SshError::TimedOut {
        host: host.to_owned(),
        port,
        seconds: limit.as_secs(),
    }
}

/// The library's defaults, asking first for the key types on record: a server
/// has several, and one we know proves more than one we do not.
fn preferred(known: &[KnownKey]) -> Preferred {
    let mut preferred = Preferred::DEFAULT;
    let recorded = |a: &Algorithm| {
        let name = if a.clone().is_rsa() {
            "ssh-rsa".to_owned()
        } else {
            a.to_string()
        };
        known.iter().any(|k| !k.revoked && k.algorithm == name)
    };
    let mut order = preferred.key.to_vec();
    order.sort_by_key(|a| !recorded(a));
    preferred.key = order.into();
    preferred
}

impl Connection {
    /// The host it leads to.
    #[must_use]
    pub fn host(&self) -> &str {
        &self.0.host
    }

    /// Whether it has ended.
    #[must_use]
    pub fn is_closed(&self) -> bool {
        self.0.handle.is_closed()
    }

    /// Waits for the end of the connection and says why it ended.
    pub async fn closed(&self) -> String {
        let mut closed = self.0.closed.clone();
        let reason = closed
            .wait_for(Option::is_some)
            .await
            .ok()
            .and_then(|r| r.clone());
        reason.unwrap_or_else(|| "it was closed.".to_owned())
    }

    /// Why it ended, once it has; waits a moment for the reason to arrive.
    pub(crate) async fn why_closed(&self) -> SshError {
        let reason = timeout(Duration::from_secs(1), self.closed()).await;
        SshError::Closed(reason.unwrap_or_else(|_| "the server ended it.".to_owned()))
    }

    /// Says goodbye and ends it, with everything that runs over it.
    pub async fn close(&self) {
        let _ = self
            .0
            .handle
            .disconnect(Disconnect::ByApplication, "", "en")
            .await;
    }

    pub(crate) async fn session_channel(&self) -> Result<Channel<Msg>, SshError> {
        match self.0.handle.channel_open_session().await {
            Ok(channel) => Ok(channel),
            Err(russh::Error::ChannelOpenFailure(failure)) => Err(SshError::Remote(format!(
                "it opens no more sessions on this connection ({}).",
                refusal(&failure)
            ))),
            Err(_) => Err(self.why_closed().await),
        }
    }

    pub(crate) async fn forward_channel(
        &self,
        host: &str,
        port: u16,
        from: (String, u16),
    ) -> Result<Channel<Msg>, SshError> {
        let opened = self
            .0
            .handle
            .channel_open_direct_tcpip(host, u32::from(port), from.0, u32::from(from.1))
            .await;
        match opened {
            Ok(channel) => Ok(channel),
            Err(russh::Error::ChannelOpenFailure(failure)) => Err(SshError::Forward {
                via: self.0.host.clone(),
                host: host.to_owned(),
                port,
                reason: refusal(&failure),
            }),
            Err(_) => Err(self.why_closed().await),
        }
    }

    async fn open_stream(
        &self,
        host: &str,
        port: u16,
    ) -> Result<russh::ChannelStream<Msg>, SshError> {
        let channel = self
            .forward_channel(host, port, ("127.0.0.1".to_owned(), 0))
            .await?;
        Ok(channel.into_stream())
    }

    /// Runs a command without a terminal, giving it `stdin`.
    pub async fn exec(&self, command: &str, stdin: &[u8]) -> Result<ExecOutput, SshError> {
        let mut channel = self.session_channel().await?;
        channel.exec(true, command).await?;
        if !stdin.is_empty() {
            channel.data_bytes(Bytes::copy_from_slice(stdin)).await?;
        }
        channel.eof().await?;
        let mut output = ExecOutput::default();
        let mut finished = false;
        while let Some(message) = channel.wait().await {
            match message {
                ChannelMsg::Data { data } => keep(&mut output.stdout, &data),
                ChannelMsg::ExtendedData { data, .. } => keep(&mut output.stderr, &data),
                ChannelMsg::ExitStatus { exit_status } => {
                    output.status = Some(exit_status);
                    finished = true;
                }
                ChannelMsg::ExitSignal { .. } => finished = true,
                ChannelMsg::Failure => {
                    return Err(SshError::Remote("it does not run commands.".to_owned()));
                }
                _ => {}
            }
        }
        if !finished && self.is_closed() {
            return Err(self.why_closed().await);
        }
        Ok(output)
    }
}

fn keep(buffer: &mut Vec<u8>, data: &[u8]) {
    let room = EXEC_LIMIT.saturating_sub(buffer.len());
    buffer.extend(data.iter().take(room));
}

fn refusal(failure: &ChannelOpenFailure) -> String {
    match failure {
        ChannelOpenFailure::AdministrativelyProhibited => "its settings do not allow it".to_owned(),
        ChannelOpenFailure::ConnectFailed => "nothing answers there".to_owned(),
        ChannelOpenFailure::UnknownChannelType => "it does not support that".to_owned(),
        ChannelOpenFailure::ResourceShortage => "it is out of resources".to_owned(),
        ChannelOpenFailure::Other { reason, .. } => reason.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hostkey::KeySource;

    fn on_record(algorithm: &str) -> KnownKey {
        KnownKey {
            algorithm: algorithm.to_owned(),
            fingerprint: "SHA256:x".to_owned(),
            revoked: false,
            source: KeySource::Cipi,
        }
    }

    #[test]
    fn the_key_types_on_record_are_asked_for_first() {
        let first = |known: &[KnownKey]| preferred(known).key.first().map(ToString::to_string);
        assert_eq!(first(&[]).as_deref(), Some("ssh-ed25519"));
        assert_eq!(
            first(&[on_record("ecdsa-sha2-nistp384")]).as_deref(),
            Some("ecdsa-sha2-nistp384")
        );
        assert_eq!(
            first(&[on_record("ssh-rsa")]).as_deref(),
            Some("rsa-sha2-512")
        );
        assert_eq!(
            preferred(&[on_record("ssh-rsa")]).key.len(),
            Preferred::DEFAULT.key.len()
        );
    }
}
