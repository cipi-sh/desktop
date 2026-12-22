use serde::{Deserialize, Serialize};

use crate::error::DbError;

/// A value as the database holds it. Numbers, dates and JSON of `MySQL` and
/// `PostgreSQL` are the server's own text, so nothing is rounded or reformatted
/// on the way; only `SQLite`, which types each value, uses the numbers.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    /// No value, which is not an empty one.
    Null,
    /// An integer (`SQLite`).
    Int(i64),
    /// A floating point number (`SQLite`).
    Real(f64),
    /// Text, and everything a server writes as text.
    Text(String),
    /// Binary data, or text that is not UTF-8.
    Bytes(Vec<u8>),
}

/// The values of a row, in the order of the columns.
pub type Row = Vec<Value>;

impl Value {
    /// The value as text; `None` for NULL. Binary becomes `0x…`.
    #[must_use]
    pub fn to_text(&self) -> Option<String> {
        match self {
            Self::Null => None,
            Self::Int(n) => Some(n.to_string()),
            Self::Real(n) => Some(real(*n)),
            Self::Text(text) => Some(text.clone()),
            Self::Bytes(bytes) => Some(format!("0x{}", hex::encode_upper(bytes))),
        }
    }

    /// Bytes from a server: text when they are UTF-8.
    #[must_use]
    pub fn from_utf8_or_bytes(bytes: Vec<u8>) -> Self {
        match String::from_utf8(bytes) {
            Ok(text) => Self::Text(text),
            Err(e) => Self::Bytes(e.into_bytes()),
        }
    }

    /// About how much memory it takes, to size batches.
    #[must_use]
    pub fn weight(&self) -> usize {
        16 + match self {
            Self::Text(text) => text.len(),
            Self::Bytes(bytes) => bytes.len(),
            _ => 0,
        }
    }
}

impl From<&str> for Value {
    fn from(text: &str) -> Self {
        Self::Text(text.to_owned())
    }
}

impl From<String> for Value {
    fn from(text: String) -> Self {
        Self::Text(text)
    }
}

/// The shortest text that reads back as the same number, as `SQLite` prints it.
#[must_use]
pub fn real(n: f64) -> String {
    let size = n.abs();
    if size != 0.0 && !(1e-5..1e15).contains(&size) {
        format!("{n:e}")
    } else if n.fract() == 0.0 {
        format!("{n:.1}")
    } else {
        format!("{n}")
    }
}

/// What kind of values a column holds: how to align, quote and edit them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// Whole numbers.
    Integer,
    /// Exact and floating point numbers.
    Number,
    /// True or false.
    Bool,
    /// Dates and times.
    Time,
    /// JSON documents.
    Json,
    /// Binary data.
    Binary,
    /// Text.
    Text,
    /// Anything else, shown as the server writes it.
    #[default]
    Other,
}

impl Kind {
    /// Whether values are written without quotes in SQL.
    #[must_use]
    pub fn is_numeric(self) -> bool {
        matches!(self, Self::Integer | Self::Number)
    }

    /// The kind of a type as written in a schema, e.g. `varchar(255)`,
    /// `bigint unsigned`, `timestamp without time zone`.
    #[must_use]
    pub fn of_type(name: &str) -> Self {
        let name = name.to_ascii_lowercase();
        let word = name
            .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
            .next()
            .unwrap_or_default();
        if name.ends_with("[]") {
            return Self::Other;
        }
        match word {
            "int" | "integer" | "tinyint" | "smallint" | "mediumint" | "bigint" | "int2"
            | "int4" | "int8" | "serial" | "bigserial" | "smallserial" | "year" | "oid" => {
                Self::Integer
            }
            "decimal" | "numeric" | "float" | "double" | "real" | "float4" | "float8" | "dec" => {
                Self::Number
            }
            "bool" | "boolean" => Self::Bool,
            "date" | "datetime" | "timestamp" | "timestamptz" | "time" | "timetz" | "interval" => {
                Self::Time
            }
            "json" | "jsonb" => Self::Json,
            "blob" | "tinyblob" | "mediumblob" | "longblob" | "binary" | "varbinary" | "bytea" => {
                Self::Binary
            }
            "char" | "varchar" | "character" | "text" | "tinytext" | "mediumtext" | "longtext"
            | "enum" | "set" | "nvarchar" | "nchar" | "clob" | "citext" | "name" | "bpchar" => {
                Self::Text
            }
            _ => Self::Other,
        }
    }
}

/// A column of a result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Column {
    /// Its name, as the query gives it.
    pub name: String,
    /// Its type in the server's words; empty when unknown.
    pub type_name: String,
    /// What it holds.
    pub kind: Kind,
}

impl Column {
    /// A column of a type.
    #[must_use]
    pub fn new(name: impl Into<String>, type_name: impl Into<String>, kind: Kind) -> Self {
        Self {
            name: name.into(),
            type_name: type_name.into(),
            kind,
        }
    }
}

/// A value on its way to the screen: whole when it is short, its start and its
/// size when it is not. As JSON: `null`, `"text"`, `{"text", "size"}` when cut,
/// `{"hex", "size"}` for binary.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum Cell {
    /// NULL.
    Null,
    /// The whole text.
    Text(String),
    /// The start of a long text.
    Cut {
        /// The start.
        text: String,
        /// The length of all of it, in bytes.
        size: u64,
    },
    /// Binary data.
    Binary {
        /// The first bytes, in hexadecimal.
        hex: String,
        /// The length of all of it, in bytes.
        size: u64,
    },
}

