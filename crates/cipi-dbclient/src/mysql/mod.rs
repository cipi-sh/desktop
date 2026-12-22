//! `MySQL` and `MariaDB`, over `mysql_async`.

mod value;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use mysql_async::consts::StatusFlags;
use mysql_async::prelude::{Protocol, Queryable};
use mysql_async::{
    Conn, DriverError, Error, IoError, Opts, OptsBuilder, Params, QueryResult, SslOpts,
};
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::CertificateDer;
use rustls::RootCertStore;

use crate::conn::{Batch, Cancel, Connection, Done, Flow, Server, Sink, Transaction};
use crate::dial::{reach_error, timed_out};
use crate::error::{DbError, ServerError, Stage};
use crate::options::{Engine, Options, Tls};
use crate::tls;
use crate::value::Value;

/// An open connection.
pub(crate) struct Mysql {
    conn: Conn,
    server: Server,
    canceller: Arc<Killer>,
}

/// Stops a statement from a second connection.
struct Killer {
    opts: Opts,
    id: u32,
    timeout: Duration,
}

#[async_trait]
impl Cancel for Killer {
    async fn cancel(&self) -> Result<(), DbError> {
        let kill = async {
            let mut conn = Conn::new(self.opts.clone()).await.map_err(lost)?;
            let killed = conn.query_drop(format!("KILL QUERY {}", self.id)).await;
            let _ = conn.disconnect().await;
            killed.map_err(|e| failure(e, b""))
        };
        tokio::time::timeout(self.timeout, kill)
            .await
            .map_err(|_| DbError::Lost("the server did not answer".to_owned()))?
    }
}

fn opts(options: &Options, addresses: &[SocketAddr], encrypt: bool) -> OptsBuilder {
    let port = addresses.first().map_or(options.port, SocketAddr::port);
    let ips: Vec<_> = addresses.iter().map(SocketAddr::ip).collect();
    let text = |s: &str| (!s.is_empty()).then(|| s.to_owned());
    OptsBuilder::default()
        .ip_or_hostname(options.host.clone())
        .resolved_ips(Some(ips))
        .tcp_port(port)
        .user(text(&options.username))
        .pass(text(&options.password))
        .db_name(text(&options.database))
        // The path of the server's own socket must not be looked for here:
        // through a tunnel it is another computer's.
        .prefer_socket(false)
        .stmt_cache_size(0)
        .client_found_rows(true)
        .tcp_keepalive(Some(Duration::from_secs(30)))
        .connect_attribute("program_name", "Cipi")
        .ssl_opts(encrypt.then(|| ssl(options)))
}

fn ssl(options: &Options) -> SslOpts {
    let ssl = SslOpts::default();
    if options.tls != Tls::Verify {
        return ssl
            .with_danger_accept_invalid_certs(true)
            .with_danger_skip_domain_validation(true);
    }
    let extra = CertificateDer::pem_slice_iter(&options.extra_roots).flatten();
    let roots = tls::system_roots()
        .iter()
        .cloned()
        .chain(extra)
        .filter(|cert| RootCertStore::empty().add(cert.clone()).is_ok())
        .map(|cert| cert.to_vec().into())
        .collect();
    ssl.with_root_certs(roots)
}

/// Whether a failed attempt says something about TLS, so [`Tls::Prefer`] goes
/// on without it.
fn is_about_tls(error: &Error) -> bool {
    matches!(
        error,
        Error::Driver(DriverError::NoClientSslFlagFromServer) | Error::Io(IoError::Tls(_))
    ) || matches!(error, Error::Io(IoError::Io(e))
        if e.kind() == std::io::ErrorKind::InvalidData || e.to_string().contains("certificate"))
}

