use std::fmt::{self, Write as _};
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

/// Text as part of a URL.
fn encoded(text: &str) -> String {
    text.bytes().fold(String::new(), |mut out, b| {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(char::from(b));
        } else {
            let _ = write!(out, "%{b:02X}");
        }
        out
    })
}

impl Options {
    /// The connection as a URL that other tools read too. The password is only
    /// in it when asked for.
    #[must_use]
    pub fn link(&self, with_password: bool) -> String {
        let scheme = match self.engine {
            Engine::Mysql => "mysql",
            Engine::Mariadb => "mariadb",
            Engine::Postgres => "postgresql",
            Engine::Sqlite => return format!("sqlite://{}", self.path.display()),
            Engine::Redis if self.tls == Tls::Verify => "rediss",
            Engine::Redis => "redis",
        };
        let mut user = encoded(&self.username);
        if with_password && !self.password.is_empty() {
            let _ = write!(user, ":{}", encoded(&self.password));
        }
        if !user.is_empty() {
            user.push('@');
        }
        let host = if self.host.contains(':') {
            format!("[{}]", self.host)
        } else {
            self.host.clone()
        };
        let tls = match (self.engine, self.tls) {
            (Engine::Redis, _) | (_, Tls::Prefer) => "",
            (Engine::Postgres, Tls::Off) => "?sslmode=disable",
            (Engine::Postgres, Tls::Verify) => "?sslmode=verify-full",
            (_, Tls::Off) => "?ssl-mode=DISABLED",
            (_, Tls::Verify) => "?ssl-mode=VERIFY_IDENTITY",
        };
        let database = encoded(&self.database);
        format!("{scheme}://{user}{host}:{}/{database}{tls}", self.port)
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

    #[test]
    fn a_link_has_the_password_only_when_asked() {
        let mut options = Options::new(Engine::Postgres);
        options.host = "db.example.com".to_owned();
        options.port = 5432;
        options.username = "shop".to_owned();
        options.password = Zeroizing::new("p@ss/word".to_owned());
        options.database = "shop live".to_owned();
        options.tls = Tls::Verify;
        assert_eq!(
            options.link(false),
            "postgresql://shop@db.example.com:5432/shop%20live?sslmode=verify-full"
        );
        options.engine = Engine::Redis;
        options.host = "::1".to_owned();
        options.username = String::new();
        options.database = "2".to_owned();
        assert_eq!(options.link(true), "rediss://:p%40ss%2Fword@[::1]:5432/2");
    }
}
