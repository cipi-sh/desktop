//! `SQLite`, on a thread of its own per connection.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use rusqlite::types::{Assign, ValueRef};
use rusqlite::{ffi, InterruptHandle, OpenFlags};
use tokio::sync::{mpsc, oneshot};

use crate::conn::{Batch, Cancel, Connection, Done, Flow, Server, Sink, Transaction};
use crate::error::{DbError, ServerError, Stage};
use crate::options::{Engine, Options};
use crate::value::{Column, Kind, Row, Value};

/// An open database file.
pub(crate) struct Sqlite {
    jobs: mpsc::Sender<Job>,
    server: Server,
    interrupt: Arc<Interrupt>,
    transaction: Transaction,
}

struct Interrupt(InterruptHandle);

#[async_trait]
impl Cancel for Interrupt {
    async fn cancel(&self) -> Result<(), DbError> {
        self.0.interrupt();
        Ok(())
    }
}

/// One statement for the thread, and where its rows go.
struct Job {
    sql: Vec<u8>,
    params: Vec<Value>,
    out: mpsc::Sender<Event>,
}

enum Event {
    Columns(Vec<Column>),
    Rows(Vec<Row>),
    End(Result<Done, DbError>, Transaction),
}

/// Opens the file. It has to exist: a typo must not leave an empty database.
pub(crate) async fn connect(options: &Options) -> Result<Sqlite, DbError> {
    let path = options.path.clone();
    let read_only = options.read_only;
    let (jobs, mut inbox) = mpsc::channel::<Job>(1);
    let (ready, opened) = oneshot::channel();
    std::thread::Builder::new()
        .name("sqlite".to_owned())
        .spawn(move || {
            let conn = match open(&path, read_only) {
                Ok(conn) => conn,
                Err(e) => {
                    let _ = ready.send(Err(e));
                    return;
                }
            };
            let _ = ready.send(Ok(conn.get_interrupt_handle()));
            while let Some(job) = inbox.blocking_recv() {
                let result = work(&conn, &job);
                let transaction = if conn.is_autocommit() {
                    Transaction::None
                } else {
                    Transaction::Open
                };
                let _ = job.out.blocking_send(Event::End(result, transaction));
            }
        })
        .map_err(|e| DbError::Lost(e.to_string()))?;
    let handle = opened
        .await
        .map_err(|_| DbError::Lost("its thread ended".to_owned()))??;
    Ok(Sqlite {
        jobs,
        server: Server {
            engine: Engine::Sqlite,
            version: rusqlite::version().to_owned(),
            user: String::new(),
            database: "main".to_owned(),
            encrypted: false,
        },
        interrupt: Arc::new(Interrupt(handle)),
        transaction: Transaction::None,
    })
}

/// `~/x` as a path in the home directory.
#[must_use]
pub fn expand_home(path: &str) -> PathBuf {
    match (path.strip_prefix("~/"), std::env::var_os("HOME")) {
        (Some(rest), Some(home)) => Path::new(&home).join(rest),
        _ => PathBuf::from(path),
    }
}

fn open(path: &Path, read_only: bool) -> Result<rusqlite::Connection, DbError> {
    let failed = |message: String| DbError::connect(Stage::Reach, message);
    if path.as_os_str().is_empty() {
        return Err(failed("Choose the database file".to_owned()));
    }
    let shown = path.display();
    if !path.exists() {
        return Err(failed(format!("There is no file at {shown}")));
    }
    if path.is_dir() {
        return Err(failed(format!("{shown} is a folder")));
    }
    let access = if read_only {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    } else {
        OpenFlags::SQLITE_OPEN_READ_WRITE
    };
    let conn =
        rusqlite::Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_NO_MUTEX | access)
            .map_err(|e| failed(format!("{shown} could not be opened: {e}")))?;
    conn.busy_timeout(Duration::from_secs(5))
        .and_then(|()| conn.pragma_update(None, "foreign_keys", true))
        .and_then(|()| conn.pragma_update(None, "query_only", read_only))
        .and_then(|()| conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(())))
        .map_err(|e| failed(format!("{shown} is not an SQLite database: {e}")))?;
    Ok(conn)
}

struct Param<'a>(&'a Value);

impl rusqlite::ToSql for Param<'_> {
    fn to_sql(&self, assign: Assign<'_>) -> rusqlite::Result<()> {
        match self.0 {
            Value::Null => ValueRef::Null,
            Value::Int(n) => ValueRef::Integer(*n),
            Value::Real(n) => ValueRef::Real(*n),
            Value::Text(text) => ValueRef::Text(text.as_bytes()),
            Value::Bytes(bytes) => ValueRef::Blob(bytes),
        }
        .to_sql(assign)
    }
}

