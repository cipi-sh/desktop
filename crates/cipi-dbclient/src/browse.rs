//! The rows of a table: a page at a time, filtered, sorted, counted.

use std::fmt::Write as _;

use serde::{Deserialize, Serialize};

use crate::conn::{Collect, Connection, RowExt};
use crate::error::DbError;
use crate::schema::{Key, Table, TableColumn};
use crate::sql::classify::{classify, Effect};
use crate::sql::dialect::Dialect;
use crate::sql::split::split;
use crate::sql::stmt::Stmt;
use crate::value::{Cell, Input, Kind, Value, BINARY_PREVIEW, TEXT_PREVIEW};

/// Which rows, and in what order.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct Query {
    /// The conditions.
    pub filters: Vec<Filter>,
    /// Whether one condition is enough, instead of all of them.
    pub any: bool,
    /// A condition written by hand, in SQL; empty for none.
    pub raw: String,
    /// The order; empty for the table's own.
    pub sort: Vec<Sort>,
    /// How many rows.
    pub limit: u32,
    /// How many to skip.
    pub offset: u64,
}

/// One column of the order.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Sort {
    /// The column.
    pub column: String,
    /// Whether the largest come first.
    #[serde(default)]
    pub descending: bool,
}

/// One condition.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Filter {
    /// The column; empty for any of them, which only [`Op::Contains`] can.
    pub column: String,
    /// The comparison.
    pub op: Op,
    /// What to compare with, for those that need something.
    #[serde(default)]
    pub value: String,
}

/// How a condition compares.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
#[allow(missing_docs)]
pub enum Op {
    Is,
    IsNot,
    Less,
    AtMost,
    More,
    AtLeast,
    Contains,
    NotContains,
    Starts,
    Ends,
    In,
    NotIn,
    Null,
    NotNull,
    Empty,
    NotEmpty,
}

/// Some rows of a table.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Page {
    /// The values, in the order of the table's columns, long ones cut.
    pub rows: Vec<Vec<Cell>>,
    /// What finds each row again, in the order of the table's key. Empty when
    /// it has none.
    pub keys: Vec<Vec<Input>>,
    /// Whether more rows follow.
    pub more: bool,
    /// The query, as one would write it.
    pub sql: String,
}

/// How many rows there are.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Count {
    /// The number.
    pub rows: u64,
    /// Whether there are more than that: counting stopped at the limit.
    pub capped: bool,
}

/// A page of rows.
pub async fn page(
    conn: &mut dyn Connection,
    dialect: Dialect,
    table: &Table,
    query: &Query,
) -> Result<Page, DbError> {
    let limit = query.limit.clamp(1, 10_000);
    let mut parts: Vec<String> = table
        .columns
        .iter()
        .map(|c| value_sql(dialect, c))
        .collect();
    let long: Vec<bool> = table.columns.iter().map(|c| c.long).collect();
    let sizes = table.columns.iter().filter(|c| c.long);
    parts.extend(sizes.map(|c| size_sql(dialect, c)));
    parts.extend(key_sql(dialect, table));
    let rest = rest(dialect, table, query)?;
    let mut stmt = Stmt::new(format!("SELECT {}", parts.join(", ")));
    stmt.append(rest.clone())
        .push(format!(" LIMIT {} OFFSET {}", limit + 1, query.offset));
    let (sql, params) = stmt.bound(dialect);
    let mut found = Collect::default();
    conn.run(sql.as_bytes(), &params, &mut found).await?;
    let mut page = Page {
        sql: shown(dialect, &rest, limit, query.offset),
        ..Page::default()
    };
    let rows = found.sets.pop().map(|set| set.rows).unwrap_or_default();
    page.more = rows.len() > limit as usize;
    let width = table.columns.len();
    let sizes = long.iter().filter(|long| **long).count();
    for mut row in rows.into_iter().take(limit as usize) {
        let key = row.split_off((width + sizes).min(row.len()));
        let mut lengths = row.split_off(width.min(row.len())).into_iter();
        page.rows.push(
            row.into_iter()
                .zip(&long)
                .map(|(value, long)| {
                    let size = long.then(|| vec![lengths.next().unwrap_or(Value::Null)].number(0));
                    Cell::preview(value, size.flatten())
                })
                .collect(),
        );
        if !key.is_empty() {
            page.keys.push(key.into_iter().map(Input::from).collect());
        }
    }
    Ok(page)
}

