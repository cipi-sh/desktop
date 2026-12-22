use std::path::Path;

use async_trait::async_trait;
use serde::Deserialize;

use super::csv::NullText;
use super::files::Output;
use super::Reporter;
use crate::conn::{Connection, Flow, Sink};
use crate::error::DbError;
use crate::sql::dialect::Dialect;
use crate::value::{Column, Kind, Row, Value};

/// How rows are written to a file.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Format {
    /// Comma separated values.
    Csv {
        /// What separates them: `,`, `;` or a tab.
        delimiter: char,
        /// Whether the first line has the names of the columns.
        header: bool,
        /// What stands for NULL.
        null: NullText,
        /// Whether text that a spreadsheet would run as a formula gets a `'`
        /// in front. That changes the data.
        excel_safe: bool,
    },
    /// JSON objects.
    Json {
        /// One object a line, instead of one array.
        lines: bool,
    },
    /// `INSERT` statements.
    Sql {
        /// The table they insert into, quoted as needed.
        table: String,
    },
}

/// Turns rows into the text of a file.
pub(super) enum Writer {
    Csv {
        delimiter: char,
        header: bool,
        null: NullText,
        excel_safe: bool,
        kinds: Vec<Kind>,
    },
    Json {
        lines: bool,
        first: bool,
        columns: Vec<(String, Kind)>,
    },
    Sql(Inserts),
}

impl Writer {
    pub(super) fn new(format: &Format, dialect: Dialect) -> Self {
        match format {
            Format::Csv {
                delimiter,
                header,
                null,
                excel_safe,
            } => Self::Csv {
                delimiter: *delimiter,
                header: *header,
                null: *null,
                excel_safe: *excel_safe,
                kinds: Vec::new(),
            },
            Format::Json { lines } => Self::Json {
                lines: *lines,
                first: true,
                columns: Vec::new(),
            },
            Format::Sql { table } => Self::Sql(Inserts::new(dialect, table)),
        }
    }

    fn begin(&mut self, columns: &[Column]) -> String {
        match self {
            Self::Csv {
                delimiter,
                header,
                kinds,
                ..
            } => {
                *kinds = columns.iter().map(|c| c.kind).collect();
                if !*header {
                    return String::new();
                }
                let names: Vec<String> = columns
                    .iter()
                    .map(|c| quoted(&c.name, *delimiter))
                    .collect();
                line(&names, *delimiter)
            }
            Self::Json {
                lines, columns: c, ..
            } => {
                *c = unique(columns);
                if *lines { "" } else { "[" }.to_owned()
            }
            Self::Sql(inserts) => {
                inserts.columns(columns);
                String::new()
            }
        }
    }

    fn rows(&mut self, rows: &[Row]) -> String {
        match self {
            Self::Csv {
                delimiter,
                null,
                excel_safe,
                kinds,
                ..
            } => rows
                .iter()
                .map(|row| {
                    let cells: Vec<String> = row
                        .iter()
                        .zip(kinds.iter())
                        .map(|(value, kind)| match value.to_text() {
                            None => null.text().to_owned(),
                            Some(text) if *excel_safe && is_formula(&text, *kind) => {
                                quoted(&format!("'{text}"), *delimiter)
                            }
                            Some(text) => quoted(&text, *delimiter),
                        })
                        .collect();
                    line(&cells, *delimiter)
                })
                .collect(),
            Self::Json {
                lines,
                first,
                columns,
            } => {
                let mut out = String::new();
                for row in rows {
                    let start = match (*lines, std::mem::take(first)) {
                        (true, _) => "",
                        (false, true) => "\n  ",
                        (false, false) => ",\n  ",
                    };
                    out.push_str(start);
                    out.push_str(&object(row, columns));
                    if *lines {
                        out.push('\n');
                    }
                }
                out
            }
            Self::Sql(inserts) => {
                let mut out = String::new();
                for row in rows {
                    if let Some(statement) = inserts.add(row) {
                        out.push_str(&statement);
                        out.push_str(";\n");
                    }
                }
                out
            }
        }
    }

    fn end(&mut self) -> String {
        match self {
            Self::Csv { .. } | Self::Json { lines: true, .. } => String::new(),
            Self::Json { first, .. } => if *first { "]\n" } else { "\n]\n" }.to_owned(),
            Self::Sql(inserts) => inserts.rest().map_or(String::new(), |s| s + ";\n"),
        }
    }
}

fn line(cells: &[String], delimiter: char) -> String {
    let mut line = cells.join(&delimiter.to_string());
    line.push_str("\r\n");
    line
}

