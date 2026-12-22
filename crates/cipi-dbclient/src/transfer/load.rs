use std::path::Path;
use std::time::Instant;

use serde::{Deserialize, Serialize};

use super::files::Input;
use super::Reporter;
use crate::conn::{execute, Connection, Transaction};
use crate::error::DbError;
use crate::sql::classify::{classify, Effect};
use crate::sql::dialect::Dialect;
use crate::sql::split::{Piece, Splitter, Statement};

/// How an SQL file is run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct LoadOptions {
    /// All of it or nothing, where the engine can take back tables too
    /// (`PostgreSQL`, `SQLite`).
    pub transaction: bool,
    /// Whether to go on after a statement that fails.
    pub keep_going: bool,
    /// Whether to leave out what would create or choose another database, so
    /// that everything lands in the one that was picked.
    pub stay: bool,
}

/// What an import did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Loaded {
    /// The statements that ran.
    pub statements: u64,
    /// The rows they changed.
    pub rows: u64,
    /// The statements left out, for [`LoadOptions::stay`].
    pub skipped: Vec<String>,
    /// How many statements failed, for [`LoadOptions::keep_going`].
    pub failed: u64,
    /// The first of them.
    pub problems: Vec<Problem>,
    /// How long it took, in milliseconds.
    pub took_ms: u64,
}

/// A statement that failed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Problem {
    /// The line it starts at.
    pub line: u64,
    /// Its start.
    pub statement: String,
    /// Why.
    pub message: String,
}

/// More problems than this only repeat themselves.
const PROBLEMS: usize = 50;

/// The start of a statement, to recognise it by.
fn start_of(sql: &[u8]) -> String {
    let text = String::from_utf8_lossy(sql.get(..400).unwrap_or(sql));
    let mut start: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if let Some((end, _)) = start.char_indices().nth(160) {
        start.truncate(end);
        start.push('…');
    }
    start
}

/// What a look at the start of a file says about it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Inspected {
    /// Its size on disk.
    pub size: u64,
    /// The first statements.
    pub first: Vec<String>,
    /// The database it creates or chooses by itself.
    pub database: Option<String>,
    /// What it does to what is there, e.g. `drops the table orders`.
    pub drops: Vec<String>,
}

/// Looks at the first piece of an SQL file.
pub async fn inspect(dialect: Dialect, path: &Path) -> Result<Inspected, DbError> {
    let mut input = Input::open(path).await?;
    let mut found = Inspected {
        size: input.size,
        ..Inspected::default()
    };
    let mut splitter = Splitter::new(dialect);
    if let Some(chunk) = input.next().await? {
        splitter.feed(strip_mark(&chunk));
    }
    while let Some(piece) = splitter.next_piece() {
        let Piece::Statement(statement) = piece else {
            continue;
        };
        let sql = String::from_utf8_lossy(&statement.sql);
        if found.first.len() < 5 {
            found.first.push(start_of(&statement.sql));
        }
        if let Some(name) = chooses_database(dialect, &sql) {
            found.database.get_or_insert(name);
        }
        let danger = classify(dialect, &sql).danger;
        if found.drops.len() < 100 {
            found.drops.extend(danger);
        }
    }
    Ok(found)
}

fn strip_mark(chunk: &[u8]) -> &[u8] {
    chunk.strip_prefix(b"\xef\xbb\xbf").unwrap_or(chunk)
}

/// The database that a `USE` or a `CREATE DATABASE` is about.
fn chooses_database(dialect: Dialect, sql: &str) -> Option<String> {
    let start = sql.get(..200).unwrap_or(sql);
    let words: Vec<_> = crate::sql::lex::tokens(dialect, start)
        .into_iter()
        .map(|(_, text)| text)
        .filter(|text| !text.starts_with("/*") && *text != "*/")
        .collect();
    let is = |i: usize, word: &str| words.get(i).is_some_and(|w| w.eq_ignore_ascii_case(word));
    let at = if is(0, "USE") && dialect == Dialect::Mysql {
        1
    } else if (is(0, "CREATE") || is(0, "DROP") || is(0, "ALTER"))
        && (is(1, "DATABASE") || (is(1, "SCHEMA") && dialect == Dialect::Mysql))
    {
        let skip = ["if", "not", "exists"];
        2 + words
            .iter()
            .skip(2)
            .take_while(|w| skip.contains(&w.to_ascii_lowercase().as_str()))
            .count()
    } else {
        return None;
    };
    Some(words.get(at)?.trim_matches(['`', '"']).to_owned())
}

/// Runs an SQL file, `.gz` or not, one statement after the other.
pub async fn load(
    conn: &mut dyn Connection,
    dialect: Dialect,
    path: &Path,
    options: LoadOptions,
    reporter: &mut Reporter,
) -> Result<Loaded, DbError> {
    let started = Instant::now();
    let mut input = Input::open(path).await?;
    reporter.total(Some(input.size));
    let whole = options.transaction && dialect != Dialect::Mysql;
    if whole {
        execute(conn, "BEGIN", &[]).await?;
    }
    let mut loading = Loading {
        conn,
        dialect,
        options,
        whole,
        copying: None,
        loaded: Loaded::default(),
    };
    let result = loading.all(&mut input, reporter).await;
    let mut loaded = loading.loaded;
    if let Err(error) = result {
        if conn.transaction() != Transaction::None {
            let _ = execute(conn, "ROLLBACK", &[]).await;
        }
        return Err(error);
    }
    if whole {
        execute(conn, "COMMIT", &[]).await?;
    }
    loaded.took_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    Ok(loaded)
}

