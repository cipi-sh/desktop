use std::io::Read;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::Reporter;
use crate::conn::{execute, Connection};
use crate::error::DbError;
use crate::schema::Table;
use crate::sql::dialect::Dialect;
use crate::sql::stmt::Stmt;
use crate::value::{Kind, Value};

/// What stands for NULL in a CSV file, which has no word for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NullText {
    /// Nothing at all.
    Empty,
    /// The word `NULL`.
    Word,
    /// `\N`, as `MySQL` and `PostgreSQL` write it.
    Backslash,
}

impl NullText {
    /// The text itself.
    #[must_use]
    pub fn text(self) -> &'static str {
        match self {
            Self::Empty => "",
            Self::Word => "NULL",
            Self::Backslash => "\\N",
        }
    }
}

/// How a CSV file is read into a table.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct CsvOptions {
    /// What separates the cells.
    pub delimiter: char,
    /// Whether the first line has names, not values.
    pub header: bool,
    /// What is read as NULL.
    pub null: NullText,
    /// Which cell goes into which column: the place in the file, from 0, and
    /// the column's name.
    pub columns: Vec<(usize, String)>,
    /// Whether to empty the table first.
    pub replace: bool,
}

/// The start of a CSV file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CsvPreview {
    /// What seems to separate the cells.
    pub delimiter: char,
    /// The first lines, cut into cells.
    pub rows: Vec<Vec<String>>,
}

/// How much of a file is looked at to find out how it is written.
const SAMPLE: u64 = 64 << 10;
const PREVIEW_ROWS: usize = 25;

/// Looks at the start of a CSV file. The delimiter is found out unless given.
pub async fn preview_csv(path: &Path, delimiter: Option<char>) -> Result<CsvPreview, DbError> {
    let path = path.to_owned();
    let read = move || {
        let file = std::fs::File::open(&path).map_err(|e| DbError::file(&path, &e))?;
        let mut sample = Vec::new();
        file.take(SAMPLE)
            .read_to_end(&mut sample)
            .map_err(|e| DbError::file(&path, &e))?;
        let delimiter = delimiter.unwrap_or_else(|| guess(&sample));
        let rows = reader(sample.as_slice(), delimiter)?
            .into_byte_records()
            .take(PREVIEW_ROWS)
            .filter_map(Result::ok)
            .map(|record| record.iter().map(decode).collect())
            .collect();
        Ok(CsvPreview { delimiter, rows })
    };
    tokio::task::spawn_blocking(read)
        .await
        .map_err(|e| DbError::Lost(e.to_string()))?
}

/// The separator that cuts the first lines into the same number of cells, and
/// into the most.
fn guess(sample: &[u8]) -> char {
    [',', ';', '\t', '|']
        .into_iter()
        .rev()
        .max_by_key(|delimiter| {
            let Ok(reader) = reader(sample, *delimiter) else {
                return 0;
            };
            let widths: Vec<usize> = reader
                .into_byte_records()
                .take(20)
                .filter_map(Result::ok)
                .map(|record| record.len())
                .collect();
            let first = widths.first().copied().unwrap_or_default();
            let alike = widths.iter().filter(|w| **w == first).count();
            if first > 1 {
                alike * 100 / widths.len().max(1) * 100 + first
            } else {
                0
            }
        })
        .unwrap_or(',')
}

fn reader<R: Read>(from: R, delimiter: char) -> Result<::csv::Reader<NoMark<R>>, DbError> {
    let delimiter = u8::try_from(delimiter)
        .map_err(|_| DbError::invalid("The separator has to be a plain character"))?;
    Ok(::csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(delimiter)
        .from_reader(NoMark {
            from,
            started: false,
        }))
}

/// Leaves out the mark some programs put at the start of UTF-8 files.
struct NoMark<R> {
    from: R,
    started: bool,
}

impl<R: Read> Read for NoMark<R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let n = self.from.read(buffer)?;
        if std::mem::replace(&mut self.started, true) || n < 3 {
            return Ok(n);
        }
        if buffer.starts_with(b"\xef\xbb\xbf") {
            buffer.copy_within(3..n, 0);
            return Ok(n - 3);
        }
        Ok(n)
    }
}

/// Text that is not UTF-8 comes from an old spreadsheet, and is Latin 1.
fn decode(cell: &[u8]) -> String {
    std::str::from_utf8(cell).map_or_else(
        |_| cell.iter().map(|b| char::from(*b)).collect(),
        str::to_owned,
    )
}

