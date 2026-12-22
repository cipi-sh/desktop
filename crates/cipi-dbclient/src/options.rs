use std::fmt;
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

/// The databases this client talks to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Engine {
    /// `MySQL`.
    Mysql,
    /// `MariaDB`.
    Mariadb,
    /// `PostgreSQL`.
    Postgres,
    /// `SQLite`, a file on this computer.
    Sqlite,
    /// Redis or Valkey.
    Redis,
}

/// How a connection is encrypted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tls {
    /// TLS when the server offers it, without checking who answers. Like the
    /// servers' own tools, it goes on unencrypted when TLS does not work out.
    Prefer,
    /// Never.
    Off,
    /// Always, checking the certificate and the host name.
    Verify,
}

/// Where a database is and how to sign in. `Debug` leaves the password out.
#[derive(Clone)]
pub struct Options {
    /// The engine.
    pub engine: Engine,
    /// The host, as whoever dials sees it. The certificate is checked against it.
    pub host: String,
    /// The port.
    pub port: u16,
    /// The user; empty for none (Redis) or the engine's default.
    pub username: String,
    /// The password; empty for none.
    pub password: Zeroizing<String>,
    /// The database opened first, or the Redis database number; may be empty.
    pub database: String,
    /// The file, for `SQLite`.
    pub path: PathBuf,
    /// How the connection is encrypted.
    pub tls: Tls,
    /// Certificates to trust besides the system's, in PEM.
    pub extra_roots: Vec<u8>,
    /// Refuse anything that writes, here and on the server.
    pub read_only: bool,
    /// How long connecting may take.
    pub connect_timeout: Duration,
    /// How long one statement may take; `None` for as long as it needs.
    pub statement_timeout: Option<Duration>,
}

impl Options {
    /// Options for an engine, everything else empty.
    #[must_use]
    pub fn new(engine: Engine) -> Self {
        Self {
            engine,
            host: String::new(),
            port: 0,
            username: String::new(),
            password: Zeroizing::new(String::new()),
            database: String::new(),
            path: PathBuf::new(),
            tls: Tls::Prefer,
            extra_roots: Vec::new(),
            read_only: false,
            connect_timeout: Duration::from_secs(12),
            statement_timeout: None,
        }
    }
}

impl fmt::Debug for Options {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Options")
            .field("engine", &self.engine)
            .field("host", &self.host)
            .field("port", &self.port)
            .field("username", &self.username)
            .field("database", &self.database)
            .field("path", &self.path)
            .field("tls", &self.tls)
            .field("read_only", &self.read_only)
            .finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_leaves_the_password_out() {
        let mut options = Options::new(Engine::Mysql);
        options.password = Zeroizing::new("hunter2".to_owned());
        assert!(!format!("{options:?}").contains("hunter2"));
    }
}
