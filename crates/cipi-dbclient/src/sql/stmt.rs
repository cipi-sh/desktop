use super::dialect::Dialect;
use crate::value::{Kind, Value};

/// A statement under construction: its text and the values bound to it, kept
/// apart, so the same statement can run with parameters and be shown whole.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Stmt {
    parts: Vec<Part>,
}

#[derive(Debug, Clone, PartialEq)]
enum Part {
    Sql(String),
    Param(Value, Kind),
}

impl Stmt {
    /// A statement starting with some SQL.
    #[must_use]
    pub fn new(sql: impl Into<String>) -> Self {
        let mut stmt = Self::default();
        stmt.push(sql);
        stmt
    }

    /// Adds SQL.
    pub fn push(&mut self, sql: impl Into<String>) -> &mut Self {
        self.parts.push(Part::Sql(sql.into()));
        self
    }

    /// Adds a value. NULL goes in as text: no engine minds, and none has to
    /// guess its type.
    pub fn bind(&mut self, value: Value, kind: Kind) -> &mut Self {
        self.parts.push(match value {
            Value::Null => Part::Sql("NULL".to_owned()),
            value => Part::Param(value, kind),
        });
        self
    }

    /// Adds another statement's text and values.
    pub fn append(&mut self, mut other: Self) -> &mut Self {
        self.parts.append(&mut other.parts);
        self
    }

    /// Whether nothing was added.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.parts.is_empty()
    }

    /// The text with placeholders, and the values for them.
    #[must_use]
    pub fn bound(&self, dialect: Dialect) -> (String, Vec<Value>) {
        let mut sql = String::new();
        let mut params = Vec::new();
        for part in &self.parts {
            match part {
                Part::Sql(text) => sql.push_str(text),
                Part::Param(value, _) => {
                    params.push(value.clone());
                    sql.push_str(&dialect.placeholder(params.len()));
                }
            }
        }
        (sql, params)
    }

    /// The text with the values written in, to read or to copy.
    #[must_use]
    pub fn preview(&self, dialect: Dialect) -> String {
        self.parts
            .iter()
            .map(|part| match part {
                Part::Sql(text) => text.clone(),
                Part::Param(value, kind) => dialect.literal(value, *kind),
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_are_bound_or_shown() {
        let mut stmt = Stmt::new("UPDATE t SET a = ");
        stmt.bind("x'y".into(), Kind::Text)
            .push(", b = ")
            .bind(Value::Null, Kind::Text)
            .push(" WHERE id = ")
            .bind("5".into(), Kind::Integer);
        let (sql, params) = stmt.bound(Dialect::Postgres);
        assert_eq!(sql, "UPDATE t SET a = $1, b = NULL WHERE id = $2");
        assert_eq!(params, ["x'y".into(), "5".into()]);
        assert_eq!(
            stmt.preview(Dialect::Mysql),
            r"UPDATE t SET a = 'x\'y', b = NULL WHERE id = 5"
        );
    }
}