/// Connects.
pub(crate) async fn connect(options: &Options, addresses: &[SocketAddr]) -> Result<Mysql, DbError> {
    tls::set_default_provider();
    let shown_as = format!("{}:{}", options.host, options.port);
    let attempt = |encrypt: bool| {
        let opts: Opts = opts(options, addresses, encrypt).into();
        let shown_as = shown_as.clone();
        async move {
            match tokio::time::timeout(options.connect_timeout, Conn::new(opts.clone())).await {
                Ok(Ok(conn)) => Ok((conn, opts)),
                Ok(Err(e)) => Err((is_about_tls(&e), connect_error(e, &shown_as))),
                Err(_) => Err((false, timed_out(&shown_as, options.connect_timeout))),
            }
        }
    };
    let (conn, opts, encrypted) = match attempt(options.tls != Tls::Off).await {
        Ok((conn, opts)) => (conn, opts, options.tls != Tls::Off),
        Err((true, _)) if options.tls == Tls::Prefer => {
            let (conn, opts) = attempt(false).await.map_err(|(_, e)| e)?;
            (conn, opts, false)
        }
        Err((_, e)) => return Err(e),
    };
    let canceller = Arc::new(Killer {
        opts,
        id: conn.id(),
        timeout: options.connect_timeout,
    });
    let mut me = Mysql {
        conn,
        server: Server {
            engine: options.engine,
            version: String::new(),
            user: String::new(),
            database: options.database.clone(),
            encrypted,
        },
        canceller,
    };
    me.greet(options.read_only).await?;
    Ok(me)
}

impl Mysql {
    async fn attempt(
        &mut self,
        sql: &[u8],
        params: &[Value],
        sink: &mut dyn Sink,
    ) -> Result<Done, DbError> {
        let killer = Arc::clone(&self.canceller);
        if params.is_empty() {
            let result = self
                .conn
                .query_iter(sql)
                .await
                .map_err(|e| failure(e, sql))?;
            read(result, sql, &killer, sink).await
        } else {
            let params = Params::Positional(params.iter().map(value::to_param).collect());
            let result = self
                .conn
                .exec_iter(sql, params)
                .await
                .map_err(|e| failure(e, sql))?;
            read(result, sql, &killer, sink).await
        }
    }

    async fn greet(&mut self, read_only: bool) -> Result<(), DbError> {
        if read_only {
            self.conn
                .query_drop("SET SESSION TRANSACTION READ ONLY")
                .await
                .map_err(|e| failure(e, b""))?;
        }
        let row: Option<(String, String)> = self
            .conn
            .query_first("SELECT VERSION(), CURRENT_USER()")
            .await
            .map_err(|e| failure(e, b""))?;
        let (version, user) = row.unwrap_or_default();
        self.server.engine = if version.contains("MariaDB") {
            Engine::Mariadb
        } else {
            Engine::Mysql
        };
        version
            .split_once("-MariaDB")
            .map_or(version.as_str(), |(number, _)| number)
            .trim_start_matches("5.5.5-")
            .clone_into(&mut self.server.version);
        self.server.user = user;
        Ok(())
    }
}

#[async_trait]
impl Connection for Mysql {
    fn server(&self) -> &Server {
        &self.server
    }

    fn canceller(&self) -> Arc<dyn Cancel> {
        Arc::clone(&self.canceller) as Arc<dyn Cancel>
    }

    fn transaction(&self) -> Transaction {
        let open = self.conn.last_ok_packet().is_some_and(|ok| {
            ok.status_flags()
                .contains(StatusFlags::SERVER_STATUS_IN_TRANS)
        });
        if open {
            Transaction::Open
        } else {
            Transaction::None
        }
    }

    /// After an error the server is asked again whether the transaction is still
    /// open: a deadlock ends it, a typo does not.
    async fn run(
        &mut self,
        sql: &[u8],
        params: &[Value],
        sink: &mut dyn Sink,
    ) -> Result<Done, DbError> {
        let result = self.attempt(sql, params, sink).await;
        if matches!(result, Err(DbError::Server(_) | DbError::Cancelled)) {
            self.conn.ping().await.map_err(lost)?;
        }
        result
    }
}

