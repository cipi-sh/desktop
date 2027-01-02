//! What a database contains, asked from its own catalog.

mod diagram;
mod mysql;
pub(crate) mod postgres;
pub(crate) mod sqlite;

use serde::Serialize;

pub use diagram::{diagram, Diagram, DiagramColumn, DiagramTable};

use crate::conn::{fetch, Connection, RowExt};
use crate::error::DbError;
use crate::sql::dialect::Dialect;
use crate::value::Kind;

/// A database on the server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Database {
    /// Its name.
    pub name: String,
    /// Its size in bytes, when it was asked for and the user may know.
    pub size: Option<u64>,
    /// Whether it belongs to the server itself.
    pub system: bool,
    /// Its character set or encoding.
    pub encoding: String,
}

/// What is in a database.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Objects {
    /// The schemas (`PostgreSQL`); empty where there are none.
    pub schemas: Vec<String>,
    /// Tables and views.
    pub tables: Vec<TableEntry>,
    /// Functions, procedures and events.
    pub routines: Vec<Routine>,
    /// Triggers.
    pub triggers: Vec<Trigger>,
}

/// What a table really is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TableKind {
    /// A table.
    Table,
    /// A view.
    View,
    /// A view that keeps its rows (`PostgreSQL`).
    MaterializedView,
    /// A table that lives elsewhere, or is virtual.
    Foreign,
}

impl TableKind {
    /// Whether its rows can be changed one by one.
    #[must_use]
    pub fn holds_rows(self) -> bool {
        self == Self::Table
    }
}

/// A table in a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TableEntry {
    /// Its schema (`PostgreSQL`), else empty.
    pub schema: String,
    /// Its name.
    pub name: String,
    /// What it is.
    pub kind: TableKind,
    /// About how many rows it has.
    pub rows: Option<u64>,
    /// Its size in bytes, indexes included.
    pub size: Option<u64>,
    /// Its comment.
    pub comment: String,
}

/// A function, procedure or event.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Routine {
    /// Its schema, else empty.
    pub schema: String,
    /// Its name.
    pub name: String,
    /// `function`, `procedure`, `aggregate` or `event`.
    pub kind: String,
    /// Its arguments, which tell overloaded ones apart (`PostgreSQL`).
    pub arguments: String,
}

/// A trigger.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Trigger {
    /// The schema of its table, else empty.
    pub schema: String,
    /// Its table.
    pub table: String,
    /// Its name.
    pub name: String,
    /// When it runs, e.g. `BEFORE INSERT`.
    pub timing: String,
}

/// Everything about one table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Table {
    /// Its schema (`PostgreSQL`), else empty.
    pub schema: String,
    /// Its name.
    pub name: String,
    /// What it is.
    pub kind: TableKind,
    /// Its columns, in order.
    pub columns: Vec<TableColumn>,
    /// What tells one of its rows from the others.
    pub key: Key,
    /// Its indexes, the primary key's first.
    pub indexes: Vec<Index>,
    /// The foreign keys it has.
    pub foreign_keys: Vec<ForeignKey>,
    /// The foreign keys that point at it.
    pub referenced_by: Vec<ForeignKey>,
    /// Its triggers.
    pub triggers: Vec<Trigger>,
    /// Its checks, as SQL.
    pub checks: Vec<String>,
}

/// A column of a table.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct TableColumn {
    /// Its name.
    pub name: String,
    /// Its type, as the server writes it.
    pub type_name: String,
    /// What it holds.
    pub kind: Kind,
    /// Whether it can be NULL.
    pub nullable: bool,
    /// Its default, as SQL.
    pub default: Option<String>,
    /// Whether the server numbers it: `AUTO_INCREMENT`, an identity, a serial.
    pub auto: bool,
    /// How it is computed, for a generated column.
    pub generated: Option<String>,
    /// The values it accepts, for an enum.
    pub options: Vec<String>,
    /// Its collation, when it is not the table's.
    pub collation: String,
    /// Its comment.
    pub comment: String,
    /// Whether its values can be long, so a list fetches only their start.
    #[serde(skip)]
    pub long: bool,
}

