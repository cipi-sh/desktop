use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use bytes::BytesMut;
use fallible_iterator::FallibleIterator;
use postgres_protocol::authentication::{md5_hash, sasl};
use postgres_protocol::message::backend::{ErrorFields, Message};
use postgres_protocol::message::frontend;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::conn::{Cancel, Transaction};
use crate::dial::reach;
use crate::error::{DbError, ServerError, Stage};
use crate::options::{Options, Tls};
use crate::tls::{self, Stream};

/// A signed-in connection speaking `PostgreSQL`'s protocol, version 3.
pub(super) struct Wire {
    stream: Stream,
    input: BytesMut,
    output: BytesMut,
    process_id: i32,
    secret_key: i32,
    pub(super) version: String,
    pub(super) transaction: Transaction,
    pub(super) notices: Vec<String>,
}

fn protocol(error: std::io::Error) -> DbError {
    DbError::Lost(error.to_string())
}

impl Wire {
    pub(super) async fn connect(
        options: &Options,
        addresses: &[SocketAddr],
    ) -> Result<Self, DbError> {
        let shown_as = format!("{}:{}", options.host, options.port);
        let first = Self::attempt(options, addresses, &shown_as, options.tls).await;
        match first {
            Err(DbError::Connect {
                stage: Stage::Encrypt,
                ..
            }) if options.tls == Tls::Prefer => {
                Self::attempt(options, addresses, &shown_as, Tls::Off).await
            }
            other => other,
        }
    }

    async fn attempt(
        options: &Options,
        addresses: &[SocketAddr],
        shown_as: &str,
        tls: Tls,
    ) -> Result<Self, DbError> {
        let stream = open(options, addresses, shown_as, tls).await?;
        let mut wire = Self {
            stream,
            input: BytesMut::with_capacity(16 * 1024),
            output: BytesMut::new(),
            process_id: 0,
            secret_key: 0,
            version: String::new(),
            transaction: Transaction::None,
            notices: Vec::new(),
        };
        wire.sign_in(options)
            .await
            .map_err(|e| sign_in_error(e, shown_as))?;
        Ok(wire)
    }

    pub(super) fn is_encrypted(&self) -> bool {
        self.stream.is_encrypted()
    }

    async fn sign_in(&mut self, options: &Options) -> Result<(), DbError> {
        let user = user(options);
        let database = if options.database.is_empty() {
            "postgres"
        } else {
            &options.database
        };
        let mut parameters = vec![
            ("user", user),
            ("database", database),
            ("application_name", "Cipi"),
            ("client_encoding", "UTF8"),
            ("DateStyle", "ISO"),
            ("IntervalStyle", "postgres"),
            ("extra_float_digits", "1"),
            ("bytea_output", "hex"),
        ];
        if options.read_only {
            parameters.push(("default_transaction_read_only", "on"));
        }
        frontend::startup_message(parameters, &mut self.output).map_err(protocol)?;
        self.flush().await?;
        let password = options.password.as_bytes();
        let mut scram = None;
        loop {
            match self.receive().await? {
                Message::AuthenticationOk => {}
                Message::AuthenticationCleartextPassword => {
                    frontend::password_message(password, &mut self.output).map_err(protocol)?;
                    self.flush().await?;
                }
                Message::AuthenticationMd5Password(body) => {
                    let hash = md5_hash(user.as_bytes(), password, body.salt());
                    frontend::password_message(hash.as_bytes(), &mut self.output)
                        .map_err(protocol)?;
                    self.flush().await?;
                }
                Message::AuthenticationSasl(body) => {
                    let known = body
                        .mechanisms()
                        .any(|m| Ok(m == sasl::SCRAM_SHA_256))
                        .map_err(protocol)?;
                    if !known {
                        return Err(DbError::Unsupported(
                            "The server wants a way to sign in that Cipi does not know".to_owned(),
                        ));
                    }
                    let state =
                        sasl::ScramSha256::new(password, sasl::ChannelBinding::unsupported());
                    frontend::sasl_initial_response(
                        sasl::SCRAM_SHA_256,
                        state.message(),
                        &mut self.output,
                    )
                    .map_err(protocol)?;
                    scram = Some(state);
                    self.flush().await?;
                }
                Message::AuthenticationSaslContinue(body) => {
                    let state = scram.as_mut().ok_or_else(unexpected)?;
                    state.update(body.data()).map_err(protocol)?;
                    frontend::sasl_response(state.message(), &mut self.output).map_err(protocol)?;
                    self.flush().await?;
                }
                Message::AuthenticationSaslFinal(body) => {
                    let state = scram.as_mut().ok_or_else(unexpected)?;
                    state.finish(body.data()).map_err(|_| {
                        DbError::Lost("the server did not prove it knows the password".to_owned())
                    })?;
                }
                Message::BackendKeyData(body) => {
                    self.process_id = body.process_id();
                    self.secret_key = body.secret_key();
                }
                Message::ReadyForQuery(_) => return Ok(()),
                Message::ErrorResponse(body) => return Err(server_error(body.fields())),
                Message::AuthenticationGss | Message::AuthenticationSspi => {
                    return Err(DbError::Unsupported(
                        "The server wants Kerberos to sign in, which Cipi does not support"
                            .to_owned(),
                    ))
                }
                _ => return Err(unexpected()),
            }
        }
    }