/// Hands every result set over. When the sink has enough, the statement is
/// killed and what was already on its way is thrown away.
async fn read<P: Protocol + Send + Sync + 'static>(
    mut result: QueryResult<'_, 'static, P>,
    sql: &[u8],
    killer: &Killer,
    sink: &mut dyn Sink,
) -> Result<Done, DbError> {
    let mut done = Done::default();
    while let Some(columns) = result.columns() {
        let mut batch = Batch::default();
        let mut outcome = Ok(Flow::More);
        if columns.is_empty() {
            result.next().await.map_err(|e| failure(e, sql))?;
            done.affected = Some(result.affected_rows());
            done.last_id = result
                .last_insert_id()
                .filter(|id| *id != 0)
                .map(|id| id.to_string());
        } else {
            let described: Vec<_> = columns.iter().map(value::describe).collect();
            outcome = sink.columns(&described).await.map(|()| Flow::More);
            while let Ok(Flow::More) = outcome {
                let row = result.next().await.map_err(|e| failure(e, sql))?;
                let ended = row.is_none();
                let full = row.is_some_and(|row| batch.push(value::from_row(row, &columns)));
                if full || (ended && !batch.is_empty()) {
                    outcome = sink.rows(batch.take()).await;
                }
                if ended {
                    break;
                }
            }
        }
        let info = result.info().into_owned();
        if !info.is_empty() {
            done.notes.push(info);
        }
        match outcome {
            Ok(Flow::More) => {}
            enough => {
                if !result.is_empty() {
                    let _ = killer.cancel().await;
                    let _ = result.drop_result().await;
                }
                enough?;
                done.stopped = true;
                return Ok(done);
            }
        }
    }
    if result.warnings() > 0 {
        done.notes.push(format!("Warnings: {}", result.warnings()));
    }
    Ok(done)
}

fn lost(error: Error) -> DbError {
    DbError::Lost(match error {
        Error::Io(IoError::Io(e)) => e.to_string(),
        other => other.to_string(),
    })
}

fn failure(error: Error, sql: &[u8]) -> DbError {
    match error {
        // Query execution was interrupted.
        Error::Server(e) if e.code == 1317 => DbError::Cancelled,
        Error::Server(e) => DbError::Server(Box::new(ServerError {
            position: position(&e.message, sql),
            message: e.message,
            code: e.code.to_string(),
            ..ServerError::default()
        })),
        Error::Driver(DriverError::ConnectionClosed) => {
            DbError::Lost("the server closed it".to_owned())
        }
        Error::Driver(
            e @ (DriverError::StmtParamsMismatch { .. } | DriverError::LocalInfile(_)),
        ) => DbError::Invalid(e.to_string()),
        other => lost(other),
    }
}

fn connect_error(error: Error, shown_as: &str) -> DbError {
    match error {
        Error::Driver(DriverError::NoClientSslFlagFromServer) => tls::no_tls(),
        Error::Io(IoError::Tls(e)) => tls::tls_error(&e.to_string()),
        Error::Io(IoError::Io(e)) if e.to_string().contains("certificate") => {
            tls::tls_error(&e.to_string())
        }
        Error::Io(IoError::Io(e)) => reach_error(shown_as, &e),
        Error::Server(e) => DbError::Connect {
            // 1044 and 1049: no such database, or not for this user.
            stage: if matches!(e.code, 1044 | 1049) {
                Stage::Database
            } else {
                Stage::SignIn
            },
            message: e.message,
            code: e.code.to_string(),
        },
        other => DbError::connect(Stage::SignIn, other.to_string()),
    }
}

/// Where a syntax error is: the server quotes the text it stopped at and
/// counts its line.
fn position(message: &str, sql: &[u8]) -> Option<u32> {
    let sql = std::str::from_utf8(sql).ok()?;
    let (_, rest) = message.split_once("near '")?;
    let (near, line) = rest.rsplit_once("' at line ")?;
    let line: usize = line.trim().parse().ok()?;
    let start: usize = sql
        .split_inclusive('\n')
        .take(line.checked_sub(1)?)
        .map(str::len)
        .sum();
    let tail = sql.get(start..)?;
    let offset = if near.is_empty() {
        tail.len()
    } else {
        tail.find(near)?
    };
    let before = sql.get(..start + offset)?;
    u32::try_from(before.chars().count() + 1).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_syntax_error_is_placed_in_the_statement() {
        for (message, sql, at) in [
            ("… near 'FORM t' at line 1", "SELECT * FORM t", Some(10)),
            ("… near 'x)' at line 2", "SELECT é, x\nFROM (x)", Some(19)),
            ("… near '' at line 1", "SELECT", Some(7)),
            ("Unknown column 'a' in 'field list'", "SELECT a", None),
            ("… near 'gone' at line 9", "SELECT 1", None),
        ] {
            assert_eq!(position(message, sql.as_bytes()), at, "{message}");
        }
    }
}