/// What tells a row from the others, to change or delete exactly that one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "columns", rename_all = "snake_case")]
pub enum Key {
    /// The primary key, or a unique index without NULLs.
    Columns(Vec<String>),
    /// Where the row is stored: `rowid`, or `ctid` with the row's version.
    Place(Vec<String>),
    /// Nothing: its rows can only be read.
    None,
}

impl Key {
    /// The columns to ask for.
    #[must_use]
    pub fn columns(&self) -> &[String] {
        match self {
            Self::Columns(columns) | Self::Place(columns) => columns,
            Self::None => &[],
        }
    }
}

/// An index.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Index {
    /// Its name.
    pub name: String,
    /// Its columns or expressions, in order.
    pub columns: Vec<String>,
    /// Whether it allows no duplicates.
    pub unique: bool,
    /// Whether it is the primary key.
    pub primary: bool,
    /// Its method, e.g. `btree`, `FULLTEXT`, `gin`.
    pub method: String,
    /// Its condition, when it covers only some rows.
    pub condition: Option<String>,
}

/// A foreign key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ForeignKey {
    /// Its name; empty where they have none (`SQLite`).
    pub name: String,
    /// The schema of the table that has it.
    pub schema: String,
    /// The table that has it.
    pub table: String,
    /// The columns that point.
    pub columns: Vec<String>,
    /// The schema they point at.
    pub to_schema: String,
    /// The table they point at.
    pub to_table: String,
    /// The columns they point at.
    pub to_columns: Vec<String>,
    /// What happens on update, e.g. `CASCADE`.
    pub on_update: String,
    /// What happens on delete.
    pub on_delete: String,
}

/// Someone who can sign in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct User {
    /// The name.
    pub name: String,
    /// From where, for `MySQL`: `%` is anywhere.
    pub host: String,
    /// Whether nothing is forbidden to them.
    pub superuser: bool,
    /// Whether they can sign in: a role may only group others.
    pub login: bool,
    /// What else there is to know, e.g. `can create databases`.
    pub notes: Vec<String>,
}

/// The names in a database, for completion.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Names {
    /// The schema, else empty.
    pub schema: String,
    /// The table or view.
    pub table: String,
    /// Its columns.
    pub columns: Vec<String>,
}

/// More columns than this are not worth completing.
const MAX_NAMES: usize = 30_000;

/// The databases of the server; their sizes too when asked, which can take a
/// while on a large server.
pub async fn databases(
    conn: &mut dyn Connection,
    dialect: Dialect,
    sizes: bool,
) -> Result<Vec<Database>, DbError> {
    match dialect {
        Dialect::Mysql => mysql::databases(conn, sizes).await,
        Dialect::Postgres => postgres::databases(conn, sizes).await,
        Dialect::Sqlite => sqlite::databases(conn).await,
    }
}

/// What is in the connection's database.
pub async fn objects(conn: &mut dyn Connection, dialect: Dialect) -> Result<Objects, DbError> {
    match dialect {
        Dialect::Mysql => mysql::objects(conn).await,
        Dialect::Postgres => postgres::objects(conn).await,
        Dialect::Sqlite => sqlite::objects(conn).await,
    }
}

/// Everything about one table.
pub async fn table(
    conn: &mut dyn Connection,
    dialect: Dialect,
    schema: &str,
    name: &str,
) -> Result<Table, DbError> {
    match dialect {
        Dialect::Mysql => mysql::table(conn, name).await,
        Dialect::Postgres => postgres::table(conn, schema, name).await,
        Dialect::Sqlite => sqlite::table(conn, name).await,
    }
}

/// The SQL that creates something: a table with its indexes, a view, a
/// routine or a trigger.
pub async fn definition(
    conn: &mut dyn Connection,
    dialect: Dialect,
    object: &Object,
) -> Result<String, DbError> {
    match dialect {
        Dialect::Mysql => mysql::definition(conn, object).await,
        Dialect::Postgres => postgres::definition(conn, object).await,
        Dialect::Sqlite => sqlite::definition(conn, object).await,
    }
}

