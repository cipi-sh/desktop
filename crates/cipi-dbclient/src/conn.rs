use std::sync::Arc;

use async_trait::async_trait;
use serde::Serialize;

use crate::error::DbError;
use crate::options::Engine;
use crate::value::{Column, Row, Value};

/// Who answered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Server {
    /// The engine it really is: a `MariaDB` server saved as `MySQL` says so here.
    pub engine: Engine,
    /// Its version, e.g. `8.0.46` or `10.11.14-MariaDB`.
    pub version: String,
    /// The user it signed in.
    pub user: String,
    /// The database in use; empty for none.
    pub database: String,
    /// Whether the connection to the server itself is encrypted.
    pub encrypted: bool,
}

/// Whether a transaction is open on a connection.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Transaction {
    /// Every statement stands on its own.
    #[default]
    None,
    /// Changes wait for a commit.
    Open,
    /// A statement failed, and only a rollback helps (`PostgreSQL`).
    Failed,
}

/// What a statement did, besides its rows.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Done {
    /// Rows changed, for statements that change rows.
    pub affected: Option<u64>,
    /// The last automatic id (`MySQL`, `SQLite`).
    pub last_id: Option<String>,
    /// What the server says about it: a command tag, warnings, notices.
    pub notes: Vec<String>,
    /// Whether the rows were cut short because the reader had enough.
    pub stopped: bool,
}

/// Whether a reader wants more rows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Flow {
    /// Go on.
    More,
    /// That is enough: the statement stops on the server.
    Stop,
}

/// Receives the rows of a statement as they arrive. The next batch waits until
/// the last one is taken, so a slow reader slows the server down and memory
/// stays small.
#[async_trait]
pub trait Sink: Send {
    /// A result set begins. A stored procedure can have several.
    async fn columns(&mut self, columns: &[Column]) -> Result<(), DbError>;
    /// Some of its rows.
    async fn rows(&mut self, rows: Vec<Row>) -> Result<Flow, DbError>;
}

/// Stops the statement a connection is running, on the server.
#[async_trait]
pub trait Cancel: Send + Sync {
    /// Asks the server to stop; the statement then fails.
    async fn cancel(&self) -> Result<(), DbError>;
}

/// One open connection to an SQL database.
#[async_trait]
pub trait Connection: Send {
    /// Who answered.
    fn server(&self) -> &Server;

    /// What stops a running statement, from anywhere.
    fn canceller(&self) -> Arc<dyn Cancel>;

    /// Whether a transaction is open.
    fn transaction(&self) -> Transaction;

    /// Runs one statement. `params` are bound to its placeholders, never
    /// written into it. A sink that fails or has enough stops the statement.
    async fn run(
        &mut self,
        sql: &[u8],
        params: &[Value],
        sink: &mut dyn Sink,
    ) -> Result<Done, DbError>;

    /// Starts a `COPY … FROM STDIN`, the way `PostgreSQL` dumps carry rows.
    async fn copy_start(&mut self, _sql: &[u8]) -> Result<(), DbError> {
        Err(DbError::Unsupported(
            "COPY FROM STDIN is PostgreSQL's: this dump is for another engine.".to_owned(),
        ))
    }

    /// Sends some of its rows.
    async fn copy_data(&mut self, _data: Vec<u8>) -> Result<(), DbError> {
        Err(DbError::invalid("No COPY is running"))
    }

    /// Ends it, and returns how many rows were written.
    async fn copy_end(&mut self) -> Result<Done, DbError> {
        Err(DbError::invalid("No COPY is running"))
    }
}

/// How many rows, or bytes, a driver collects before handing them over.
const BATCH_ROWS: usize = 500;
const BATCH_BYTES: usize = 1 << 20;

/// Collects rows into batches for a [`Sink`].
#[derive(Default)]
pub(crate) struct Batch {
    rows: Vec<Row>,
    weight: usize,
}

impl Batch {
    /// Adds a row; true when it is time to hand the batch over.
    pub(crate) fn push(&mut self, row: Row) -> bool {
        self.weight += row.iter().map(Value::weight).sum::<usize>();
        self.rows.push(row);
        self.rows.len() >= BATCH_ROWS || self.weight >= BATCH_BYTES
    }

