//! A small SSH server to connect to, and the client's side of a test.

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use cipi_ssh::{
    connect, generate_key, Auth as Signin, Connection, HostKeys, KeyKind, KeyPair, KeySource,
    KnownKey, Observer, Options, Question, Secret, Silent, SshError, Stage, Target,
};
use futures_util::future::BoxFuture;
use russh::keys::{PrivateKey, PublicKey};
use russh::server::{
    run_stream, Auth, ChannelOpenHandle, Config, Handler, Msg, Response, Session, VerifiedPublicKey,
};
use russh::{Channel, ChannelId, MethodKind, MethodSet, Pty};
use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream};
use tokio::process::Command;

use crate::disk::Disk;

pub const USER: &str = "deploy";
pub const PASSWORD: &str = "correct horse";
pub const CODE: &str = "123456";

/// What a server accepts and how it behaves.
#[derive(Clone)]
pub struct Rules {
    pub methods: Vec<MethodKind>,
    pub keys: Vec<String>,
    /// Asks for a code after the first factor.
    pub code: bool,
    pub forwards: bool,
    pub sftp: bool,
    pub banner: Option<String>,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            methods: vec![
                MethodKind::PublicKey,
                MethodKind::Password,
                MethodKind::KeyboardInteractive,
            ],
            keys: Vec::new(),
            code: false,
            forwards: true,
            sftp: true,
            banner: None,
        }
    }
}

pub struct Server {
    pub port: u16,
    pub home: tempfile::TempDir,
    pub key: KeyPair,
    /// How many SSH connections it got.
    pub connections: Arc<AtomicUsize>,
    live: Arc<Mutex<Vec<russh::server::Handle>>>,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl Server {
    pub async fn start(rules: Rules) -> Self {
        let key = generate_key(KeyKind::Ed25519, "host", &Secret::default()).unwrap();
        let config = Arc::new(Config {
            keys: vec![PrivateKey::from_openssh(key.private_key.expose()).unwrap()],
            methods: MethodSet::from(rules.methods.as_slice()),
            auth_rejection_time: Duration::from_millis(10),
            auth_rejection_time_initial: Some(Duration::ZERO),
            max_auth_attempts: 4,
            ..Config::default()
        });
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let home = tempfile::tempdir().unwrap();
        let connections = Arc::new(AtomicUsize::new(0));
        let live = Arc::new(Mutex::new(Vec::new()));
        let task = tokio::spawn({
            let (home, connections, live) = (
                home.path().canonicalize().unwrap(),
                Arc::clone(&connections),
                Arc::clone(&live),
            );
            async move {
                loop {
                    let (stream, _) = listener.accept().await.unwrap();
                    connections.fetch_add(1, Ordering::SeqCst);
                    let guest = Guest {
                        rules: rules.clone(),
                        home: home.clone(),
                        channels: HashMap::new(),
                        terminals: HashMap::new(),
                    };
                    if let Ok(session) = run_stream(Arc::clone(&config), stream, guest).await {
                        live.lock().unwrap().push(session.handle());
                        tokio::spawn(session);
                    }
                }
            }
        });
        Self {
            port,
            home,
            key,
            connections,
            live,
            task,
        }
    }

    pub fn target(&self, auth: Signin) -> Target {
        Target::new("127.0.0.1", self.port, USER, auth)
    }

    /// The record of this server's key.
    pub fn known(&self) -> Book {
        Book(vec![(self.port, known(&self.key))])
    }

    /// Connects with the right password.
    pub async fn connect(&self) -> Connection {
        connect(
            &self.target(Signin::Password(PASSWORD.into())),
            Arc::new(self.known()),
            Arc::new(Silent),
            &options(),
        )
        .await
        .unwrap()
    }

    /// Ends every connection from the server's side.
    pub async fn hang_up(&self, words: &str) {
        let live: Vec<_> = self.live.lock().unwrap().drain(..).collect();
        for handle in live {
            let _ = handle
                .disconnect(
                    russh::Disconnect::ByApplication,
                    words.to_owned(),
                    "en".to_owned(),
                )
                .await;
        }
    }
}

pub fn options() -> Options {
    Options {
        connect_timeout: Duration::from_secs(5),
        ..Options::default()
    }
}

pub fn known(key: &KeyPair) -> KnownKey {
    KnownKey {
        algorithm: key.algorithm.clone(),
        fingerprint: key.fingerprint.clone(),
        revoked: false,
        source: KeySource::Cipi,
    }
}

/// Host keys on record, by port, since every test server is this computer.
pub struct Book(pub Vec<(u16, KnownKey)>);

impl HostKeys for Book {
    fn known(&self, _: &str, port: u16) -> Vec<KnownKey> {
        self.0
            .iter()
            .filter(|(p, _)| *p == port)
            .map(|(_, k)| k.clone())
            .collect()
    }
}

/// A user who answers from a list, and remembers what happened.
#[derive(Default)]
pub struct User {
    pub answers: Mutex<Vec<&'static str>>,
    pub asked: Mutex<Vec<Question>>,
    pub stages: Mutex<Vec<Stage>>,
}

impl User {
    pub fn saying(answers: &[&'static str]) -> Arc<Self> {
        Arc::new(Self {
            answers: Mutex::new(answers.iter().rev().copied().collect()),
            ..Self::default()
        })
    }

    pub fn labels(&self) -> Vec<String> {
        let asked = self.asked.lock().unwrap();
        asked.iter().map(|q| q.prompts[0].label.clone()).collect()
    }
}

impl Observer for User {
    fn stage(&self, stage: Stage) {
        self.stages.lock().unwrap().push(stage);
    }