struct Loading<'a> {
    conn: &'a mut dyn Connection,
    dialect: Dialect,
    options: LoadOptions,
    whole: bool,
    /// The COPY whose rows are being read: its place, and whether it runs.
    copying: Option<(u64, String, bool)>,
    loaded: Loaded,
}

impl Loading<'_> {
    async fn all(&mut self, input: &mut Input, reporter: &mut Reporter) -> Result<(), DbError> {
        let mut splitter = Splitter::new(self.dialect);
        let mut first = true;
        loop {
            while let Some(piece) = splitter.next_piece() {
                self.piece(piece, splitter.line()).await?;
                reporter.at(input.position());
            }
            match input.next().await? {
                Some(chunk) => {
                    let mark = std::mem::take(&mut first);
                    splitter.feed(if mark { strip_mark(&chunk) } else { &chunk });
                }
                None => break,
            }
        }
        splitter.finish();
        while let Some(piece) = splitter.next_piece() {
            self.piece(piece, splitter.line()).await?;
        }
        Ok(())
    }

    async fn piece(&mut self, piece: Piece, line: u64) -> Result<(), DbError> {
        match piece {
            Piece::Statement(statement) => self.statement(statement).await,
            Piece::CopyData(data) => match &self.copying {
                Some((_, _, true)) => self.conn.copy_data(data).await,
                _ => Ok(()),
            },
            Piece::CopyEnd => {
                let Some((line, sql, true)) = self.copying.take() else {
                    return Ok(());
                };
                let result = self.conn.copy_end().await;
                self.note(line, &sql, result.map(|done| done.affected))
            }
            Piece::Directive(text) => {
                let word = text.split_whitespace().next().unwrap_or_default();
                let chooses = matches!(word, "\\connect" | "\\c");
                if chooses && self.options.stay {
                    self.loaded.skipped.push(text);
                    return Ok(());
                }
                // DELIMITER is dealt with; the rest is about psql's own output.
                let harmless = self.dialect == Dialect::Mysql
                    || matches!(
                        word,
                        "\\restrict" | "\\unrestrict" | "\\echo" | "\\encoding"
                    );
                if harmless {
                    return Ok(());
                }
                let cause = DbError::Unsupported(format!("Only psql itself knows {word}."));
                self.note(line, &text, Err(cause))
            }
        }
    }

    async fn statement(&mut self, statement: Statement) -> Result<(), DbError> {
        let head = String::from_utf8_lossy(statement.sql.get(..2000).unwrap_or(&statement.sql));
        if self.options.stay && chooses_database(self.dialect, &head).is_some() {
            self.loaded.skipped.push(start_of(&statement.sql));
            return Ok(());
        }
        // The file's own transactions would end the one around all of it.
        if self.whole && classify(self.dialect, &head).effect == Effect::Transaction {
            return Ok(());
        }
        let from_file = self.dialect == Dialect::Postgres
            && head
                .get(..4)
                .is_some_and(|w| w.eq_ignore_ascii_case("copy"))
            && head.to_ascii_lowercase().contains("from stdin");
        if from_file {
            let sql = String::from_utf8_lossy(&statement.sql).into_owned();
            let started = self.conn.copy_start(&statement.sql).await;
            self.copying = Some((statement.line, sql.clone(), started.is_ok()));
            return match started {
                Ok(()) => Ok(()),
                Err(error) => self.note(statement.line, &sql, Err(error)),
            };
        }
        let mut nothing = crate::conn::Collect::first(0);
        let result = self.conn.run(&statement.sql, &[], &mut nothing).await;
        self.note(statement.line, &head, result.map(|done| done.affected))
    }

    fn note(
        &mut self,
        line: u64,
        sql: &str,
        result: Result<Option<u64>, DbError>,
    ) -> Result<(), DbError> {
        let error = match result {
            Ok(rows) => {
                self.loaded.statements += 1;
                self.loaded.rows += rows.unwrap_or_default();
                return Ok(());
            }
            Err(error) => error,
        };
        let statement = start_of(sql.as_bytes());
        let fatal = !matches!(error, DbError::Server(_) | DbError::Unsupported(_));
        if !self.options.keep_going || self.whole || fatal {
            return Err(match error {
                DbError::Cancelled => error,
                cause => DbError::Import {
                    line,
                    statement,
                    cause: Box::new(cause),
                },
            });
        }
        self.loaded.failed += 1;
        if self.loaded.problems.len() < PROBLEMS {
            self.loaded.problems.push(Problem {
                line,
                statement,
                message: error.to_string(),
            });
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_database_a_file_chooses_is_found() {
        for (dialect, sql, name) in [
            (Dialect::Mysql, "USE `shop`", Some("shop")),
            (
                Dialect::Mysql,
                "CREATE DATABASE /*!32312 IF NOT EXISTS*/ `shop` /*!40100 x */",
                Some("shop"),
            ),
            (
                Dialect::Postgres,
                "CREATE DATABASE shop WITH TEMPLATE = template0",
                Some("shop"),
            ),
            (Dialect::Postgres, "CREATE SCHEMA audit", None),
            (Dialect::Mysql, "CREATE TABLE use_it (a int)", None),
        ] {
            assert_eq!(chooses_database(dialect, sql).as_deref(), name, "{sql}");
        }
    }
}
