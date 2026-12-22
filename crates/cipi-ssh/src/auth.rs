//! Signing in: the agent, keys, passwords, and whatever else a server asks.

use std::path::PathBuf;
use std::sync::Arc;

use futures_util::future::BoxFuture;
use russh::client::{AuthResult, Handle, KeyboardInteractiveAuthResponse};
use russh::keys::agent::client::AgentClient;
use russh::keys::agent::AgentIdentity;
use russh::keys::{Algorithm, HashAlg, PrivateKey, PrivateKeyWithHashAlg};
use russh::MethodSet;
use serde::Serialize;

use crate::connection::Client;
use crate::error::SshError;
use crate::hostkey::{HostKey, KnownKey};
use crate::keys;
use crate::secret::Secret;
use crate::target::{Auth, Target};

/// How often a password or passphrase typed wrong may be typed again.
const TRIES: usize = 3;

/// Where a connection has got to.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub enum Stage {
    /// Opening the connection.
    Reaching {
        /// The host.
        host: String,
        /// The port.
        port: u16,
        /// The jump host it goes through.
        via: Option<String>,
    },
    /// The host showed the key on record.
    Recognised {
        /// The key.
        key: HostKey,
        /// The record.
        known: KnownKey,
    },
    /// Signing in.
    SigningIn {
        /// The host.
        host: String,
        /// The user.
        username: String,
        /// How: `publickey`, `password` or `keyboard-interactive`.
        method: String,
    },
    /// What the server shows before signing in.
    Banner {
        /// The host.
        host: String,
        /// Its text.
        text: String,
    },
    /// Signed in.
    SignedIn {
        /// The host.
        host: String,
    },
}

/// Something only the user knows.
#[derive(Debug, Clone, Serialize)]
pub struct Question {
    /// Who asks, e.g. `web.example.com`.
    pub host: String,
    /// What it is about.
    pub title: String,
    /// More words, often empty.
    pub instructions: String,
    /// The fields to fill in.
    pub prompts: Vec<Prompt>,
}

/// One field of a [`Question`].
#[derive(Debug, Clone, Serialize)]
pub struct Prompt {
    /// Its label.
    pub label: String,
    /// Whether what is typed is hidden.
    pub hidden: bool,
}

/// Follows a connection as it is made, and answers for the user.
pub trait Observer: Send + Sync {
    /// A stage was reached.
    fn stage(&self, stage: Stage) {
        let _ = stage;
    }

    /// The answers to a question, one per prompt; [`SshError::Cancelled`] to
    /// give up. Without a user to ask, the connection fails saying what it
    /// needed.
    fn ask(&self, question: Question) -> BoxFuture<'_, Result<Vec<Secret>, SshError>> {
        Box::pin(async move {
            let what = question
                .prompts
                .first()
                .map_or_else(|| question.title.clone(), |p| p.label.clone());
            Err(SshError::NeedsAnswer {
                host: question.host,
                what: what.trim_end_matches([':', ' ']).to_lowercase(),
            })
        })
    }

    /// Whether [`Observer::ask`] reaches someone.
    fn can_ask(&self) -> bool {
        false
    }
}

/// Shows nothing and answers nothing.
#[derive(Debug, Clone, Copy, Default)]
pub struct Silent;

impl Observer for Silent {}

/// A key the running agent signs with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AgentKey {
    /// Its comment, usually where it was made.
    pub comment: String,
    /// Its type.
    pub algorithm: String,
    /// Its SHA-256 fingerprint.
    pub fingerprint: String,
}

/// The keys of the agent of `SSH_AUTH_SOCK`, or [`SshError::NoAgent`].
pub async fn agent_keys() -> Result<Vec<AgentKey>, SshError> {
    let mut agent = AgentClient::connect_env()
        .await
        .map_err(|_| SshError::NoAgent)?;
    let identities = agent
        .request_identities()
        .await
        .map_err(|_| SshError::NoAgent)?;
    Ok(identities
        .into_iter()
        .map(|identity| {
            let key = identity.public_key().into_owned();
            AgentKey {
                comment: identity.comment().to_owned(),
                algorithm: key.algorithm().to_string(),
                fingerprint: key.fingerprint(HashAlg::Sha256).to_string(),
            }
        })
        .collect())
}