fn shown(dialect: Dialect, rest: &Stmt, limit: u32, offset: u64) -> String {
    let mut sql = format!("SELECT *{} LIMIT {limit}", rest.preview(dialect));
    if offset > 0 {
        let _ = write!(sql, " OFFSET {offset}");
    }
    sql
}

/// The query for all the rows a page is part of, for an export.
pub fn all_rows(dialect: Dialect, table: &Table, query: &Query) -> Result<Stmt, DbError> {
    let mut stmt = Stmt::new("SELECT *");
    stmt.append(rest(dialect, table, query)?);
    Ok(stmt)
}

/// How many rows match, up to `limit` when there is one.
pub async fn count(
    conn: &mut dyn Connection,
    dialect: Dialect,
    table: &Table,
    query: &Query,
    limit: Option<u64>,
) -> Result<Count, DbError> {
    let from = from(dialect, table, query)?;
    let mut stmt;
    if let Some(limit) = limit {
        stmt = Stmt::new("SELECT count(*) FROM (SELECT 1");
        stmt.append(from)
            .push(format!(" LIMIT {}) x", limit.saturating_add(1)));
    } else {
        stmt = Stmt::new("SELECT count(*)");
        stmt.append(from);
    }
    let (sql, params) = stmt.bound(dialect);
    let rows = crate::conn::fetch(conn, &sql, &params).await?;
    let rows = rows.first().and_then(|r| r.number(0)).unwrap_or_default();
    Ok(match limit {
        Some(limit) if rows > limit => Count {
            rows: limit,
            capped: true,
        },
        _ => Count {
            rows,
            capped: false,
        },
    })
}

/// The whole value of a cell a page cut short.
pub async fn cell(
    conn: &mut dyn Connection,
    dialect: Dialect,
    table: &Table,
    key: &[Input],
    column: &str,
) -> Result<Value, DbError> {
    let column = column_of(table, column)?;
    let mut stmt = Stmt::new(format!(
        "SELECT {} FROM {}",
        dialect.name(&column.name),
        dialect.table(&table.schema, &table.name)
    ));
    stmt.append(where_key(dialect, table, key)?);
    let (sql, params) = stmt.bound(dialect);
    let rows = crate::conn::fetch(conn, &sql, &params).await?;
    rows.into_iter()
        .next()
        .and_then(|row| row.into_iter().next())
        .ok_or_else(|| DbError::invalid("This row is gone, or changed since it was read. Refresh."))
}

/// `WHERE` for exactly one row.
pub(crate) fn where_key(dialect: Dialect, table: &Table, key: &[Input]) -> Result<Stmt, DbError> {
    let columns = table.key.columns();
    if columns.is_empty() || columns.len() != key.len() {
        return Err(DbError::invalid(format!(
            "{} has no key, so its rows can only be read",
            table.name
        )));
    }
    let mut stmt = Stmt::new(" WHERE ");
    for (i, (name, value)) in columns.iter().zip(key).enumerate() {
        if i > 0 {
            stmt.push(" AND ");
        }
        let quoted = dialect.name(name);
        let place = matches!(table.key, Key::Place(_));
        let kind = if place {
            Kind::Integer
        } else {
            column_of(table, name)?.kind
        };
        let value = value.clone().into_value()?;
        match (place, dialect, name.as_str()) {
            (true, Dialect::Postgres, "ctid") => {
                stmt.push("ctid = ").bind(value, Kind::Text).push("::tid");
            }
            (true, Dialect::Postgres, _) => {
                stmt.push(format!("{name}::text = "))
                    .bind(value, Kind::Text);
            }
            _ => {
                stmt.push(format!("{quoted} = ")).bind(value, kind);
            }
        }
    }
    Ok(stmt)
}