    fn ask(&self, question: Question) -> BoxFuture<'_, Result<Vec<Secret>, SshError>> {
        self.asked.lock().unwrap().push(question);
        let answer = self.answers.lock().unwrap().pop();
        Box::pin(async move { answer.map(|a| vec![a.into()]).ok_or(SshError::Cancelled) })
    }

    fn can_ask(&self) -> bool {
        true
    }
}

struct Guest {
    rules: Rules,
    home: PathBuf,
    channels: HashMap<ChannelId, Channel<Msg>>,
    /// The size of each terminal.
    terminals: HashMap<ChannelId, (u32, u32)>,
}

impl Guest {
    /// As OpenSSH does: a method that failed can be tried again.
    fn refuse(&self) -> Auth {
        Auth::Reject {
            proceed_with_methods: Some(MethodSet::from(self.rules.methods.as_slice())),
            partial_success: false,
        }
    }

    fn first_factor(&self, right: bool) -> Auth {
        if !right {
            return self.refuse();
        }
        if self.rules.code {
            return Auth::Reject {
                proceed_with_methods: Some(MethodSet::from(
                    [MethodKind::KeyboardInteractive].as_slice(),
                )),
                partial_success: true,
            };
        }
        Auth::Accept
    }

    /// Runs a command in the user's home, without a terminal.
    async fn run(channel: Channel<Msg>, command: String, home: PathBuf) {
        let mut child = Command::new("sh")
            .args(["-c", &command])
            .current_dir(&home)
            .env("HOME", &home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let (mut read, write) = channel.split();
        let mut stdin = child.stdin.take().unwrap();
        tokio::spawn(async move {
            while let Some(message) = read.wait().await {
                match message {
                    russh::ChannelMsg::Data { data } => {
                        let _ = stdin.write_all(&data).await;
                    }
                    russh::ChannelMsg::Eof => break,
                    _ => {}
                }
            }
        });
        let done = child.wait_with_output().await.unwrap();
        let _ = write.data_bytes(done.stdout).await;
        let _ = write.extended_data_bytes(1, done.stderr).await;
        let status = u32::try_from(done.status.code().unwrap_or(255)).unwrap();
        let _ = write.exit_status(status).await;
        let _ = write.eof().await;
        let _ = write.close().await;
    }
}

impl Handler for Guest {
    type Error = russh::Error;

    async fn authentication_banner(&mut self) -> Result<Option<String>, russh::Error> {
        Ok(self.rules.banner.clone())
    }

    async fn auth_password(&mut self, user: &str, password: &str) -> Result<Auth, russh::Error> {
        Ok(self.first_factor(user == USER && password == PASSWORD))
    }

    async fn auth_publickey(
        &mut self,
        user: &str,
        key: VerifiedPublicKey<'_>,
    ) -> Result<Auth, russh::Error> {
        let allowed = self.rules.keys.iter().any(|line| {
            PublicKey::from_openssh(line).unwrap().key_data() == key.public_key.key_data()
        });
        Ok(self.first_factor(user == USER && allowed))
    }

