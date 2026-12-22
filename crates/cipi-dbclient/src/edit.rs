//! Changing rows: every change finds exactly the row it was made on, or none
//! of them is saved.

use serde::Deserialize;

use crate::browse::{column_of, where_key};
use crate::conn::{execute, Connection};
use crate::error::DbError;
use crate::schema::{Key, Table};
use crate::sql::dialect::Dialect;
use crate::sql::stmt::Stmt;
use crate::value::Input;

/// A change to a row, as made in the grid.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Change {
    /// A new row. Columns that are not named get their default.
    Insert {
        /// Columns and values.
        values: Vec<(String, Input)>,
    },
    /// New values for a row.
    Update {
        /// What finds it, as a page gave it.
        key: Vec<Input>,
        /// Columns and values.
        values: Vec<(String, Input)>,
    },
    /// A row to delete.
    Delete {
        /// What finds it.
        key: Vec<Input>,
    },
}

/// Changes that were not saved, none of them.
#[derive(Debug, thiserror::Error)]
#[error("{error}")]
pub struct Rejected {
    /// The one that failed, counted from 0; `None` when it was the commit.
    pub change: Option<usize>,
    /// Why.
    #[source]
    pub error: DbError,
}

/// The statement for a change.
pub fn statement(dialect: Dialect, table: &Table, change: &Change) -> Result<Stmt, DbError> {
    let name = dialect.table(&table.schema, &table.name);
    match change {
        Change::Insert { values } => {
            // SQLite has no DEFAULT to write: such a column is left out.
            let values: Vec<_> = values
                .iter()
                .filter(|(_, value)| {
                    dialect != Dialect::Sqlite || !matches!(value, Input::Default { .. })
                })
                .collect();
            if values.is_empty() {
                return Ok(Stmt::new(if dialect == Dialect::Mysql {
                    format!("INSERT INTO {name} () VALUES ()")
                } else {
                    format!("INSERT INTO {name} DEFAULT VALUES")
                }));
            }
            let names: Vec<String> = values.iter().map(|(c, _)| dialect.name(c)).collect();
            let mut stmt = Stmt::new(format!(
                "INSERT INTO {name} ({}) VALUES (",
                names.join(", ")
            ));
            for (i, (column, value)) in values.into_iter().enumerate() {
                if i > 0 {
                    stmt.push(", ");
                }
                set(&mut stmt, table, column, value)?;
            }
            stmt.push(")");
            Ok(stmt)
        }
        Change::Update { key, values } => {
            if values.is_empty() {
                return Err(DbError::invalid("Nothing changed in this row"));
            }
            let mut stmt = Stmt::new(format!("UPDATE {name} SET "));
            for (i, (column, value)) in values.iter().enumerate() {
                if i > 0 {
                    stmt.push(", ");
                }
                if dialect == Dialect::Sqlite && matches!(value, Input::Default { .. }) {
                    return Err(DbError::Unsupported(
                        "SQLite cannot set a column back to its default: type the value."
                            .to_owned(),
                    ));
                }
                stmt.push(format!("{} = ", dialect.name(column)));
                set(&mut stmt, table, column, value)?;
            }
            stmt.append(where_key(dialect, table, key)?);
            Ok(stmt)
        }
        Change::Delete { key } => {
            let mut stmt = Stmt::new(format!("DELETE FROM {name}"));
            stmt.append(where_key(dialect, table, key)?);
            Ok(stmt)
        }
    }
}

fn set(stmt: &mut Stmt, table: &Table, column: &str, value: &Input) -> Result<(), DbError> {
    let kind = column_of(table, column)?.kind;
    if matches!(value, Input::Default { .. }) {
        stmt.push("DEFAULT");
    } else {
        stmt.bind(value.clone().into_value()?, kind);
    }
    Ok(())
}

/// Makes the changes, all of them or none.
pub async fn apply(
    conn: &mut dyn Connection,
    dialect: Dialect,
    table: &Table,
    changes: &[Change],
) -> Result<(), Rejected> {
    let whole = |error| Rejected {
        change: None,
        error,
    };
    execute(conn, "BEGIN", &[]).await.map_err(whole)?;
    for (i, change) in changes.iter().enumerate() {
        if let Err(error) = one(conn, dialect, table, change).await {
            let _ = execute(conn, "ROLLBACK", &[]).await;
            return Err(Rejected {
                change: Some(i),
                error,
            });
        }
    }
    if let Err(error) = execute(conn, "COMMIT", &[]).await {
        let _ = execute(conn, "ROLLBACK", &[]).await;
        return Err(whole(error));
    }
    Ok(())
}

async fn one(
    conn: &mut dyn Connection,
    dialect: Dialect,
    table: &Table,
    change: &Change,
) -> Result<(), DbError> {
    let (sql, params) = statement(dialect, table, change)?.bound(dialect);
    let done = execute(conn, &sql, &params).await?;
    match (done.affected, change) {
        (Some(1), _) => Ok(()),
        (_, Change::Insert { .. }) => Err(DbError::invalid("The row was not added")),
        (Some(0), _) if matches!(table.key, Key::Place(_)) => Err(DbError::invalid(
            "This row was changed or deleted by someone else since it was read. Refresh and try again.",
        )),
        (Some(0), _) => Err(DbError::invalid(
            "This row is not there any more. Refresh and try again.",
        )),
        (rows, _) => Err(DbError::invalid(format!(
            "This would have changed {} rows instead of one",
            rows.unwrap_or_default()
        ))),
    }
}