/// A cell in quotes when it needs them. Empty text gets them too: without, it
/// would read as NULL.
fn quoted(text: &str, delimiter: char) -> String {
    let plain = !text.is_empty()
        && !text.contains([delimiter, '"', '\n', '\r'])
        && !text.starts_with(' ')
        && !text.ends_with(' ');
    if plain {
        text.to_owned()
    } else {
        format!("\"{}\"", text.replace('"', "\"\""))
    }
}

/// Whether a spreadsheet would take a text for a formula. A negative number is
/// none.
fn is_formula(text: &str, kind: Kind) -> bool {
    text.starts_with(['=', '+', '-', '@', '\t', '\r'])
        && !kind.is_numeric()
        && kind != Kind::Time
        && text.parse::<f64>().is_err()
}

/// Names for the keys of an object, which cannot repeat as columns can.
fn unique(columns: &[Column]) -> Vec<(String, Kind)> {
    let mut out: Vec<(String, Kind)> = Vec::new();
    for column in columns {
        let mut name = column.name.clone();
        let mut n = 2;
        while out.iter().any(|(taken, _)| *taken == name) {
            name = format!("{}_{n}", column.name);
            n += 1;
        }
        out.push((name, column.kind));
    }
    out
}

fn object(row: &Row, columns: &[(String, Kind)]) -> String {
    let string = |text: &str| serde_json::Value::from(text).to_string();
    let fields: Vec<String> = row
        .iter()
        .zip(columns)
        .map(|(value, (name, kind))| format!("{}:{}", string(name), json(value, *kind)))
        .collect();
    format!("{{{}}}", fields.join(","))
}

/// A value in JSON. A number that JavaScript would round stays text.
fn json(value: &Value, kind: Kind) -> String {
    let Some(text) = value.to_text() else {
        return "null".to_owned();
    };
    let as_is = match (value, kind) {
        (Value::Text(_), Kind::Json) => {
            serde_json::from_str::<serde::de::IgnoredAny>(&text).is_ok()
        }
        (Value::Text(_), Kind::Bool) => matches!(text.as_str(), "true" | "false"),
        (Value::Int(_) | Value::Real(_), _) | (Value::Text(_), Kind::Integer | Kind::Number) => {
            let digits = text.chars().filter(char::is_ascii_digit).count();
            digits <= 15 && serde_json::from_str::<serde_json::Number>(&text).is_ok()
        }
        _ => false,
    };
    if as_is {
        text
    } else {
        serde_json::Value::from(text).to_string()
    }
}

/// Collects rows into `INSERT` statements of a reasonable size.
pub(super) struct Inserts {
    dialect: Dialect,
    table: String,
    head: String,
    kinds: Vec<Kind>,
    /// Goes between the columns and `VALUES`.
    clause: &'static str,
    open: String,
    count: usize,
}

const INSERT_ROWS: usize = 500;
const INSERT_BYTES: usize = 512 << 10;

impl Inserts {
    pub(super) fn new(dialect: Dialect, table: &str) -> Self {
        Self {
            dialect,
            table: table.to_owned(),
            head: String::new(),
            kinds: Vec::new(),
            clause: "",
            open: String::new(),
            count: 0,
        }
    }

    pub(super) fn with_clause(mut self, clause: &'static str) -> Self {
        self.clause = clause;
        self
    }

    pub(super) fn columns(&mut self, columns: &[Column]) {
        let names: Vec<String> = columns.iter().map(|c| self.dialect.name(&c.name)).collect();
        self.kinds = columns.iter().map(|c| c.kind).collect();
        self.head = format!(
            "INSERT INTO {} ({}){} VALUES\n",
            self.table,
            names.join(", "),
            self.clause
        );
    }

    /// Adds a row; a statement when enough are together.
    pub(super) fn add(&mut self, row: &Row) -> Option<String> {
        let values: Vec<String> = row
            .iter()
            .zip(&self.kinds)
            .map(|(value, kind)| self.dialect.literal(value, *kind))
            .collect();
        self.open
            .push_str(if self.count == 0 { &self.head } else { ",\n" });
        self.open.push('(');
        self.open.push_str(&values.join(", "));
        self.open.push(')');
        self.count += 1;
        (self.count >= INSERT_ROWS || self.open.len() >= INSERT_BYTES)
            .then(|| self.rest())
            .flatten()
    }

    /// The statement for the rows that are left.
    pub(super) fn rest(&mut self) -> Option<String> {
        self.count = 0;
        let statement = std::mem::take(&mut self.open);
        (!statement.is_empty()).then_some(statement)
    }
}

