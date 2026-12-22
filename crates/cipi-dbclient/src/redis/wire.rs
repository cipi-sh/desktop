use std::net::SocketAddr;

use bytes::{Buf, BytesMut};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::conn::Server;
use crate::dial::{reach, timed_out};
use crate::error::{DbError, ServerError, Stage};
use crate::options::{Engine, Options, Tls};
use crate::tls::{encrypt, Stream};

/// What the server answers.
#[derive(Debug, Clone, PartialEq)]
pub enum Reply {
    /// Nothing there.
    Nil,
    /// A short word such as `OK`.
    Status(String),
    /// A number.
    Int(i64),
    /// A value.
    Bulk(Vec<u8>),
    /// Several answers.
    Array(Vec<Reply>),
    /// A refusal inside an array, e.g. from `EXEC`.
    Error(String),
}

impl Reply {
    /// As text, for values that are text.
    #[must_use]
    pub fn text(&self) -> String {
        match self {
            Self::Status(text) | Self::Error(text) => text.clone(),
            Self::Bulk(bytes) => String::from_utf8_lossy(bytes).into_owned(),
            Self::Int(n) => n.to_string(),
            Self::Nil | Self::Array(_) => String::new(),
        }
    }

    /// As a number.
    #[must_use]
    pub fn int(&self) -> i64 {
        match self {
            Self::Int(n) => *n,
            other => other.text().parse().unwrap_or_default(),
        }
    }

    /// The answers inside, if there are several.
    #[must_use]
    pub fn items(self) -> Vec<Self> {
        match self {
            Self::Array(items) => items,
            _ => Vec::new(),
        }
    }

    /// The bytes of a value.
    #[must_use]
    pub fn bytes(self) -> Vec<u8> {
        match self {
            Self::Bulk(bytes) => bytes,
            other => other.text().into_bytes(),
        }
    }
}

/// How deep answers may nest, and how large one value may be: more than Redis
/// itself allows.
const MAX_DEPTH: usize = 32;
const MAX_LEN: i64 = 512 << 20;

/// A signed-in connection.
pub(crate) struct Redis {
    stream: Stream,
    input: BytesMut,
    reader: Reader,
    server: Server,
}

/// Connects and chooses the database.
pub(crate) async fn connect(options: &Options, addresses: &[SocketAddr]) -> Result<Redis, DbError> {
    let shown_as = format!("{}:{}", options.host, options.port);
    let connecting = async {
        let stream = open(options, addresses, &shown_as).await?;
        let mut me = Redis {
            server: Server {
                engine: Engine::Redis,
                version: String::new(),
                user: options.username.clone(),
                database: options.database.clone(),
                encrypted: stream.is_encrypted(),
            },
            stream,
            input: BytesMut::with_capacity(16 * 1024),
            reader: Reader::default(),
        };
        me.sign_in(options).await?;
        Ok(me)
    };
    tokio::time::timeout(options.connect_timeout, connecting)
        .await
        .map_err(|_| timed_out(&shown_as, options.connect_timeout))?
}

/// Redis has no way to ask for TLS on an open connection: a port speaks it or
/// does not. A `PING`, which says nothing secret, tells which.
async fn open(
    options: &Options,
    addresses: &[SocketAddr],
    shown_as: &str,
) -> Result<Stream, DbError> {
    let tcp = || reach(addresses, shown_as, options.connect_timeout);
    let encrypted = |stream| encrypt(stream, &options.host, options.tls, &options.extra_roots);
    match options.tls {
        Tls::Off => Ok(Stream::Plain(tcp().await?)),
        Tls::Verify => encrypted(tcp().await?).await,
        Tls::Prefer => {
            let mut stream = tcp().await?;
            let mut first = [0_u8; 1];
            let asked = async {
                stream.write_all(b"PING\r\n").await?;
                stream.peek(&mut first).await
            };
            let plain = matches!(asked.await, Ok(1)) && matches!(first, [b'+' | b'-']);
            if !plain {
                return encrypted(tcp().await?).await;
            }
            let mut line = Vec::new();
            while !line.ends_with(b"\r\n") {
                line.push(stream.read_u8().await.map_err(|e| lost(&e))?);
            }
            Ok(Stream::Plain(stream))
        }
    }
}