/// One attempt to sign in, with what it has learnt so far.
struct SignIn<'a> {
    handle: &'a mut Handle<Client>,
    target: &'a Target,
    observer: &'a dyn Observer,
    /// What the server accepts now.
    accepted: MethodSet,
    /// What was tried, as people say it.
    tried: Vec<String>,
    detail: Option<String>,
}

pub(crate) async fn sign_in(
    handle: &mut Handle<Client>,
    target: &Target,
    observer: &dyn Observer,
) -> Result<(), SshError> {
    let accepted = match handle.authenticate_none(&target.username).await? {
        AuthResult::Success => return Ok(()),
        AuthResult::Failure {
            remaining_methods, ..
        } => remaining_methods,
    };
    let mut attempt = SignIn {
        handle,
        target,
        observer,
        accepted,
        tried: Vec::new(),
        detail: None,
    };
    let done = match &target.auth {
        Auth::Agent { socket, files } => attempt.agent(socket.as_deref(), files).await?,
        Auth::Password(password) => attempt.password(password.clone()).await?,
        Auth::Key {
            name,
            private_key,
            passphrase,
        } => attempt.key(name, private_key, passphrase).await?,
        Auth::KeyFile { path, passphrase } => {
            let text = read_key_file(path).await?;
            attempt.key(path, &text, passphrase).await?
        }
    };
    if done {
        return Ok(());
    }
    Err(attempt.failed())
}

async fn read_key_file(path: &str) -> Result<Secret, SshError> {
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || keys::read_key_file(&path))
        .await
        .map_err(|e| SshError::Protocol(e.to_string()))?
}

fn has(methods: &MethodSet, kind: russh::MethodKind) -> bool {
    methods.contains(&kind)
}