struct ToFile<'a> {
    out: &'a mut Output,
    writer: Writer,
    reporter: &'a mut Reporter,
    rows: u64,
    sets: u32,
}

#[async_trait]
impl Sink for ToFile<'_> {
    async fn columns(&mut self, columns: &[Column]) -> Result<(), DbError> {
        self.sets += 1;
        if self.sets == 1 {
            let text = self.writer.begin(columns);
            self.out.write(text.as_bytes()).await?;
        }
        Ok(())
    }

    async fn rows(&mut self, rows: Vec<Row>) -> Result<Flow, DbError> {
        if self.sets > 1 {
            return Ok(Flow::Stop);
        }
        let text = self.writer.rows(&rows);
        self.out.write(text.as_bytes()).await?;
        self.rows += rows.len() as u64;
        self.reporter.add(rows.len() as u64);
        Ok(Flow::More)
    }
}

/// Writes the rows of a query to a file, and returns how many there were.
pub async fn export(
    conn: &mut dyn Connection,
    dialect: Dialect,
    sql: &str,
    params: &[Value],
    format: &Format,
    path: &Path,
    reporter: &mut Reporter,
) -> Result<u64, DbError> {
    let mut out = Output::create(path).await?;
    let mut sink = ToFile {
        out: &mut out,
        writer: Writer::new(format, dialect),
        reporter,
        rows: 0,
        sets: 0,
    };
    conn.run(sql.as_bytes(), params, &mut sink).await?;
    if sink.sets == 0 {
        return Err(DbError::invalid("This statement returns no rows to export"));
    }
    let end = sink.writer.end();
    let rows = sink.rows;
    out.write(end.as_bytes()).await?;
    out.finish().await?;
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn written(format: &Format) -> String {
        let columns = [
            Column::new("id", "bigint", Kind::Integer),
            Column::new("text", "text", Kind::Text),
            Column::new("text", "decimal", Kind::Number),
            Column::new("meta", "json", Kind::Json),
        ];
        let rows = vec![
            vec![
                "1".into(),
                "a,\"b\"\n".into(),
                "-1.50".into(),
                "{\"a\": 1}".into(),
            ],
            vec![
                "9007199254740993".into(),
                "=1+1".into(),
                Value::Null,
                "oops".into(),
            ],
            vec!["3".into(), "".into(), "-2".into(), Value::Null],
            vec!["4".into(), "-2".into(), "0".into(), Value::Bytes(vec![255])],
        ];
        let mut writer = Writer::new(format, Dialect::Mysql);
        writer.begin(&columns) + &writer.rows(&rows) + &writer.end()
    }

    #[test]
    fn csv_keeps_null_and_empty_apart() {
        let csv = |excel_safe| Format::Csv {
            delimiter: ',',
            header: true,
            null: NullText::Empty,
            excel_safe,
        };
        assert_eq!(
            written(&csv(false)),
            "id,text,text,meta\r\n1,\"a,\"\"b\"\"\n\",-1.50,\"{\"\"a\"\": 1}\"\r\n\
             9007199254740993,=1+1,,oops\r\n3,\"\",-2,\r\n4,-2,0,0xFF\r\n"
        );
        assert!(written(&csv(true)).contains("9007199254740993,'=1+1,"));
        assert!(written(&csv(true)).contains("4,-2,0"));
    }

    #[test]
    fn json_rounds_nothing() {
        assert_eq!(
            written(&Format::Json { lines: false }),
            "[\n  {\"id\":1,\"text\":\"a,\\\"b\\\"\\n\",\"text_2\":-1.50,\"meta\":{\"a\": 1}},\n  \
             {\"id\":\"9007199254740993\",\"text\":\"=1+1\",\"text_2\":null,\"meta\":\"oops\"},\n  \
             {\"id\":3,\"text\":\"\",\"text_2\":-2,\"meta\":null},\n  \
             {\"id\":4,\"text\":\"-2\",\"text_2\":0,\"meta\":\"0xFF\"}\n]\n"
        );
        assert_eq!(written(&Format::Json { lines: true }).lines().count(), 4);
    }

    #[test]
    fn inserts_are_collected() {
        let sql = written(&Format::Sql {
            table: "`t`".into(),
        });
        assert!(sql.starts_with("INSERT INTO `t` (`id`, `text`, `text`, `meta`) VALUES\n(1, 'a,\"b\"\\n', -1.50, '{\"a\": 1}'),\n("));
        assert!(sql.ends_with("(4, '-2', 0, 0xFF);\n"));
    }
}