fn lost(error: &std::io::Error) -> DbError {
    DbError::Lost(if error.kind() == std::io::ErrorKind::UnexpectedEof {
        "the server closed it".to_owned()
    } else {
        error.to_string()
    })
}

fn refused(message: String) -> DbError {
    let code = message.split(' ').next().unwrap_or_default().to_owned();
    DbError::Server(Box::new(ServerError {
        message,
        code,
        ..ServerError::default()
    }))
}

impl Redis {
    pub(crate) fn server(&self) -> &Server {
        &self.server
    }

    async fn sign_in(&mut self, options: &Options) -> Result<(), DbError> {
        let at = |stage: Stage| {
            move |e: DbError| match e {
                DbError::Server(e) => DbError::Connect {
                    stage,
                    message: e.message,
                    code: e.code,
                },
                DbError::Lost(why) => DbError::connect(stage, format!("The server hung up: {why}")),
                other => other,
            }
        };
        if !options.password.is_empty() {
            let auth = if options.username.is_empty() {
                vec!["AUTH", &options.password]
            } else {
                vec!["AUTH", &options.username, &options.password]
            };
            self.command(&auth).await.map_err(at(Stage::SignIn))?;
        }
        self.command(&["PING"]).await.map_err(at(Stage::SignIn))?;
        if !matches!(options.database.as_str(), "" | "0") {
            self.command(&["SELECT", &options.database])
                .await
                .map_err(at(Stage::Database))?;
        }
        let info = match self.command(&["INFO", "server"]).await {
            Ok(info) => info.text(),
            Err(DbError::Server(_)) => String::new(),
            Err(e) => return Err(e),
        };
        let field = |name: &str| {
            info.lines()
                .find_map(|line| line.strip_prefix(name)?.strip_prefix(':'))
                .map(|v| v.trim().to_owned())
        };
        self.server.version = field("valkey_version")
            .map(|v| format!("Valkey {v}"))
            .or_else(|| field("redis_version"))
            .unwrap_or_default();
        Ok(())
    }

    /// Runs one command. Its parts can hold anything.
    pub(crate) async fn command<A: AsRef<[u8]>>(&mut self, args: &[A]) -> Result<Reply, DbError> {
        self.send(&[args]).await?;
        match self.receive().await? {
            Reply::Error(message) => Err(refused(message)),
            reply => Ok(reply),
        }
    }

    /// Runs several commands at once and returns an answer for each; a refused
    /// one is a [`Reply::Error`].
    pub(crate) async fn pipeline<A: AsRef<[u8]>>(
        &mut self,
        commands: &[Vec<A>],
    ) -> Result<Vec<Reply>, DbError> {
        let commands: Vec<&[A]> = commands.iter().map(Vec::as_slice).collect();
        self.send(&commands).await?;
        let mut replies = Vec::with_capacity(commands.len());
        for _ in commands {
            replies.push(self.receive().await?);
        }
        Ok(replies)
    }

    async fn send<A: AsRef<[u8]>>(&mut self, commands: &[&[A]]) -> Result<(), DbError> {
        let mut out = Vec::new();
        for args in commands {
            out.extend_from_slice(format!("*{}\r\n", args.len()).as_bytes());
            for arg in *args {
                let arg = arg.as_ref();
                out.extend_from_slice(format!("${}\r\n", arg.len()).as_bytes());
                out.extend_from_slice(arg);
                out.extend_from_slice(b"\r\n");
            }
        }
        self.stream.write_all(&out).await.map_err(|e| lost(&e))?;
        self.stream.flush().await.map_err(|e| lost(&e))
    }

    async fn receive(&mut self) -> Result<Reply, DbError> {
        loop {
            if let Some(reply) = self.reader.read(&mut self.input)? {
                return Ok(reply);
            }
            let read = self
                .stream
                .read_buf(&mut self.input)
                .await
                .map_err(|e| lost(&e))?;
            if read == 0 {
                return Err(DbError::Lost("the server closed it".to_owned()));
            }
        }
    }
}