/// How many characters of a text a list shows.
pub const TEXT_PREVIEW: usize = 1000;
/// How many bytes of binary data a list shows.
pub const BINARY_PREVIEW: usize = 64;

impl Cell {
    /// Cuts a value to what a list shows. `size` is the length of the original
    /// when the server already cut it.
    #[must_use]
    pub fn preview(value: Value, size: Option<u64>) -> Self {
        match value {
            Value::Null => Self::Null,
            Value::Bytes(bytes) => Self::Binary {
                hex: hex::encode(bytes.get(..BINARY_PREVIEW).unwrap_or(&bytes)),
                size: size.unwrap_or(bytes.len() as u64),
            },
            other => {
                let text = other.to_text().unwrap_or_default();
                match text.char_indices().nth(TEXT_PREVIEW) {
                    Some((end, _)) => Self::Cut {
                        size: size.unwrap_or(text.len() as u64),
                        text: text.get(..end).unwrap_or_default().to_owned(),
                    },
                    None => Self::Text(text),
                }
            }
        }
    }

    /// The whole value.
    #[must_use]
    pub fn whole(value: Value) -> Self {
        match value {
            Value::Null => Self::Null,
            Value::Bytes(bytes) => Self::Binary {
                hex: hex::encode(&bytes),
                size: bytes.len() as u64,
            },
            other => Self::Text(other.to_text().unwrap_or_default()),
        }
    }
}

/// A value as the user typed it. As JSON: `null`, `"text"`, `{"hex": "…"}`,
/// or `{"default": true}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Input {
    /// NULL. First, so `null` is not looked for elsewhere.
    Null,
    /// Text the server turns into the column's type.
    Text(String),
    /// Binary data in hexadecimal.
    Binary {
        /// The bytes.
        hex: String,
    },
    /// The column's default.
    Default {
        /// Always true.
        default: bool,
    },
}

impl From<Value> for Input {
    fn from(value: Value) -> Self {
        match value {
            Value::Null => Self::Null,
            Value::Bytes(bytes) => Self::Binary {
                hex: hex::encode(bytes),
            },
            other => Self::Text(other.to_text().unwrap_or_default()),
        }
    }
}

impl Input {
    /// The value to bind.
    pub fn into_value(self) -> Result<Value, DbError> {
        match self {
            Self::Null | Self::Default { .. } => Ok(Value::Null),
            Self::Text(text) => Ok(Value::Text(text)),
            Self::Binary { hex } => {
                let digits: String = hex.split_ascii_whitespace().collect();
                let digits = digits.strip_prefix("0x").unwrap_or(&digits);
                hex::decode(digits).map(Value::Bytes).map_err(|_| {
                    DbError::invalid("Binary data is written in hexadecimal, two digits a byte")
                })
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_follow_the_type_as_written() {
        for (name, kind) in [
            ("int(11)", Kind::Integer),
            ("bigint unsigned", Kind::Integer),
            ("DECIMAL(10,2)", Kind::Number),
            ("double precision", Kind::Number),
            ("character varying(255)", Kind::Text),
            ("timestamp(0) without time zone", Kind::Time),
            ("jsonb", Kind::Json),
            ("bytea", Kind::Binary),
            ("longblob", Kind::Binary),
            ("enum('a','b')", Kind::Text),
            ("integer[]", Kind::Other),
            ("uuid", Kind::Other),
            ("", Kind::Other),
        ] {
            assert_eq!(Kind::of_type(name), kind, "{name}");
        }
    }

    #[test]
    fn previews_cut_without_splitting_a_character() {
        let long = "é".repeat(TEXT_PREVIEW + 1);
        let Cell::Cut { text, size } = Cell::preview(Value::Text(long.clone()), None) else {
            unreachable!("long text is cut");
        };
        assert_eq!(text.chars().count(), TEXT_PREVIEW);
        assert_eq!(size, long.len() as u64);
        assert_eq!(
            Cell::preview(Value::Bytes(vec![0xff; 100]), Some(5000)),
            Cell::Binary {
                hex: "ff".repeat(BINARY_PREVIEW),
                size: 5000
            }
        );
        assert_eq!(Cell::preview("".into(), None), Cell::Text(String::new()));
    }

    #[test]
    fn cells_and_inputs_keep_null_apart_from_empty() {
        assert_eq!(
            serde_json::to_string(&Cell::Null).unwrap_or_default(),
            "null"
        );
        assert_eq!(
            serde_json::to_string(&Cell::Text(String::new())).unwrap_or_default(),
            "\"\""
        );
        for (json, input) in [
            ("null", Input::Null),
            ("\"\"", Input::Text(String::new())),
            ("{\"hex\":\"00ff\"}", Input::Binary { hex: "00ff".into() }),
            ("{\"default\":true}", Input::Default { default: true }),
        ] {
            assert_eq!(
                serde_json::from_str::<Input>(json).ok(),
                Some(input),
                "{json}"
            );
        }
    }

    #[test]
    fn real_numbers_read_back() {
        for (n, text) in [
            (0.0, "0.0"),
            (1.0, "1.0"),
            (0.1, "0.1"),
            (-2.5e-7, "-2.5e-7"),
            (1e300, "1e300"),
        ] {
            assert_eq!(real(n), text);
            assert_eq!(text.parse::<f64>().ok(), Some(n));
        }
    }
}