/// Something with a definition.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Object {
    /// A table or a view.
    Table {
        /// Its schema, else empty.
        schema: String,
        /// Its name.
        name: String,
    },
    /// A routine.
    Routine {
        /// Its schema, else empty.
        schema: String,
        /// Its name.
        name: String,
        /// Its kind, as in [`Routine`].
        kind: String,
        /// Its arguments, as in [`Routine`].
        arguments: String,
    },
    /// A trigger.
    Trigger {
        /// The schema of its table, else empty.
        schema: String,
        /// Its table.
        table: String,
        /// Its name.
        name: String,
    },
}

/// Who can sign in.
pub async fn users(conn: &mut dyn Connection, dialect: Dialect) -> Result<Vec<User>, DbError> {
    match dialect {
        Dialect::Mysql => mysql::users(conn).await,
        Dialect::Postgres => postgres::users(conn).await,
        Dialect::Sqlite => Err(DbError::Unsupported(
            "An SQLite file has no users.".to_owned(),
        )),
    }
}

/// Every table with its columns, for completion.
pub async fn names(conn: &mut dyn Connection, dialect: Dialect) -> Result<Vec<Names>, DbError> {
    let sql = match dialect {
        Dialect::Mysql => mysql::NAMES,
        Dialect::Postgres => postgres::NAMES,
        Dialect::Sqlite => sqlite::NAMES,
    };
    let rows = fetch(conn, &format!("{sql} LIMIT {MAX_NAMES}"), &[]).await?;
    let mut names: Vec<Names> = Vec::new();
    for row in rows {
        let (schema, table, column) = (row.text(0), row.text(1), row.text(2));
        match names.last_mut() {
            Some(last) if last.table == table && last.schema == schema => last.columns.push(column),
            _ => names.push(Names {
                schema,
                table,
                columns: vec![column],
            }),
        }
    }
    Ok(names)
}

/// The key of a table with these indexes: the primary key, or the narrowest
/// unique index over columns that are never NULL.
fn key(indexes: &[Index], columns: &[TableColumn]) -> Key {
    let usable = |index: &&Index| {
        index.unique
            && index.condition.is_none()
            && index.columns.iter().all(|name| {
                columns
                    .iter()
                    .any(|c| c.name == *name && (index.primary || !c.nullable))
            })
    };
    indexes
        .iter()
        .filter(usable)
        .min_by_key(|index| (!index.primary, index.columns.len()))
        .map_or(Key::None, |index| Key::Columns(index.columns.clone()))
}

fn missing(what: &str) -> DbError {
    DbError::Invalid(format!(
        "There is no {what} here any more. Refresh the list."
    ))
}

/// A JSON array of texts, the one form every engine can put a list in.
fn list(json: Option<String>) -> Vec<String> {
    json.and_then(|text| serde_json::from_str::<Vec<Option<String>>>(&text).ok())
        .unwrap_or_default()
        .into_iter()
        .flatten()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_row_is_found_by_the_best_key() {
        let column = |name: &str, nullable| TableColumn {
            name: name.into(),
            nullable,
            ..TableColumn::default()
        };
        let index = |columns: &[&str], primary, condition: Option<&str>| Index {
            name: String::new(),
            columns: columns.iter().map(|c| (*c).to_owned()).collect(),
            unique: true,
            primary,
            method: String::new(),
            condition: condition.map(str::to_owned),
        };
        let columns = [column("a", false), column("b", false), column("c", true)];
        let keys = |names: &[&str]| Key::Columns(names.iter().map(|n| (*n).to_owned()).collect());
        for (indexes, expected) in [
            (vec![], Key::None),
            (
                vec![index(&["a"], false, None), index(&["a", "b"], true, None)],
                keys(&["a", "b"]),
            ),
            (
                vec![index(&["a", "b"], false, None), index(&["b"], false, None)],
                keys(&["b"]),
            ),
            (vec![index(&["c"], false, None)], Key::None),
            (vec![index(&["a"], false, Some("b > 0"))], Key::None),
            (vec![index(&["lower(a)"], false, None)], Key::None),
        ] {
            assert_eq!(key(&indexes, &columns), expected);
        }
    }
}