    pub(crate) fn take(&mut self) -> Vec<Row> {
        self.weight = 0;
        std::mem::take(&mut self.rows)
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }
}

/// A result set in memory.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ResultSet {
    /// Its columns.
    pub columns: Vec<Column>,
    /// Its rows.
    pub rows: Vec<Row>,
    /// Whether there were more rows than asked for.
    pub more: bool,
}

/// Keeps the first rows of every result set.
#[derive(Debug, Default)]
pub struct Collect {
    limit: Option<usize>,
    /// The result sets so far.
    pub sets: Vec<ResultSet>,
}

impl Collect {
    /// Keeps up to `limit` rows of each result set.
    #[must_use]
    pub fn first(limit: usize) -> Self {
        Self {
            limit: Some(limit),
            sets: Vec::new(),
        }
    }
}

#[async_trait]
impl Sink for Collect {
    async fn columns(&mut self, columns: &[Column]) -> Result<(), DbError> {
        self.sets.push(ResultSet {
            columns: columns.to_vec(),
            ..ResultSet::default()
        });
        Ok(())
    }

    async fn rows(&mut self, mut rows: Vec<Row>) -> Result<Flow, DbError> {
        let Some(set) = self.sets.last_mut() else {
            return Ok(Flow::More);
        };
        let room = self
            .limit
            .map_or(usize::MAX, |limit| limit.saturating_sub(set.rows.len()));
        let more = rows.len() > room;
        rows.truncate(room);
        set.rows.append(&mut rows);
        set.more |= more;
        Ok(if more { Flow::Stop } else { Flow::More })
    }
}

/// Runs a statement and returns the rows of its first result set.
pub async fn fetch(
    conn: &mut dyn Connection,
    sql: &str,
    params: &[Value],
) -> Result<Vec<Row>, DbError> {
    let mut all = Collect::default();
    conn.run(sql.as_bytes(), params, &mut all).await?;
    Ok(all
        .sets
        .into_iter()
        .next()
        .map(|s| s.rows)
        .unwrap_or_default())
}

/// Runs a statement for what it does.
pub async fn execute(
    conn: &mut dyn Connection,
    sql: &str,
    params: &[Value],
) -> Result<Done, DbError> {
    conn.run(sql.as_bytes(), params, &mut Collect::first(0))
        .await
}

/// Reads a row by position, without caring how a server types its catalog.
pub(crate) trait RowExt {
    fn text(&self, i: usize) -> String;
    fn opt(&self, i: usize) -> Option<String>;
    fn number(&self, i: usize) -> Option<u64>;
    fn flag(&self, i: usize) -> bool;
}

impl RowExt for Row {
    fn text(&self, i: usize) -> String {
        self.opt(i).unwrap_or_default()
    }

    fn opt(&self, i: usize) -> Option<String> {
        match self.get(i)? {
            Value::Bytes(bytes) => Some(String::from_utf8_lossy(bytes).into_owned()),
            value => value.to_text(),
        }
    }

    fn number(&self, i: usize) -> Option<u64> {
        self.opt(i)?.parse().ok()
    }

    fn flag(&self, i: usize) -> bool {
        matches!(
            self.opt(i).as_deref(),
            Some("1" | "t" | "true" | "YES" | "yes")
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn collecting_stops_only_when_there_is_more() {
        let columns = [Column::new("n", "int", crate::value::Kind::Integer)];
        for (sent, limit, kept, more, flow) in [
            (3, 5, 3, false, Flow::More),
            (5, 5, 5, false, Flow::More),
            (6, 5, 5, true, Flow::Stop),
        ] {
            let mut sink = Collect::first(limit);
            sink.columns(&columns).await.unwrap();
            let rows = (0..sent).map(|n| vec![Value::Int(n)]).collect();
            assert_eq!(sink.rows(rows).await.unwrap(), flow);
            assert_eq!((sink.sets[0].rows.len(), sink.sets[0].more), (kept, more));
        }
    }
}