pub(crate) fn column_of<'a>(table: &'a Table, name: &str) -> Result<&'a TableColumn, DbError> {
    table
        .columns
        .iter()
        .find(|c| c.name == name)
        .ok_or_else(|| DbError::invalid(format!("{} has no column called {name}", table.name)))
}

fn value_sql(dialect: Dialect, column: &TableColumn) -> String {
    let name = dialect.name(&column.name);
    if !column.long {
        return name;
    }
    let (text, binary) = (TEXT_PREVIEW + 1, BINARY_PREVIEW + 1);
    match dialect {
        Dialect::Sqlite => format!(
            "CASE WHEN typeof({name}) = 'text' THEN substr({name}, 1, {text}) \
             WHEN typeof({name}) = 'blob' THEN substr({name}, 1, {binary}) ELSE {name} END"
        ),
        Dialect::Mysql if column.kind == Kind::Binary => format!("LEFT({name}, {binary})"),
        Dialect::Mysql => format!("LEFT({name}, {text})"),
        Dialect::Postgres if column.kind == Kind::Binary => {
            format!("substring({name} FROM 1 FOR {binary})")
        }
        Dialect::Postgres => format!("left({name}::text, {text})"),
    }
}

fn size_sql(dialect: Dialect, column: &TableColumn) -> String {
    let name = dialect.name(&column.name);
    match dialect {
        Dialect::Sqlite => format!(
            "CASE WHEN typeof({name}) IN ('text', 'blob') THEN length(CAST({name} AS BLOB)) END"
        ),
        Dialect::Mysql => format!("LENGTH({name})"),
        Dialect::Postgres if column.kind == Kind::Binary => format!("octet_length({name})"),
        Dialect::Postgres => format!("octet_length({name}::text)"),
    }
}

fn key_sql(dialect: Dialect, table: &Table) -> Vec<String> {
    match (&table.key, dialect) {
        (Key::Place(columns), Dialect::Postgres) => {
            columns.iter().map(|name| format!("{name}::text")).collect()
        }
        (key, _) => key
            .columns()
            .iter()
            .map(|name| dialect.name(name))
            .collect(),
    }
}

/// `FROM … WHERE …`.
fn from(dialect: Dialect, table: &Table, query: &Query) -> Result<Stmt, DbError> {
    let mut stmt = Stmt::new(format!(
        " FROM {}",
        dialect.table(&table.schema, &table.name)
    ));
    let mut conditions = Vec::new();
    for filter in &query.filters {
        conditions.push(condition(dialect, table, filter)?);
    }
    let raw = query.raw.trim();
    if !raw.is_empty() {
        check_raw(dialect, raw)?;
        // A comment at its end must not hide the parenthesis.
        conditions.push(Stmt::new(format!("({raw}\n)")));
    }
    let between = if query.any { " OR " } else { " AND " };
    for (i, condition) in conditions.into_iter().enumerate() {
        stmt.push(if i == 0 { " WHERE " } else { between })
            .append(condition);
    }
    Ok(stmt)
}

/// A condition written by hand is one expression that only reads.
fn check_raw(dialect: Dialect, raw: &str) -> Result<(), DbError> {
    let as_query = format!("SELECT 1 WHERE ({raw}\n)");
    let statements = split(dialect, &as_query);
    let depth = crate::sql::lex::tokens(dialect, raw).iter().try_fold(
        0_i32,
        |depth, (token, _)| match token {
            crate::sql::lex::Token::Symbol(b'(') => Some(depth + 1),
            crate::sql::lex::Token::Symbol(b')') => (depth > 0).then_some(depth - 1),
            _ => Some(depth),
        },
    );
    if statements.len() == 1
        && depth == Some(0)
        && classify(dialect, &as_query).effect == Effect::Read
    {
        Ok(())
    } else {
        Err(DbError::invalid(
            "Write one condition, as it would follow WHERE: status = 'paid' AND total > 100",
        ))
    }
}

