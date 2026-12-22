//! Running what an SQL editor holds: one statement or many, with a result for
//! each.

use std::time::Instant;

use serde::Serialize;

use crate::conn::{Collect, Connection, Done, Transaction};
use crate::error::{DbError, ServerError};
use crate::options::Engine;
use crate::sql::classify::{classify, Effect, Verdict};
use crate::sql::dialect::Dialect;
use crate::sql::split::split;
use crate::value::{Cell, Column};

/// A statement of a text, and what it would do.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    /// The statement.
    pub sql: String,
    /// Where it starts, as an editor counts: in UTF-16 units.
    pub start: usize,
    /// Where it ends, its delimiter included.
    pub end: usize,
    /// The line it starts at, from 1.
    pub line: u64,
    /// What it does.
    #[serde(flatten)]
    pub verdict: Verdict,
}

/// The statements of a text, for "run this one" and for the questions to ask
/// before running them.
#[must_use]
pub fn read(dialect: Dialect, text: &str) -> Vec<Found> {
    let mut at = 0;
    let mut units = 0;
    let mut place = |to: u64| {
        let to = usize::try_from(to).unwrap_or(usize::MAX);
        units += text.get(at..to).map_or(0, |s| s.encode_utf16().count());
        at = to;
        units
    };
    split(dialect, text)
        .into_iter()
        .map(|statement| {
            let sql = String::from_utf8_lossy(&statement.sql).into_owned();
            Found {
                start: place(statement.start),
                end: place(statement.end),
                line: statement.line,
                verdict: classify(dialect, &sql),
                sql,
            }
        })
        .collect()
}

/// What a statement gave.
#[derive(Debug, Clone, Serialize)]
pub struct Outcome {
    /// The statement.
    pub sql: String,
    /// Its result sets.
    pub sets: Vec<Set>,
    /// What it changed, and what the server says about it.
    pub done: Done,
    /// Why it failed, if it did.
    pub error: Option<Failure>,
    /// How long it took until its last row, in milliseconds.
    pub took_ms: f64,
}

/// A failure, with everything the server says about it.
#[derive(Debug, Clone, Serialize)]
pub struct Failure {
    /// A stable word, e.g. `server`, `cancelled`, `lost`.
    pub code: &'static str,
    /// What happened.
    pub message: String,
    /// The server's own details.
    pub server: Option<ServerError>,
}

impl From<&DbError> for Failure {
    fn from(error: &DbError) -> Self {
        Self {
            code: error.code(),
            message: error.to_string(),
            server: match error {
                DbError::Server(server) => Some((**server).clone()),
                _ => None,
            },
        }
    }
}

/// A result set, long values cut.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Set {
    /// Its columns.
    pub columns: Vec<Column>,
    /// Its first rows.
    pub rows: Vec<Vec<Cell>>,
    /// Whether there were more.
    pub more: bool,
}

/// Every statement's outcome, and where the connection stands after them.
#[derive(Debug, Clone, Serialize)]
pub struct Ran {
    /// One for each statement that ran: the first failure is the last.
    pub outcomes: Vec<Outcome>,
    /// Whether changes wait for a commit.
    pub transaction: Transaction,
    /// The database in use, when a statement may have changed it.
    pub database: Option<String>,
}

/// Runs statements one after the other, and stops at the first that fails.
/// Keeps up to `limit` rows of each.
pub async fn run(
    conn: &mut dyn Connection,
    dialect: Dialect,
    statements: &[String],
    limit: usize,
) -> Ran {
    let mut outcomes = Vec::new();
    let mut moved = false;
    for sql in statements {
        let started = Instant::now();
        let mut rows = Collect::first(limit);
        let result = conn.run(sql.as_bytes(), &[], &mut rows).await;
        let took_ms = started.elapsed().as_secs_f64() * 1000.0;
        let (done, error) = match result {
            Ok(done) => (done, None),
            Err(error) => (Done::default(), Some(Failure::from(&error))),
        };
        moved |= dialect == Dialect::Mysql && classify(dialect, sql).verb == "USE";
        let failed = error.is_some();
        outcomes.push(Outcome {
            sql: sql.clone(),
            sets: rows.sets.into_iter().map(Set::from).collect(),
            done,
            error,
            took_ms,
        });
        if failed {
            break;
        }
    }
    let database = if moved {
        let rows = crate::conn::fetch(conn, "SELECT DATABASE()", &[]).await;
        rows.ok().and_then(|rows| rows.first()?.first()?.to_text())
    } else {
        None
    };
    Ran {
        outcomes,
        transaction: conn.transaction(),
        database,
    }
}

impl From<crate::conn::ResultSet> for Set {
    fn from(set: crate::conn::ResultSet) -> Self {
        Self {
            columns: set.columns,
            rows: set
                .rows
                .into_iter()
                .map(|row| row.into_iter().map(|v| Cell::preview(v, None)).collect())
                .collect(),
            more: set.more,
        }
    }
}

/// The statement that shows how the server would run another. With `measure`
/// it runs it to see: only for one that reads, where the engine can.
pub fn explain(engine: Engine, sql: &str, measure: bool) -> Result<String, DbError> {
    let dialect = engine
        .dialect()
        .ok_or_else(|| DbError::Unsupported("Redis has no plans to show.".to_owned()))?;
    let verdict = classify(dialect, sql);
    if measure && verdict.effect != Effect::Read {
        return Err(DbError::invalid(
            "Measuring runs the statement, and this one changes something",
        ));
    }
    Ok(match (engine, measure) {
        (Engine::Sqlite, _) => format!("EXPLAIN QUERY PLAN {sql}"),
        (Engine::Postgres, true) => format!("EXPLAIN (ANALYZE, BUFFERS) {sql}"),
        (Engine::Mariadb, true) => format!("ANALYZE {sql}"),
        (_, true) => format!("EXPLAIN ANALYZE {sql}"),
        (_, false) => format!("EXPLAIN {sql}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statements_are_placed_as_an_editor_counts() {
        let text = "SELECT '😀é';\n\nDELETE FROM a;";
        let found = read(Dialect::Mysql, text);
        let units: Vec<u16> = text.encode_utf16().collect();
        let at = |f: &Found| String::from_utf16(&units[f.start..f.end]).unwrap();
        assert_eq!(
            found.iter().map(at).collect::<Vec<_>>(),
            ["SELECT '😀é';", "DELETE FROM a;"]
        );
        assert_eq!(found[1].line, 3);
        assert!(found[1].verdict.danger.is_some());
    }

    #[test]
    fn measuring_never_changes_anything() {
        assert!(explain(Engine::Postgres, "DELETE FROM a", true).is_err());
        assert_eq!(
            explain(Engine::Sqlite, "SELECT 1", false).unwrap(),
            "EXPLAIN QUERY PLAN SELECT 1"
        );
    }
}