impl SignIn<'_> {
    fn failed(self) -> SshError {
        let gone = self.handle.is_closed();
        let too_many = "The server ended the connection, as it does after too many tries.";
        SshError::AuthFailed {
            host: self.target.host.clone(),
            username: self.target.username.clone(),
            tried: self.tried,
            accepted: if gone {
                Vec::new()
            } else {
                self.accepted.iter().map(String::from).collect()
            },
            detail: self.detail.or_else(|| gone.then(|| too_many.to_owned())),
        }
    }

    fn signing_in(&self, method: &str) {
        self.observer.stage(Stage::SigningIn {
            host: self.target.host.clone(),
            username: self.target.username.clone(),
            method: method.to_owned(),
        });
    }

    /// Takes in an answer of the server: `true` once signed in. A method that
    /// was accepted but is not enough goes on with the next factor.
    async fn settle(&mut self, result: AuthResult) -> Result<bool, SshError> {
        match result {
            AuthResult::Success => Ok(true),
            AuthResult::Failure {
                remaining_methods,
                partial_success,
            } => {
                self.accepted = remaining_methods;
                if partial_success {
                    self.second_factor().await
                } else {
                    Ok(false)
                }
            }
        }
    }

    async fn second_factor(&mut self) -> Result<bool, SshError> {
        if has(&self.accepted, russh::MethodKind::KeyboardInteractive) {
            Box::pin(self.interactive(None)).await
        } else if has(&self.accepted, russh::MethodKind::Password) {
            Box::pin(self.password(Secret::default())).await
        } else {
            self.detail = Some("The first step was accepted, but it asks for another.".to_owned());
            Ok(false)
        }
    }

    /// The hash to sign with an RSA key: the best the server names, or the
    /// strongest when it names none.
    async fn rsa_hashes(&self, algorithm: &Algorithm) -> Result<Vec<Option<HashAlg>>, SshError> {
        if !algorithm.clone().is_rsa() {
            return Ok(vec![None]);
        }
        Ok(match self.handle.best_supported_rsa_hash().await? {
            Some(best) => vec![best],
            None => vec![Some(HashAlg::Sha512), None],
        })
    }

    async fn private_key(&mut self, key: PrivateKey) -> Result<bool, SshError> {
        let key = Arc::new(key);
        for hash in self.rsa_hashes(&key.algorithm()).await? {
            let result = self
                .handle
                .authenticate_publickey(
                    &self.target.username,
                    PrivateKeyWithHashAlg::new(Arc::clone(&key), hash),
                )
                .await?;
            if self.settle(result).await? {
                return Ok(true);
            }
            if self.handle.is_closed() {
                break;
            }
        }
        Ok(false)
    }

    async fn key(
        &mut self,
        name: &str,
        text: &Secret,
        passphrase: &Secret,
    ) -> Result<bool, SshError> {
        let key = self.open_key(name, text, passphrase).await?;
        self.signing_in("publickey");
        self.tried.push(format!("the key {name}"));
        self.private_key(key).await
    }

    /// Reads a key, asking for its passphrase when it is missing or wrong.
    async fn open_key(
        &self,
        name: &str,
        text: &Secret,
        passphrase: &Secret,
    ) -> Result<PrivateKey, SshError> {
        let mut passphrase = passphrase.clone();
        let mut tries = 0;
        loop {
            let problem = match keys::decode(name, text.expose(), &passphrase) {
                Ok(key) => return Ok(key),
                Err(e @ SshError::KeyPassphrase { .. }) => e,
                Err(e) => return Err(e),
            };
            tries += 1;
            if !self.observer.can_ask() || tries > TRIES {
                return Err(problem);
            }
            let wrong = matches!(problem, SshError::KeyPassphrase { wrong: true, .. });
            passphrase = self
                .ask_one(
                    if wrong {
                        "Wrong passphrase, try again"
                    } else {
                        "The key is locked"
                    },
                    &format!("Passphrase for {name}"),
                )
                .await?;
        }
    }

    async fn ask_one(&self, title: &str, label: &str) -> Result<Secret, SshError> {
        let answers = self
            .observer
            .ask(Question {
                host: self.target.host.clone(),
                title: title.to_owned(),
                instructions: String::new(),
                prompts: vec![Prompt {
                    label: label.to_owned(),
                    hidden: true,
                }],
            })
            .await?;
        answers.into_iter().next().ok_or(SshError::Cancelled)
    }

    /// A password, by the `password` method or, where the server only offers
    /// that, by answering its prompt. One that is typed can be typed again.
    async fn password(&mut self, saved: Secret) -> Result<bool, SshError> {
        let by_prompt = !has(&self.accepted, russh::MethodKind::Password)
            && has(&self.accepted, russh::MethodKind::KeyboardInteractive);
        if by_prompt {
            return self.interactive(Some(saved)).await;
        }
        let label = format!("Password for {}@{}", self.target.username, self.target.host);
        let mut typed = saved.is_empty();
        let mut password = saved;
        if typed {
            password = self.ask_one("Sign in", &label).await?;
        }
        self.tried.push("a password".to_owned());
        for left in (0..TRIES).rev() {
            self.signing_in("password");
            let result = self
                .handle
                .authenticate_password(&self.target.username, password.expose())
                .await?;
            if self.settle(result).await? {
                return Ok(true);
            }
            let again = left > 0
                && self.observer.can_ask()
                && has(&self.accepted, russh::MethodKind::Password)
                && !self.handle.is_closed();
            if !again {
                break;
            }
            let title = if typed {
                "Wrong password, try again"
            } else {
                "The saved password was not accepted"
            };
            typed = true;
            password = self.ask_one(title, &label).await?;
        }
        Ok(false)
    }

    /// The server's own questions. A saved password answers the first hidden
    /// prompt; anything else, such as a one-time code, is for the user.
    async fn interactive(&mut self, saved: Option<Secret>) -> Result<bool, SshError> {
        self.signing_in("keyboard-interactive");
        self.tried.push(if saved.is_some() {
            "a password".to_owned()
        } else {
            "an answer to its question".to_owned()
        });
        let mut saved = saved.filter(|p| !p.is_empty());
        let mut reply = self
            .handle
            .authenticate_keyboard_interactive_start(&self.target.username, None)
            .await?;
        loop {
            let (name, instructions, prompts) = match reply {
                KeyboardInteractiveAuthResponse::Success => return Ok(true),
                KeyboardInteractiveAuthResponse::Failure {
                    remaining_methods,
                    partial_success,
                } => {
                    return self
                        .settle(AuthResult::Failure {
                            remaining_methods,
                            partial_success,
                        })
                        .await;
                }
                KeyboardInteractiveAuthResponse::InfoRequest {
                    name,
                    instructions,
                    prompts,
                } => (name, instructions, prompts),
            };
            let one_hidden = matches!(prompts.as_slice(), [only] if !only.echo);
            let answers = if prompts.is_empty() {
                Vec::new()
            } else if let (true, Some(password)) = (one_hidden, saved.take()) {
                vec![password]
            } else {
                let count = prompts.len();
                let mut answers = self
                    .observer
                    .ask(Question {
                        host: self.target.host.clone(),
                        title: if name.trim().is_empty() {
                            "The server asks".to_owned()
                        } else {
                            name
                        },
                        instructions,
                        prompts: prompts
                            .into_iter()
                            .map(|p| Prompt {
                                label: p.prompt.trim().to_owned(),
                                hidden: !p.echo,
                            })
                            .collect(),
                    })
                    .await?;
                answers.resize_with(count, Secret::default);
                answers
            };
            reply = self
                .handle
                .authenticate_keyboard_interactive_respond(
                    answers.iter().map(|a| a.expose().to_owned()).collect(),
                )
                .await?;
        }
    }

    /// What `ssh` does on its own: the keys of the agent, then the ones in
    /// `~/.ssh`, then asking for a password if someone is there to give it. No
    /// agent, or an empty one, only matters when nothing else is left.
    async fn agent(
        &mut self,
        socket: Option<&std::path::Path>,
        files: &[PathBuf],
    ) -> Result<bool, SshError> {
        self.signing_in("publickey");
        let problem = match self.agent_keys(socket).await {
            Ok(true) => return Ok(true),
            Ok(false) => None,
            Err(e @ (SshError::NoAgent | SshError::AgentEmpty)) => Some(e),
            Err(e) => return Err(e),
        };
        let mut found = false;
        for path in files {
            if self.handle.is_closed() {
                break;
            }
            let Ok(text) = tokio::fs::read_to_string(path).await else {
                continue;
            };
            found = true;
            let name = keys::shorten_home(path);
            if self.key(&name, &text.into(), &Secret::default()).await? {
                return Ok(true);
            }
        }
        let takes_password = has(&self.accepted, russh::MethodKind::Password)
            || has(&self.accepted, russh::MethodKind::KeyboardInteractive);
        if takes_password && self.observer.can_ask() && !self.handle.is_closed() {
            return self.password(Secret::default()).await;
        }
        match problem {
            Some(problem) if !found => Err(problem),
            _ => Ok(false),
        }
    }

    async fn agent_keys(&mut self, socket: Option<&std::path::Path>) -> Result<bool, SshError> {
        let connected = match socket {
            Some(path) => AgentClient::connect_uds(path).await,
            None => AgentClient::connect_env().await,
        };
        let mut agent = connected.map_err(|_| SshError::NoAgent)?;
        let identities = agent
            .request_identities()
            .await
            .map_err(|_| SshError::NoAgent)?;
        if identities.is_empty() {
            return Err(SshError::AgentEmpty);
        }
        let count = identities.len();
        self.tried.push(if count == 1 {
            "the key of the SSH agent".to_owned()
        } else {
            format!("the {count} keys of the SSH agent")
        });
        for identity in identities {
            if self.agent_key(&mut agent, identity).await? {
                return Ok(true);
            }
            if self.handle.is_closed() {
                self.detail = Some(format!(
                    "The agent has {count} keys and the server gave up before the right one: choose the key to use."
                ));
                break;
            }
        }
        Ok(false)
    }

    async fn agent_key<S>(
        &mut self,
        agent: &mut AgentClient<S>,
        identity: AgentIdentity,
    ) -> Result<bool, SshError>
    where
        S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send,
    {
        let user = &self.target.username;
        let result = match identity {
            AgentIdentity::Certificate { certificate, .. } => {
                let hash = self
                    .rsa_hashes(&certificate.algorithm())
                    .await?
                    .first()
                    .copied()
                    .flatten();
                self.handle
                    .authenticate_certificate_with(user, certificate, hash, agent)
                    .await
            }
            AgentIdentity::PublicKey { key, .. } => {
                let hashes = self.rsa_hashes(&key.algorithm()).await?;
                let mut last = None;
                for hash in hashes {
                    let result = self
                        .handle
                        .authenticate_publickey_with(user, key.clone(), hash, agent)
                        .await;
                    let stop = !matches!(
                        result,
                        Ok(AuthResult::Failure {
                            partial_success: false,
                            ..
                        })
                    );
                    last = Some(result);
                    if stop {
                        break;
                    }
                }
                match last {
                    Some(result) => result,
                    None => return Ok(false),
                }
            }
        };
        if let Ok(result) = result {
            return self.settle(result).await;
        }
        self.detail = Some("The agent did not sign with a key the server accepts.".to_owned());
        Ok(false)
    }
}