/// `FROM … WHERE … ORDER BY …`.
fn rest(dialect: Dialect, table: &Table, query: &Query) -> Result<Stmt, DbError> {
    let mut stmt = from(dialect, table, query)?;
    let mut order = Vec::new();
    for sort in &query.sort {
        let name = dialect.name(&column_of(table, &sort.column)?.name);
        let way = if sort.descending { " DESC" } else { "" };
        order.push(format!("{name}{way}"));
    }
    // Rows that compare the same must not change place from page to page.
    if let Key::Columns(key) = &table.key {
        for name in key {
            if !query.sort.iter().any(|s| s.column == *name) {
                order.push(dialect.name(name));
            }
        }
    }
    if !order.is_empty() {
        stmt.push(format!(" ORDER BY {}", order.join(", ")));
    }
    Ok(stmt)
}

fn condition(dialect: Dialect, table: &Table, filter: &Filter) -> Result<Stmt, DbError> {
    if filter.column.is_empty() {
        let mut stmt = Stmt::new("(");
        let searched = table.columns.iter().filter(|c| c.kind != Kind::Binary);
        for (i, column) in searched.enumerate() {
            if i > 0 {
                stmt.push(" OR ");
            }
            stmt.append(like(
                dialect,
                column,
                "",
                &format!("%{}%", literal_like(&filter.value)),
            ));
        }
        stmt.push(")");
        return Ok(stmt);
    }
    let column = column_of(table, &filter.column)?;
    let name = dialect.name(&column.name);
    let as_text = if dialect == Dialect::Postgres {
        format!("{name}::text")
    } else {
        name.clone()
    };
    // JSON has no equality of its own in PostgreSQL.
    let compared = if column.kind == Kind::Json {
        as_text.clone()
    } else {
        name.clone()
    };
    let value = filter.value.as_str();
    let compare = |sign: &str| {
        let mut stmt = Stmt::new(format!("{compared} {sign} "));
        stmt.bind(typed(column, value), column.kind);
        stmt
    };
    let escaped = literal_like(value);
    Ok(match filter.op {
        Op::Is => compare("="),
        Op::IsNot => compare("<>"),
        Op::Less => compare("<"),
        Op::AtMost => compare("<="),
        Op::More => compare(">"),
        Op::AtLeast => compare(">="),
        Op::Contains => like(dialect, column, "", &format!("%{escaped}%")),
        Op::NotContains => like(dialect, column, "NOT ", &format!("%{escaped}%")),
        Op::Starts => like(dialect, column, "", &format!("{escaped}%")),
        Op::Ends => like(dialect, column, "", &format!("%{escaped}")),
        Op::In | Op::NotIn => {
            let not = if filter.op == Op::NotIn { "NOT " } else { "" };
            let mut stmt = Stmt::new(format!("{compared} {not}IN ("));
            let mut values = value
                .split([',', '\n'])
                .map(str::trim)
                .filter(|v| !v.is_empty());
            let first = values.next().unwrap_or_default();
            stmt.bind(typed(column, first), column.kind);
            for value in values {
                stmt.push(", ").bind(typed(column, value), column.kind);
            }
            stmt.push(")");
            stmt
        }
        Op::Null => Stmt::new(format!("{name} IS NULL")),
        Op::NotNull => Stmt::new(format!("{name} IS NOT NULL")),
        Op::Empty => Stmt::new(format!("{as_text} = ''")),
        Op::NotEmpty => Stmt::new(format!("{as_text} <> ''")),
    })
}

/// What was typed, as the column's kind takes it: `0x…` is binary for a
/// binary column.
fn typed(column: &TableColumn, value: &str) -> Value {
    if column.kind == Kind::Binary {
        let digits = value.strip_prefix("0x").unwrap_or(value);
        if let Ok(bytes) = hex::decode(digits) {
            return Value::Bytes(bytes);
        }
    }
    value.into()
}