    async fn auth_keyboard_interactive<'a>(
        &'a mut self,
        _: &str,
        _: &str,
        response: Option<Response<'a>>,
    ) -> Result<Auth, russh::Error> {
        let (prompt, right) = if self.rules.code {
            ("Verification code: ", CODE)
        } else {
            ("Password: ", PASSWORD)
        };
        let Some(mut answers) = response else {
            return Ok(Auth::Partial {
                name: "".into(),
                instructions: "".into(),
                prompts: vec![(prompt.into(), false)].into(),
            });
        };
        Ok(if answers.next().is_some_and(|a| a == right.as_bytes()) {
            Auth::Accept
        } else {
            self.refuse()
        })
    }

    async fn channel_open_session(
        &mut self,
        channel: Channel<Msg>,
        reply: ChannelOpenHandle,
        _: &mut Session,
    ) -> Result<(), russh::Error> {
        self.channels.insert(channel.id(), channel);
        reply.accept().await;
        Ok(())
    }

    async fn channel_open_direct_tcpip(
        &mut self,
        channel: Channel<Msg>,
        host: &str,
        port: u32,
        _: &str,
        _: u32,
        reply: ChannelOpenHandle,
        _: &mut Session,
    ) -> Result<(), russh::Error> {
        if !self.rules.forwards {
            reply
                .reject(russh::ChannelOpenFailure::AdministrativelyProhibited)
                .await;
            return Ok(());
        }
        let address = (host.to_owned(), u16::try_from(port).unwrap());
        tokio::spawn(async move {
            match TcpStream::connect(address).await {
                Ok(mut stream) => {
                    reply.accept().await;
                    let mut channel = channel.into_stream();
                    let _ = tokio::io::copy_bidirectional(&mut stream, &mut channel).await;
                }
                Err(_) => {
                    reply.reject(russh::ChannelOpenFailure::ConnectFailed).await;
                }
            }
        });
        Ok(())
    }

    async fn pty_request(
        &mut self,
        channel: ChannelId,
        _: &str,
        columns: u32,
        rows: u32,
        _: u32,
        _: u32,
        _: &[(Pty, u32)],
        session: &mut Session,
    ) -> Result<(), russh::Error> {
        self.terminals.insert(channel, (columns, rows));
        session.channel_success(channel)
    }

    async fn window_change_request(
        &mut self,
        channel: ChannelId,
        columns: u32,
        rows: u32,
        _: u32,
        _: u32,
        session: &mut Session,
    ) -> Result<(), russh::Error> {
        self.terminals.insert(channel, (columns, rows));
        session.data(channel, format!("[{columns}x{rows}]").into_bytes())
    }

    async fn shell_request(
        &mut self,
        channel: ChannelId,
        session: &mut Session,
    ) -> Result<(), russh::Error> {
        session.channel_success(channel)?;
        let (columns, rows) = self.terminals[&channel];
        session.data(channel, format!("[{columns}x{rows}]$ ").into_bytes())
    }

    /// The terminal: an echo that knows `exit`.
    async fn data(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut Session,
    ) -> Result<(), russh::Error> {
        if !self.terminals.contains_key(&channel) {
            return Ok(());
        }
        session.data(channel, data.to_vec())?;
        if data == b"exit 3\r" {
            session.exit_status_request(channel, 3)?;
            session.eof(channel)?;
            session.close(channel)?;
        }
        Ok(())
    }

    async fn exec_request(
        &mut self,
        id: ChannelId,
        command: &[u8],
        session: &mut Session,
    ) -> Result<(), russh::Error> {
        session.channel_success(id)?;
        let command = String::from_utf8_lossy(command).into_owned();
        if self.terminals.contains_key(&id) {
            return session.data(id, command.into_bytes());
        }
        let channel = self.channels.remove(&id).unwrap();
        tokio::spawn(Self::run(channel, command, self.home.clone()));
        Ok(())
    }

    async fn subsystem_request(
        &mut self,
        id: ChannelId,
        name: &str,
        session: &mut Session,
    ) -> Result<(), russh::Error> {
        if name != "sftp" || !self.rules.sftp {
            return session.channel_failure(id);
        }
        session.channel_success(id)?;
        let channel = self.channels.remove(&id).unwrap();
        russh_sftp::server::run(channel.into_stream(), Disk::new(self.home.clone())).await;
        Ok(())
    }
}