/// Runs a statement, sending its rows as long as someone takes them. The rows
/// it changed are its own: what its triggers did is not counted.
fn work(conn: &rusqlite::Connection, job: &Job) -> Result<Done, DbError> {
    let sql = String::from_utf8_lossy(&job.sql);
    let before = conn.total_changes();
    let mut statement = conn.prepare(&sql).map_err(|e| failure(&e, &sql))?;
    let columns: Vec<Column> = statement
        .columns()
        .map(|c| {
            let type_name = c.decl_type().unwrap_or_default().to_lowercase();
            let kind = Kind::of_type(&type_name);
            Column::new(c.name(), type_name, kind)
        })
        .collect();
    let width = columns.len();
    let params = rusqlite::params_from_iter(job.params.iter().map(Param));
    let mut done = Done::default();
    if width > 0 {
        let _ = job.out.blocking_send(Event::Columns(columns));
    }
    let mut rows = statement.query(params).map_err(|e| failure(&e, &sql))?;
    let mut batch = Batch::default();
    while let Some(row) = rows.next().map_err(|e| failure(&e, &sql))? {
        let values = (0..width)
            .map(|i| row.get_ref(i).map(from_ref))
            .collect::<Result<Row, _>>()
            .map_err(|e| failure(&e, &sql))?;
        if batch.push(values) && job.out.blocking_send(Event::Rows(batch.take())).is_err() {
            done.stopped = true;
            return Ok(done);
        }
    }
    drop(rows);
    if !batch.is_empty() {
        let _ = job.out.blocking_send(Event::Rows(batch.take()));
    }
    let changed = if conn.total_changes() > before {
        conn.changes()
    } else {
        0
    };
    if width == 0 || changed > 0 {
        done.affected = Some(changed);
    }
    let inserts = sql
        .trim_start()
        .get(..6)
        .is_some_and(|word| word.eq_ignore_ascii_case("insert"));
    if changed > 0 && inserts {
        done.last_id = Some(conn.last_insert_rowid().to_string());
    }
    Ok(done)
}

fn from_ref(value: ValueRef<'_>) -> Value {
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(n) => Value::Int(n),
        ValueRef::Real(n) => Value::Real(n),
        ValueRef::Text(text) => Value::from_utf8_or_bytes(text.to_vec()),
        ValueRef::Blob(bytes) => Value::Bytes(bytes.to_vec()),
    }
}

fn failure(error: &rusqlite::Error, sql: &str) -> DbError {
    let (code, message, offset) = match error {
        rusqlite::Error::SqliteFailure(e, message) => (
            e.extended_code,
            message.clone().unwrap_or_else(|| e.to_string()),
            None,
        ),
        rusqlite::Error::SqlInputError {
            error, msg, offset, ..
        } => (
            error.extended_code,
            msg.clone(),
            usize::try_from(*offset).ok(),
        ),
        other => return DbError::Invalid(other.to_string()),
    };
    if code.get() == ffi::SQLITE_INTERRUPT {
        return DbError::Cancelled;
    }
    DbError::Server(Box::new(ServerError {
        message,
        code: code.to_string(),
        position: offset
            .and_then(|at| sql.get(..at))
            .and_then(|before| u32::try_from(before.chars().count() + 1).ok()),
        ..ServerError::default()
    }))
}

#[async_trait]
impl Connection for Sqlite {
    fn server(&self) -> &Server {
        &self.server
    }

    fn canceller(&self) -> Arc<dyn Cancel> {
        Arc::clone(&self.interrupt) as Arc<dyn Cancel>
    }

    fn transaction(&self) -> Transaction {
        self.transaction
    }

    async fn run(
        &mut self,
        sql: &[u8],
        params: &[Value],
        sink: &mut dyn Sink,
    ) -> Result<Done, DbError> {
        let gone = || DbError::Lost("its thread ended".to_owned());
        let (out, mut events) = mpsc::channel(2);
        let job = Job {
            sql: sql.to_vec(),
            params: params.to_vec(),
            out,
        };
        self.jobs.send(job).await.map_err(|_| gone())?;
        let mut outcome = Ok(Flow::More);
        loop {
            match events.recv().await.ok_or_else(gone)? {
                Event::Columns(columns) => {
                    outcome = sink.columns(&columns).await.map(|()| Flow::More);
                }
                Event::Rows(rows) => {
                    if matches!(outcome, Ok(Flow::More)) {
                        outcome = sink.rows(rows).await;
                    }
                }
                Event::End(result, transaction) => {
                    self.transaction = transaction;
                    let stopped = outcome? == Flow::Stop;
                    return match result {
                        Err(DbError::Cancelled) if stopped => Ok(Done {
                            stopped,
                            ..Done::default()
                        }),
                        Ok(mut done) => {
                            done.stopped |= stopped;
                            Ok(done)
                        }
                        Err(e) => Err(e),
                    };
                }
            }
            if !matches!(outcome, Ok(Flow::More)) {
                self.interrupt.0.interrupt();
            }
        }
    }
}