/// A `LIKE` that does not mind upper and lower case.
fn like(dialect: Dialect, column: &TableColumn, not: &str, pattern: &str) -> Stmt {
    let name = dialect.name(&column.name);
    let mut stmt = Stmt::new(match dialect {
        Dialect::Postgres => format!("{name}::text {not}ILIKE "),
        _ => format!("{name} {not}LIKE "),
    });
    stmt.bind(pattern.into(), Kind::Text).push(" ESCAPE '!'");
    stmt
}

fn literal_like(text: &str) -> String {
    text.replace('!', "!!")
        .replace('%', "!%")
        .replace('_', "!_")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::TableKind;

    pub(crate) fn orders() -> Table {
        let column = |name: &str, kind, long| TableColumn {
            name: name.into(),
            kind,
            long,
            ..TableColumn::default()
        };
        Table {
            schema: String::new(),
            name: "orders".into(),
            kind: TableKind::Table,
            columns: vec![
                column("id", Kind::Integer, false),
                column("note", Kind::Text, true),
                column("meta", Kind::Json, true),
                column("token", Kind::Binary, false),
            ],
            key: Key::Columns(vec!["id".into()]),
            indexes: vec![],
            foreign_keys: vec![],
            referenced_by: vec![],
            triggers: vec![],
            checks: vec![],
        }
    }

    fn filter(column: &str, op: Op, value: &str) -> Filter {
        Filter {
            column: column.into(),
            op,
            value: value.into(),
        }
    }

    #[test]
    fn filters_become_conditions() {
        use Dialect::{Mysql, Postgres};
        for (dialect, filter, sql) in [
            (Mysql, filter("id", Op::Is, "5"), "`id` = 5"),
            (Mysql, filter("id", Op::In, "5, 6\n7"), "`id` IN (5, 6, 7)"),
            (Mysql, filter("note", Op::Contains, "50%_!"), "`note` LIKE '%50!%!_!!%' ESCAPE '!'"),
            (Mysql, filter("token", Op::Is, "0x00ff"), "`token` = 0x00FF"),
            (Postgres, filter("note", Op::NotContains, "x"), "\"note\"::text NOT ILIKE '%x%' ESCAPE '!'"),
            (Postgres, filter("meta", Op::Is, "{}"), "\"meta\"::text = '{}'"),
            (Postgres, filter("id", Op::Null, ""), "\"id\" IS NULL"),
            (
                Mysql,
                filter("", Op::Contains, "x"),
                "(`id` LIKE '%x%' ESCAPE '!' OR `note` LIKE '%x%' ESCAPE '!' OR `meta` LIKE '%x%' ESCAPE '!')",
            ),
        ] {
            let stmt = condition(dialect, &orders(), &filter).unwrap();
            assert_eq!(stmt.preview(dialect), sql);
        }
        assert!(condition(Mysql, &orders(), &filter("nope", Op::Is, "")).is_err());
    }

    #[test]
    fn a_query_reads_as_one_would_write_it() {
        let query = Query {
            filters: vec![filter("id", Op::More, "5"), filter("note", Op::NotNull, "")],
            any: true,
            raw: "id < 9 -- why".into(),
            sort: vec![Sort {
                column: "note".into(),
                descending: true,
            }],
            ..Query::default()
        };
        let rest = rest(Dialect::Sqlite, &orders(), &query).unwrap();
        assert_eq!(
            shown(Dialect::Sqlite, &rest, 100, 200),
            "SELECT * FROM \"orders\" WHERE \"id\" > 5 OR \"note\" IS NOT NULL OR (id < 9 -- why\n) \
             ORDER BY \"note\" DESC, \"id\" LIMIT 100 OFFSET 200"
        );
    }

    #[test]
    fn a_condition_by_hand_cannot_leave_its_place() {
        for (raw, fine) in [
            ("id = 1", true),
            ("id IN (SELECT 1)", true),
            ("note = ')'", true),
            ("1) OR (1", false),
            ("1 = 1); DROP TABLE a; --", false),
            ("1; DELETE FROM a", false),
            ("(id = 1", false),
        ] {
            assert_eq!(check_raw(Dialect::Mysql, raw).is_ok(), fine, "{raw}");
        }
    }
}
