//! A whole database at once, to draw it: every table with its columns and what
//! ties them, in two questions however many they are.

use serde::Serialize;

use super::{mysql, postgres, sqlite, ForeignKey, TableKind};
use crate::conn::{fetch, Connection, RowExt};
use crate::error::DbError;
use crate::sql::dialect::Dialect;
use crate::value::{Row, Value};

/// More columns than this do not make a drawing.
const MOST: usize = 40_000;

/// The tables of a database, and what ties them.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Diagram {
    /// Tables and views, by schema and name.
    pub tables: Vec<DiagramTable>,
    /// The foreign keys between them.
    pub links: Vec<ForeignKey>,
    /// Whether there was more than can be drawn.
    pub cut: bool,
}

/// A table, as it is drawn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DiagramTable {
    /// Its schema (`PostgreSQL`), else empty.
    pub schema: String,
    /// Its name.
    pub name: String,
    /// What it is.
    pub kind: TableKind,
    /// Its comment.
    pub comment: String,
    /// Its columns, in order.
    pub columns: Vec<DiagramColumn>,
}

/// A column, as it is drawn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DiagramColumn {
    /// Its name.
    pub name: String,
    /// Its type, as the server writes it.
    pub type_name: String,
    /// Whether it can be NULL.
    pub nullable: bool,
    /// Whether it is in the primary key.
    pub primary: bool,
    /// Whether it allows no duplicates by itself.
    pub unique: bool,
    /// Its comment.
    pub comment: String,
}

/// Reads all of the connection's database.
pub async fn diagram(conn: &mut dyn Connection, dialect: Dialect) -> Result<Diagram, DbError> {
    let sql = match dialect {
        Dialect::Mysql => mysql::DIAGRAM,
        Dialect::Postgres => postgres::DIAGRAM,
        Dialect::Sqlite => sqlite::DIAGRAM,
    };
    let rows = fetch(conn, &format!("{sql} LIMIT {}", MOST + 1), &[]).await?;
    let cut = rows.len() > MOST;
    let mut tables: Vec<DiagramTable> = Vec::new();
    for row in rows.iter().take(MOST) {
        let (schema, name) = (row.text(0), row.text(1));
        let last = tables.last_mut();
        match last.filter(|t| t.name == name && t.schema == schema) {
            Some(table) => table.columns.push(column(row)),
            None => tables.push(DiagramTable {
                schema,
                name,
                kind: match dialect {
                    Dialect::Mysql => mysql::table_kind(&row.text(2)),
                    Dialect::Postgres => postgres::table_kind(&row.text(2)),
                    Dialect::Sqlite => sqlite::table_kind(&row.text(2), &row.text(9)),
                },
                comment: if dialect == Dialect::Sqlite {
                    String::new()
                } else {
                    row.text(9)
                },
                columns: vec![column(row)],
            }),
        }
    }
    let links = match dialect {
        Dialect::Mysql => mysql::foreign_keys(conn, "1", &[Value::from("1")]).await?,
        Dialect::Postgres => postgres::foreign_keys(conn, "TRUE").await?,
        Dialect::Sqlite => sqlite::foreign_keys(conn, "TRUE", &[]).await?,
    };
    let links = links
        .into_iter()
        .filter_map(|link| between(&tables, link))
        .collect();
    Ok(Diagram { tables, links, cut })
}

fn column(row: &Row) -> DiagramColumn {
    DiagramColumn {
        name: row.text(3),
        type_name: row.text(4),
        nullable: row.flag(5),
        primary: row.flag(6),
        unique: row.flag(7),
        comment: row.text(8),
    }
}

/// A link with both its ends in the drawing, called as the tables are:
/// `SQLite` keeps what was typed, and may leave out the columns it points at.
fn between(tables: &[DiagramTable], mut link: ForeignKey) -> Option<ForeignKey> {
    let find = |schema: &str, name: &str| {
        let exact = tables.iter().find(|t| t.schema == schema && t.name == name);
        exact.or_else(|| {
            tables
                .iter()
                .find(|t| t.schema == schema && t.name.eq_ignore_ascii_case(name))
        })
    };
    let from = find(&link.schema, &link.table)?;
    let to = find(&link.to_schema, &link.to_table)?;
    link.table.clone_from(&from.name);
    link.to_table.clone_from(&to.name);
    if link.to_columns.is_empty() {
        let key = to.columns.iter().filter(|c| c.primary);
        link.to_columns = key.map(|c| c.name.clone()).collect();
    }
    Some(link)
}