    /// The messages to send with the next [`Wire::flush`].
    pub(super) fn output(&mut self) -> &mut BytesMut {
        &mut self.output
    }

    pub(super) async fn flush(&mut self) -> Result<(), DbError> {
        self.stream
            .write_all(&self.output)
            .await
            .map_err(protocol)?;
        self.output.clear();
        self.stream.flush().await.map_err(protocol)
    }

    /// The next message that answers something. What a server sends on its own
    /// (notices, changed settings) is taken care of here.
    pub(super) async fn receive(&mut self) -> Result<Message, DbError> {
        loop {
            while let Some(message) = Message::parse(&mut self.input).map_err(protocol)? {
                match message {
                    Message::NoticeResponse(body) => {
                        let notice = fields(body.fields());
                        if self.notices.len() < 100 {
                            self.notices.push(notice.message);
                        }
                    }
                    Message::ParameterStatus(body) => {
                        if body.name().map_err(protocol)? == "server_version" {
                            body.value()
                                .map_err(protocol)?
                                .clone_into(&mut self.version);
                        }
                    }
                    Message::NotificationResponse(_) => {}
                    Message::ReadyForQuery(body) => {
                        self.transaction = match body.status() {
                            b'T' => Transaction::Open,
                            b'E' => Transaction::Failed,
                            _ => Transaction::None,
                        };
                        return Ok(Message::ReadyForQuery(body));
                    }
                    other => return Ok(other),
                }
            }
            if self
                .stream
                .read_buf(&mut self.input)
                .await
                .map_err(protocol)?
                == 0
            {
                return Err(DbError::Lost("the server closed it".to_owned()));
            }
        }
    }

    /// Reads up to the end of the exchange and returns the first error in it.
    pub(super) async fn until_ready(&mut self) -> Result<(), DbError> {
        let mut failed = Ok(());
        loop {
            match self.receive().await? {
                Message::ReadyForQuery(_) => return failed,
                Message::ErrorResponse(body) if failed.is_ok() => {
                    failed = Err(server_error(body.fields()));
                }
                _ => {}
            }
        }
    }

    pub(super) fn canceller(&self, options: &Options, addresses: &[SocketAddr]) -> Arc<Canceller> {
        Arc::new(Canceller {
            options: options.clone(),
            addresses: addresses.to_vec(),
            process_id: self.process_id,
            secret_key: self.secret_key,
            encrypted: self.is_encrypted(),
        })
    }
}

fn user(options: &Options) -> &str {
    if options.username.is_empty() {
        "postgres"
    } else {
        &options.username
    }
}