/// Adds the lines of a CSV file to a table: all of them, or none when one
/// does not fit. Returns how many.
pub async fn load_csv(
    conn: &mut dyn Connection,
    dialect: Dialect,
    table: &Table,
    path: &Path,
    options: &CsvOptions,
    reporter: &mut Reporter,
) -> Result<u64, DbError> {
    if options.columns.is_empty() {
        return Err(DbError::invalid("Choose at least one column to fill"));
    }
    let columns: Vec<(usize, &str, Kind)> = options
        .columns
        .iter()
        .map(|(at, name)| {
            crate::browse::column_of(table, name).map(|c| (*at, c.name.as_str(), c.kind))
        })
        .collect::<Result<_, _>>()?;
    let file = std::fs::File::open(path).map_err(|e| DbError::file(path, &e))?;
    reporter.total(file.metadata().ok().map(|m| m.len()));
    reporter.item(&table.name);
    let mut reader = reader(file, options.delimiter)?;
    let full = dialect.table(&table.schema, &table.name);
    let names: Vec<String> = columns
        .iter()
        .map(|(_, name, _)| dialect.name(name))
        .collect();
    let head = format!("INSERT INTO {full} ({}) VALUES ", names.join(", "));
    let lot = (dialect.max_params() / columns.len()).clamp(1, 500);

    execute(conn, "BEGIN", &[]).await?;
    let mut loading = CsvLoading {
        conn,
        dialect,
        head,
        columns,
        null: options.null,
        rows: 0,
    };
    let result = loading
        .all(&mut reader, options, &full, lot, reporter)
        .await;
    let rows = loading.rows;
    match result {
        Ok(()) => {
            execute(conn, "COMMIT", &[]).await?;
            Ok(rows)
        }
        Err(error) => {
            let _ = execute(conn, "ROLLBACK", &[]).await;
            Err(error)
        }
    }
}

struct CsvLoading<'a> {
    conn: &'a mut dyn Connection,
    dialect: Dialect,
    head: String,
    columns: Vec<(usize, &'a str, Kind)>,
    null: NullText,
    rows: u64,
}

type Line = (u64, Vec<Value>);

impl CsvLoading<'_> {
    async fn all(
        &mut self,
        reader: &mut ::csv::Reader<NoMark<std::fs::File>>,
        options: &CsvOptions,
        full: &str,
        lot: usize,
        reporter: &mut Reporter,
    ) -> Result<(), DbError> {
        if options.replace {
            execute(self.conn, &format!("DELETE FROM {full}"), &[]).await?;
        }
        let mut record = ::csv::ByteRecord::new();
        let mut skip = options.header;
        let mut lines: Vec<Line> = Vec::new();
        loop {
            let more = reader
                .read_byte_record(&mut record)
                .map_err(|e| DbError::Invalid(format!("This is not CSV: {e}")))?;
            if !more {
                break;
            }
            if std::mem::take(&mut skip) {
                continue;
            }
            let line = record.position().map_or(0, ::csv::Position::line);
            lines.push((line, self.values(&record)));
            if lines.len() >= lot {
                self.insert(&lines).await?;
                lines.clear();
                reporter.at(reader.position().byte());
            }
        }
        if !lines.is_empty() {
            self.insert(&lines).await?;
        }
        Ok(())
    }

    fn values(&self, record: &::csv::ByteRecord) -> Vec<Value> {
        self.columns
            .iter()
            .map(|(at, _, kind)| {
                let text = record.get(*at).map(decode);
                match text {
                    Some(text) if text != self.null.text() => match text.strip_prefix("0x") {
                        Some(digits) if *kind == Kind::Binary => hex::decode(digits)
                            .map_or_else(|_| Value::Text(text.clone()), Value::Bytes),
                        _ => Value::Text(text),
                    },
                    _ => Value::Null,
                }
            })
            .collect()
    }

    /// Adds some lines at once. When they do not all fit, adds them one at a
    /// time to find out which one it is.
    async fn insert(&mut self, lines: &[Line]) -> Result<(), DbError> {
        execute(self.conn, "SAVEPOINT cipi", &[]).await?;
        let error = match self.add(lines).await {
            Ok(()) => {
                self.rows += lines.len() as u64;
                execute(self.conn, "RELEASE SAVEPOINT cipi", &[]).await?;
                return Ok(());
            }
            Err(error @ DbError::Server(_)) => error,
            Err(error) => return Err(error),
        };
        execute(self.conn, "ROLLBACK TO SAVEPOINT cipi", &[]).await?;
        for line in lines {
            if let Err(cause) = self.add(std::slice::from_ref(line)).await {
                let shown: Vec<String> = line
                    .1
                    .iter()
                    .map(|v| v.to_text().unwrap_or_else(|| "NULL".to_owned()))
                    .collect();
                return Err(DbError::Import {
                    line: line.0,
                    statement: shown.join(", ").chars().take(200).collect(),
                    cause: Box::new(cause),
                });
            }
        }
        Err(error)
    }

    async fn add(&mut self, lines: &[Line]) -> Result<(), DbError> {
        let mut stmt = Stmt::new(&self.head);
        for (i, (_, values)) in lines.iter().enumerate() {
            stmt.push(if i == 0 { "(" } else { ", (" });
            for (j, (value, (_, _, kind))) in values.iter().zip(&self.columns).enumerate() {
                if j > 0 {
                    stmt.push(", ");
                }
                stmt.bind(value.clone(), *kind);
            }
            stmt.push(")");
        }
        let (sql, params) = stmt.bound(self.dialect);
        execute(self.conn, &sql, &params).await.map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_separator_is_found_out() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("x.csv");
        for (text, delimiter, second) in [
            (
                &b"\xef\xbb\xbfid,name\n1,\"a;b;c\"\n"[..],
                ',',
                ["1", "a;b;c"],
            ),
            (b"id;total\n1;1,5\n2;2,5\n", ';', ["1", "1,5"]),
            (b"id\tname\n1\tcaf\xe9\n", '\t', ["1", "café"]),
        ] {
            std::fs::write(&path, text).unwrap();
            let preview = preview_csv(&path, None).await.unwrap();
            assert_eq!(preview.delimiter, delimiter);
            assert_eq!(preview.rows[0][0], "id");
            assert_eq!(preview.rows[1], second);
        }
    }
}