/// Reads answers as they arrive, keeping the arrays that are not whole yet, so
/// a long one is gone through once.
#[derive(Default)]
struct Reader {
    /// The open arrays, each with how many answers it still waits for.
    open: Vec<(usize, Vec<Reply>)>,
}

impl Reader {
    /// Takes the next whole answer off `input`; `None` when more has to come.
    fn read(&mut self, input: &mut BytesMut) -> Result<Option<Reply>, DbError> {
        while let Some((mut reply, array)) = piece(input)? {
            if array > 0 {
                if self.open.len() >= MAX_DEPTH {
                    return Err(broken());
                }
                self.open.push((array, Vec::new()));
                continue;
            }
            loop {
                let Some((waits, mut items)) = self.open.pop() else {
                    return Ok(Some(reply));
                };
                items.push(reply);
                if waits > 1 {
                    self.open.push((waits - 1, items));
                    break;
                }
                reply = Reply::Array(items);
            }
        }
        Ok(None)
    }
}

fn broken() -> DbError {
    DbError::Lost("this does not look like Redis".to_owned())
}

/// Takes one answer, or the head of an array and how many answers it has.
fn piece(input: &mut BytesMut) -> Result<Option<(Reply, usize)>, DbError> {
    let Some(end) = input.windows(2).position(|w| w == b"\r\n") else {
        return Ok(None);
    };
    let line = input.get(..end).unwrap_or_default();
    let (kind, line) = line.split_first().ok_or_else(broken)?;
    let text = String::from_utf8_lossy(line).into_owned();
    let number = || text.parse::<i64>().map_err(|_| broken());
    let start = end + 2;
    let reply = match kind {
        b'+' => Reply::Status(text),
        b'-' => Reply::Error(text),
        b':' => Reply::Int(number()?),
        b'$' | b'*' => {
            let count = number()?;
            if count > MAX_LEN {
                return Err(broken());
            }
            match usize::try_from(count) {
                Err(_) => Reply::Nil,
                Ok(count) if *kind == b'*' => {
                    input.advance(start);
                    return Ok(Some((Reply::Array(Vec::new()), count)));
                }
                Ok(count) => {
                    if input.len() < start + count + 2 {
                        input.reserve(start + count + 2 - input.len());
                        return Ok(None);
                    }
                    input.advance(start);
                    let value = input.split_to(count).to_vec();
                    input.advance(2);
                    return Ok(Some((Reply::Bulk(value), 0)));
                }
            }
        }
        _ => return Err(broken()),
    };
    input.advance(start);
    Ok(Some((reply, 0)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_are_read_when_they_are_whole() {
        let bulk = |s: &str| Reply::Bulk(s.as_bytes().to_vec());
        for (input, reply) in [
            ("+OK\r\n", Reply::Status("OK".into())),
            ("-ERR no\r\n", Reply::Error("ERR no".into())),
            (":-5\r\n", Reply::Int(-5)),
            ("$4\r\na\r\nb\r\n", bulk("a\r\nb")),
            ("$-1\r\n", Reply::Nil),
            ("*-1\r\n", Reply::Nil),
            ("*0\r\n", Reply::Array(vec![])),
            (
                "*3\r\n$1\r\na\r\n*1\r\n:2\r\n$-1\r\n",
                Reply::Array(vec![
                    bulk("a"),
                    Reply::Array(vec![Reply::Int(2)]),
                    Reply::Nil,
                ]),
            ),
        ] {
            for size in 1..=input.len() {
                let mut reader = Reader::default();
                let mut buffer = BytesMut::new();
                let mut read = None;
                for chunk in input.as_bytes().chunks(size) {
                    assert_eq!(read, None, "{input} by {size}");
                    buffer.extend_from_slice(chunk);
                    read = reader.read(&mut buffer).unwrap();
                }
                assert_eq!(read.as_ref(), Some(&reply), "{input} by {size}");
                assert!(buffer.is_empty());
            }
        }
        let mut http = BytesMut::from("HTTP/1.1 400\r\n");
        assert!(Reader::default().read(&mut http).is_err());
    }
}