fn unexpected() -> DbError {
    DbError::Lost("the server answered something unexpected".to_owned())
}

/// Connects and agrees on TLS, which this protocol does before anything else.
async fn open(
    options: &Options,
    addresses: &[SocketAddr],
    shown_as: &str,
    tls: Tls,
) -> Result<Stream, DbError> {
    let mut stream = reach(addresses, shown_as, options.connect_timeout).await?;
    if tls == Tls::Off {
        return Ok(Stream::Plain(stream));
    }
    let mut request = BytesMut::new();
    frontend::ssl_request(&mut request);
    stream.write_all(&request).await.map_err(protocol)?;
    let mut answer = [0_u8];
    stream.read_exact(&mut answer).await.map_err(|_| {
        DbError::connect(
            Stage::Encrypt,
            format!("{shown_as} closed the connection: is this a PostgreSQL server?"),
        )
    })?;
    match answer {
        [b'S'] => tls::encrypt(stream, &options.host, tls, &options.extra_roots).await,
        [b'N'] if tls == Tls::Verify => Err(tls::no_tls()),
        [b'N'] => Ok(Stream::Plain(stream)),
        _ => Err(DbError::connect(
            Stage::Encrypt,
            format!("{shown_as} does not answer like a PostgreSQL server"),
        )),
    }
}

fn sign_in_error(error: DbError, shown_as: &str) -> DbError {
    match error {
        DbError::Server(e) => DbError::Connect {
            // 3D000: no such database. 42501: not for this user.
            stage: if matches!(e.code.as_str(), "3D000" | "42501") {
                Stage::Database
            } else {
                Stage::SignIn
            },
            message: e.message,
            code: e.code,
        },
        DbError::Lost(why) => DbError::connect(
            Stage::SignIn,
            format!("{shown_as} ended the connection while signing in: {why}"),
        ),
        DbError::Unsupported(why) => DbError::connect(Stage::SignIn, why),
        other => other,
    }
}

/// The parts of an error or a notice.
fn fields(mut fields: ErrorFields<'_>) -> ServerError {
    let mut error = ServerError::default();
    while let Ok(Some(field)) = fields.next() {
        let value = String::from_utf8_lossy(field.value_bytes()).into_owned();
        match field.type_() {
            b'M' => error.message = value,
            b'C' => error.code = value,
            b'P' => error.position = value.parse().ok(),
            b'D' => error.detail = Some(value),
            b'H' => error.hint = Some(value),
            _ => {}
        }
    }
    error
}

pub(super) fn server_error(body: ErrorFields<'_>) -> DbError {
    let error = fields(body);
    match error.code.as_str() {
        "57014" => DbError::Cancelled,
        "57P01" | "57P02" | "57P03" => DbError::Lost(error.message),
        _ => DbError::Server(Box::new(error)),
    }
}

/// Asks the server to stop what another connection runs.
pub(super) struct Canceller {
    options: Options,
    addresses: Vec<SocketAddr>,
    process_id: i32,
    secret_key: i32,
    encrypted: bool,
}

#[async_trait]
impl Cancel for Canceller {
    async fn cancel(&self) -> Result<(), DbError> {
        let ask = async {
            let tls = if self.encrypted {
                self.options.tls
            } else {
                Tls::Off
            };
            let mut stream = open(&self.options, &self.addresses, &self.options.host, tls).await?;
            let mut request = BytesMut::new();
            frontend::cancel_request(self.process_id, self.secret_key, &mut request);
            stream.write_all(&request).await.map_err(protocol)?;
            stream.flush().await.map_err(protocol)?;
            // The server closes the connection once it has read the request.
            let _ = tokio::time::timeout(Duration::from_secs(2), stream.read_u8()).await;
            Ok(())
        };
        tokio::time::timeout(self.options.connect_timeout, ask)
            .await
            .map_err(|_| DbError::Lost("the server did not answer".to_owned()))?
    }
}
