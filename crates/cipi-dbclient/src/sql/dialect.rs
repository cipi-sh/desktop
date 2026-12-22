use serde::{Deserialize, Serialize};

use crate::options::Engine;
use crate::value::{real, Kind, Value};

/// How an engine writes SQL.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Dialect {
    /// `MySQL` and `MariaDB`.
    Mysql,
    /// `PostgreSQL`.
    Postgres,
    /// `SQLite`.
    Sqlite,
}

impl Engine {
    /// Its SQL; none for Redis.
    #[must_use]
    pub fn dialect(self) -> Option<Dialect> {
        match self {
            Self::Mysql | Self::Mariadb => Some(Dialect::Mysql),
            Self::Postgres => Some(Dialect::Postgres),
            Self::Sqlite => Some(Dialect::Sqlite),
            Self::Redis => None,
        }
    }
}

impl Dialect {
    /// A name in quotes.
    #[must_use]
    pub fn name(self, name: &str) -> String {
        if self == Self::Mysql {
            format!("`{}`", name.replace('`', "``"))
        } else {
            format!("\"{}\"", name.replace('"', "\"\""))
        }
    }

    /// A table with its schema (`PostgreSQL`) or database (`MySQL`) in front.
    #[must_use]
    pub fn table(self, schema: &str, table: &str) -> String {
        if schema.is_empty() || (self == Self::Sqlite && schema == "main") {
            self.name(table)
        } else {
            format!("{}.{}", self.name(schema), self.name(table))
        }
    }

    /// A value written into SQL, for a preview or a dump. What runs with a
    /// user's values binds them instead.
    #[must_use]
    pub fn literal(self, value: &Value, kind: Kind) -> String {
        match value {
            Value::Null => "NULL".to_owned(),
            Value::Int(n) => n.to_string(),
            Value::Real(n) if n.is_nan() => "NULL".to_owned(),
            Value::Real(n) if n.is_infinite() => {
                if *n > 0.0 { "9e999" } else { "-9e999" }.to_owned()
            }
            Value::Real(n) => real(*n),
            Value::Text(text) if kind.is_numeric() && is_number(text) => text.clone(),
            Value::Text(text)
                if kind == Kind::Bool
                    && self == Self::Postgres
                    && matches!(text.as_str(), "true" | "false") =>
            {
                text.clone()
            }
            Value::Text(text) => self.text(text),
            Value::Bytes(bytes) => self.binary(bytes),
        }
    }

    fn text(self, text: &str) -> String {
        match self {
            Self::Mysql => {
                let mut out = String::with_capacity(text.len() + 2);
                out.push('\'');
                for c in text.chars() {
                    match c {
                        '\'' => out.push_str("\\'"),
                        '\\' => out.push_str("\\\\"),
                        '\n' => out.push_str("\\n"),
                        '\r' => out.push_str("\\r"),
                        '\0' => out.push_str("\\0"),
                        '\u{1a}' => out.push_str("\\Z"),
                        c => out.push(c),
                    }
                }
                out.push('\'');
                out
            }
            Self::Sqlite if text.contains('\0') => {
                format!("CAST(X'{}' AS TEXT)", hex::encode_upper(text))
            }
            _ => format!("'{}'", text.replace('\'', "''")),
        }
    }

    fn binary(self, bytes: &[u8]) -> String {
        match self {
            Self::Mysql if bytes.is_empty() => "''".to_owned(),
            Self::Mysql => format!("0x{}", hex::encode_upper(bytes)),
            Self::Postgres => format!("'\\x{}'", hex::encode(bytes)),
            Self::Sqlite => format!("X'{}'", hex::encode_upper(bytes)),
        }
    }

    /// The placeholder of the `n`th parameter, from 1.
    #[must_use]
    pub fn placeholder(self, n: usize) -> String {
        if self == Self::Postgres {
            format!("${n}")
        } else {
            "?".to_owned()
        }
    }

    /// How many parameters one statement can have.
    #[must_use]
    pub fn max_params(self) -> usize {
        match self {
            Self::Mysql | Self::Postgres => 65_535,
            Self::Sqlite => 32_766,
        }
    }
}

/// Whether a text can stand in SQL as a number, without quotes.
fn is_number(text: &str) -> bool {
    let digits = text.strip_prefix('-').unwrap_or(text);
    digits.starts_with(|c: char| c.is_ascii_digit())
        && digits
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '.' | 'e' | 'E' | '-' | '+'))
        && digits.parse::<f64>().is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use Dialect::{Mysql, Postgres, Sqlite};

    #[test]
    fn literals_survive_the_worst_text() {
        for (dialect, value, kind, sql) in [
            (
                Mysql,
                Value::from("it's \\ \n"),
                Kind::Text,
                r"'it\'s \\ \n'",
            ),
            (Postgres, "it's \\".into(), Kind::Text, r"'it''s \'"),
            (Sqlite, "a\0b".into(), Kind::Text, "CAST(X'610062' AS TEXT)"),
            (Mysql, "12.50".into(), Kind::Number, "12.50"),
            (
                Mysql,
                "1; DROP TABLE a".into(),
                Kind::Integer,
                "'1; DROP TABLE a'",
            ),
            (Postgres, "NaN".into(), Kind::Number, "'NaN'"),
            (Postgres, "true".into(), Kind::Bool, "true"),
            (Mysql, Value::Bytes(vec![0, 255]), Kind::Binary, "0x00FF"),
            (Mysql, Value::Bytes(vec![]), Kind::Binary, "''"),
            (
                Postgres,
                Value::Bytes(vec![0, 255]),
                Kind::Binary,
                r"'\x00ff'",
            ),
            (Sqlite, Value::Bytes(vec![0, 255]), Kind::Binary, "X'00FF'"),
            (Sqlite, Value::Real(0.5), Kind::Other, "0.5"),
            (Sqlite, Value::Null, Kind::Text, "NULL"),
        ] {
            assert_eq!(dialect.literal(&value, kind), sql);
        }
    }

    #[test]
    fn names_are_quoted() {
        assert_eq!(Mysql.table("shop", "a`b"), "`shop`.`a``b`");
        assert_eq!(Postgres.table("public", "a\"b"), "\"public\".\"a\"\"b\"");
        assert_eq!(Sqlite.table("main", "a"), "\"a\"");
    }
}
