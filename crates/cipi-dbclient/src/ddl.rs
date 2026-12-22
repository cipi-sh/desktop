//! Changes to tables and databases, written as SQL to read before it runs.

use serde::Deserialize;

use crate::error::DbError;
use crate::sql::dialect::Dialect;
use crate::sql::lex::{all_tokens, Token};
use crate::value::{Kind, Value};

/// A column as someone describes it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct ColumnDraft {
    /// Its name.
    pub name: String,
    /// Its type, as the server writes it.
    pub type_name: String,
    /// Whether it can be NULL.
    pub nullable: bool,
    /// Its default, as SQL: `0`, `'new'`, `CURRENT_TIMESTAMP`; empty for none.
    pub default: String,
    /// Whether the server numbers it.
    pub auto: bool,
    /// Its comment (`MySQL`, `PostgreSQL`).
    pub comment: String,
}

/// A change to the structure.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
#[allow(missing_docs)]
pub enum Action {
    /// A new table.
    CreateTable {
        schema: String,
        name: String,
        columns: Vec<ColumnDraft>,
        primary: Vec<String>,
    },
    /// Another name for a table.
    RenameTable {
        schema: String,
        name: String,
        to: String,
    },
    /// All its rows go, the table stays.
    Truncate { schema: String, name: String },
    /// A table or a view goes, with everything in it.
    Drop {
        schema: String,
        name: String,
        /// `table`, `view` or `materialized_view`.
        kind: String,
    },
    /// Another column.
    AddColumn {
        schema: String,
        table: String,
        column: ColumnDraft,
    },
    /// A column described anew.
    ChangeColumn {
        schema: String,
        table: String,
        before: ColumnDraft,
        column: ColumnDraft,
    },
    /// A column goes, with its values.
    DropColumn {
        schema: String,
        table: String,
        name: String,
    },
    /// A new index.
    CreateIndex {
        schema: String,
        table: String,
        name: String,
        columns: Vec<String>,
        unique: bool,
    },
    /// An index goes.
    DropIndex {
        schema: String,
        table: String,
        name: String,
    },
    /// A new foreign key.
    AddForeignKey {
        schema: String,
        table: String,
        columns: Vec<String>,
        to_schema: String,
        to_table: String,
        to_columns: Vec<String>,
        on_update: String,
        on_delete: String,
    },
    /// A foreign key goes, its columns stay.
    DropForeignKey {
        schema: String,
        table: String,
        name: String,
    },
    /// A new database.
    CreateDatabase { name: String },
    /// A database goes, with everything in it.
    DropDatabase { name: String },
    /// A new schema (`PostgreSQL`).
    CreateSchema { name: String },
    /// A schema goes, with everything in it.
    DropSchema { name: String },
}

/// The statements for a change.
#[allow(clippy::too_many_lines)]
pub fn plan(dialect: Dialect, action: &Action) -> Result<Vec<String>, DbError> {
    let name_of = |name: &str| required(name).map(|name| dialect.name(name));
    let alter = |schema: &str, table: &str| {
        required(table).map(|table| format!("ALTER TABLE {}", dialect.table(schema, table)))
    };
    let one = |sql: String| Ok(vec![sql]);
    match action {
        Action::CreateTable {
            schema,
            name,
            columns,
            primary,
        } => create_table(dialect, schema, required(name)?, columns, primary),
        Action::RenameTable { schema, name, to } => one(format!(
            "{} RENAME TO {}",
            alter(schema, name)?,
            name_of(to)?
        )),
        Action::Truncate { schema, name } => {
            let table = dialect.table(schema, required(name)?);
            one(if dialect == Dialect::Sqlite {
                format!("DELETE FROM {table}")
            } else {
                format!("TRUNCATE TABLE {table}")
            })
        }
        Action::Drop { schema, name, kind } => {
            let word = match kind.as_str() {
                "view" => "VIEW",
                "materialized_view" => "MATERIALIZED VIEW",
                _ => "TABLE",
            };
            one(format!(
                "DROP {word} {}",
                dialect.table(schema, required(name)?)
            ))
        }
        Action::AddColumn {
            schema,
            table,
            column,
        } => {
            let mut all = vec![format!(
                "{} ADD COLUMN {}",
                alter(schema, table)?,
                column_sql(dialect, column, false)?
            )];
            all.extend(comment(dialect, schema, table, column));
            Ok(all)
        }
        Action::ChangeColumn {
            schema,
            table,
            before,
            column,
        } => change_column(dialect, schema, required(table)?, before, column),
        Action::DropColumn {
            schema,
            table,
            name,
        } => one(format!(
            "{} DROP COLUMN {}",
            alter(schema, table)?,
            name_of(name)?
        )),
        Action::CreateIndex {
            schema,
            table,
            name,
            columns,
            unique,
        } => {
            let unique = if *unique { "UNIQUE " } else { "" };
            one(format!(
                "CREATE {unique}INDEX {} ON {} ({})",
                name_of(name)?,
                dialect.table(schema, required(table)?),
                names(dialect, columns)?
            ))
        }
        Action::DropIndex {
            schema,
            table,
            name,
        } => one(match dialect {
            Dialect::Mysql if name == "PRIMARY" => {
                format!("{} DROP PRIMARY KEY", alter(schema, table)?)
            }
            Dialect::Mysql => format!("{} DROP INDEX {}", alter(schema, table)?, name_of(name)?),
            _ => format!("DROP INDEX {}", dialect.table(schema, required(name)?)),
        }),
        Action::AddForeignKey {
            schema,
            table,
            columns,
            to_schema,
            to_table,
            to_columns,
            on_update,
            on_delete,
        } => {
            if dialect == Dialect::Sqlite {
                return Err(sqlite_cannot("add a foreign key to a table that exists"));
            }
            one(format!(
                "{} ADD FOREIGN KEY ({}) REFERENCES {} ({}) ON UPDATE {} ON DELETE {}",
                alter(schema, table)?,
                names(dialect, columns)?,
                dialect.table(to_schema, required(to_table)?),
                names(dialect, to_columns)?,
                rule(on_update)?,
                rule(on_delete)?,
            ))
        }
        Action::DropForeignKey {
            schema,
            table,
            name,
        } => one(match dialect {
            Dialect::Mysql => {
                format!(
                    "{} DROP FOREIGN KEY {}",
                    alter(schema, table)?,
                    name_of(name)?
                )
            }
            Dialect::Postgres => {
                format!(
                    "{} DROP CONSTRAINT {}",
                    alter(schema, table)?,
                    name_of(name)?
                )
            }
            Dialect::Sqlite => return Err(sqlite_cannot("drop a foreign key")),
        }),
        Action::CreateDatabase { name } => one(match dialect {
            Dialect::Mysql => format!("CREATE DATABASE {} CHARACTER SET utf8mb4", name_of(name)?),
            Dialect::Postgres => format!("CREATE DATABASE {}", name_of(name)?),
            Dialect::Sqlite => return Err(one_file()),
        }),
        Action::DropDatabase { name } => match dialect {
            Dialect::Sqlite => Err(one_file()),
            _ => one(format!("DROP DATABASE {}", name_of(name)?)),
        },
        Action::CreateSchema { name } => one(format!("CREATE SCHEMA {}", name_of(name)?)),
        Action::DropSchema { name } => one(format!("DROP SCHEMA {} CASCADE", name_of(name)?)),
    }
}

fn required(name: &str) -> Result<&str, DbError> {
    if name.trim().is_empty() {
        Err(DbError::invalid("A name is missing"))
    } else {
        Ok(name)
    }
}

fn sqlite_cannot(what: &str) -> DbError {
    DbError::Unsupported(format!(
        "SQLite cannot {what}. Create a new table, copy the rows, and swap the names."
    ))
}

fn one_file() -> DbError {
    DbError::Unsupported("An SQLite database is its file.".to_owned())
}

fn names(dialect: Dialect, names: &[String]) -> Result<String, DbError> {
    if names.is_empty() {
        return Err(DbError::invalid("Choose at least one column"));
    }
    let quoted: Result<Vec<_>, _> = names
        .iter()
        .map(|name| required(name).map(|name| dialect.name(name)))
        .collect();
    Ok(quoted?.join(", "))
}

fn rule(rule: &str) -> Result<String, DbError> {
    let rule = rule.trim().to_ascii_uppercase();
    match rule.as_str() {
        "" => Ok("NO ACTION".to_owned()),
        "CASCADE" | "SET NULL" | "SET DEFAULT" | "RESTRICT" | "NO ACTION" => Ok(rule),
        _ => Err(DbError::invalid(format!("There is no rule called {rule}"))),
    }
}

/// A type or a default is SQL that someone typed. It has to stay in its place:
/// no second statement, no comma that would start another column, no comment
/// that would hide what follows.
fn fragment<'a>(dialect: Dialect, sql: &'a str, what: &str) -> Result<&'a str, DbError> {
    let sql = sql.trim();
    let mut depth = 0_i32;
    let mut fine = !sql.is_empty();
    for (token, text) in all_tokens(dialect, sql) {
        fine &= match token {
            Token::Blank => text.trim().is_empty(),
            Token::Text | Token::Name => {
                text.len() > 1 && text.ends_with(['\'', '"', '`', '$', ']'])
            }
            Token::Symbol(b';') | Token::HintOpen | Token::HintClose => false,
            Token::Symbol(b',') => depth > 0,
            Token::Symbol(b'(') => {
                depth += 1;
                true
            }
            Token::Symbol(b')') => {
                depth -= 1;
                depth >= 0
            }
            _ => true,
        };
    }
    if fine && depth == 0 {
        Ok(sql)
    } else {
        Err(DbError::invalid(format!("This is not {what}: {sql}")))
    }
}

fn column_sql(dialect: Dialect, column: &ColumnDraft, is_key: bool) -> Result<String, DbError> {
    let name = dialect.name(required(&column.name)?);
    let type_name = fragment(dialect, &column.type_name, "a type")?;
    if column.auto && dialect == Dialect::Sqlite {
        return Ok(format!("{name} INTEGER PRIMARY KEY AUTOINCREMENT"));
    }
    let mut sql = format!("{name} {type_name}");
    if column.auto && dialect == Dialect::Postgres {
        sql.push_str(" GENERATED BY DEFAULT AS IDENTITY");
    }
    if !column.nullable || is_key {
        sql.push_str(" NOT NULL");
    } else if dialect == Dialect::Mysql {
        sql.push_str(" NULL");
    }
    if !column.default.trim().is_empty() && !column.auto {
        sql.push_str(" DEFAULT ");
        sql.push_str(fragment(dialect, &column.default, "a default")?);
    }
    if column.auto && dialect == Dialect::Mysql {
        sql.push_str(" AUTO_INCREMENT");
    }
    if !column.comment.is_empty() && dialect == Dialect::Mysql {
        sql.push_str(" COMMENT ");
        sql.push_str(&text(dialect, &column.comment));
    }
    Ok(sql)
}

fn text(dialect: Dialect, text: &str) -> String {
    dialect.literal(&Value::from(text), Kind::Text)
}

/// `PostgreSQL` keeps comments apart from the columns.
fn comment(dialect: Dialect, schema: &str, table: &str, column: &ColumnDraft) -> Option<String> {
    (dialect == Dialect::Postgres && !column.comment.is_empty()).then(|| {
        format!(
            "COMMENT ON COLUMN {}.{} IS {}",
            dialect.table(schema, table),
            dialect.name(&column.name),
            text(dialect, &column.comment)
        )
    })
}

fn create_table(
    dialect: Dialect,
    schema: &str,
    name: &str,
    columns: &[ColumnDraft],
    primary: &[String],
) -> Result<Vec<String>, DbError> {
    if columns.is_empty() {
        return Err(DbError::invalid("A table needs at least one column"));
    }
    let numbered = dialect == Dialect::Sqlite && columns.iter().any(|c| c.auto);
    let mut lines = columns
        .iter()
        .map(|c| column_sql(dialect, c, primary.contains(&c.name)))
        .collect::<Result<Vec<_>, _>>()?;
    if !primary.is_empty() && !numbered {
        lines.push(format!("PRIMARY KEY ({})", names(dialect, primary)?));
    }
    let mut all = vec![format!(
        "CREATE TABLE {} (\n    {}\n)",
        dialect.table(schema, name),
        lines.join(",\n    ")
    )];
    all.extend(
        columns
            .iter()
            .filter_map(|c| comment(dialect, schema, name, c)),
    );
    Ok(all)
}

fn change_column(
    dialect: Dialect,
    schema: &str,
    table: &str,
    before: &ColumnDraft,
    column: &ColumnDraft,
) -> Result<Vec<String>, DbError> {
    let alter = format!("ALTER TABLE {}", dialect.table(schema, table));
    let (old, new) = (
        dialect.name(&before.name),
        dialect.name(required(&column.name)?),
    );
    let renamed = before.name != column.name;
    let same = ColumnDraft {
        name: before.name.clone(),
        ..column.clone()
    } == *before;
    let rename = renamed.then(|| format!("{alter} RENAME COLUMN {old} TO {new}"));
    if same {
        return Ok(rename.into_iter().collect());
    }
    match dialect {
        Dialect::Mysql => Ok(vec![format!(
            "{alter} CHANGE COLUMN {old} {}",
            column_sql(dialect, column, false)?
        )]),
        Dialect::Sqlite => Err(sqlite_cannot("change a column besides its name")),
        Dialect::Postgres => {
            let mut parts = Vec::new();
            if before.type_name != column.type_name {
                let to = fragment(dialect, &column.type_name, "a type")?;
                parts.push(format!("ALTER COLUMN {new} TYPE {to} USING {new}::{to}"));
            }
            if before.default != column.default {
                parts.push(if column.default.trim().is_empty() {
                    format!("ALTER COLUMN {new} DROP DEFAULT")
                } else {
                    let to = fragment(dialect, &column.default, "a default")?;
                    format!("ALTER COLUMN {new} SET DEFAULT {to}")
                });
            }
            if before.nullable != column.nullable {
                let word = if column.nullable { "DROP" } else { "SET" };
                parts.push(format!("ALTER COLUMN {new} {word} NOT NULL"));
            }
            let mut all: Vec<String> = rename.into_iter().collect();
            if !parts.is_empty() {
                all.push(format!("{alter}\n    {}", parts.join(",\n    ")));
            }
            if before.comment != column.comment {
                all.push(format!(
                    "COMMENT ON COLUMN {}.{new} IS {}",
                    dialect.table(schema, table),
                    if column.comment.is_empty() {
                        "NULL".to_owned()
                    } else {
                        text(dialect, &column.comment)
                    }
                ));
            }
            Ok(all)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Dialect::{Mysql, Postgres, Sqlite};

    fn column(name: &str, type_name: &str) -> ColumnDraft {
        ColumnDraft {
            name: name.into(),
            type_name: type_name.into(),
            ..ColumnDraft::default()
        }
    }

    fn create(columns: Vec<ColumnDraft>, primary: &[&str]) -> Action {
        Action::CreateTable {
            schema: String::new(),
            name: "t".into(),
            columns,
            primary: primary.iter().map(|p| (*p).to_owned()).collect(),
        }
    }

    #[test]
    fn a_table_is_written_for_each_engine() {
        let id = ColumnDraft {
            auto: true,
            ..column("id", "bigint")
        };
        let state = ColumnDraft {
            nullable: true,
            default: "'new'".into(),
            comment: "it's".into(),
            ..column("state", "varchar(20)")
        };
        let action = create(vec![id, state], &["id"]);
        for (dialect, sql) in [
            (Mysql, vec![
                "CREATE TABLE `t` (\n    `id` bigint NOT NULL AUTO_INCREMENT,\n    \
                 `state` varchar(20) NULL DEFAULT 'new' COMMENT 'it\\'s',\n    PRIMARY KEY (`id`)\n)",
            ]),
            (Postgres, vec![
                "CREATE TABLE \"t\" (\n    \"id\" bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,\n    \
                 \"state\" varchar(20) DEFAULT 'new',\n    PRIMARY KEY (\"id\")\n)",
                "COMMENT ON COLUMN \"t\".\"state\" IS 'it''s'",
            ]),
            (Sqlite, vec![
                "CREATE TABLE \"t\" (\n    \"id\" INTEGER PRIMARY KEY AUTOINCREMENT,\n    \
                 \"state\" varchar(20) DEFAULT 'new'\n)",
            ]),
        ] {
            assert_eq!(plan(dialect, &action).unwrap(), sql);
        }
    }

    #[test]
    fn a_type_stays_in_its_place() {
        for (dialect, sql, fine) in [
            (Mysql, "decimal(10,2) unsigned", true),
            (Mysql, "enum('a;b','c')", true),
            (Postgres, "timestamp with time zone", true),
            (Mysql, "", false),
            (Mysql, "int, x int", false),
            (Mysql, "int); DROP TABLE a; -- ", false),
            (Mysql, "int -- ", false),
            (Mysql, "int /* x */", false),
            (Mysql, "int) (", false),
            (Mysql, "enum('a", false),
        ] {
            let action = create(vec![column("a", sql)], &[]);
            assert_eq!(plan(dialect, &action).is_ok(), fine, "{sql}");
        }
    }

    #[test]
    fn a_column_changes_only_what_differs() {
        let before = ColumnDraft {
            nullable: true,
            ..column("a", "text")
        };
        let change = |column: ColumnDraft| Action::ChangeColumn {
            schema: "public".into(),
            table: "t".into(),
            before: before.clone(),
            column,
        };
        let same = ColumnDraft {
            name: "b".into(),
            ..before.clone()
        };
        assert_eq!(
            plan(Postgres, &change(same.clone())).unwrap(),
            ["ALTER TABLE \"public\".\"t\" RENAME COLUMN \"a\" TO \"b\""]
        );
        let more = ColumnDraft {
            type_name: "int".into(),
            nullable: false,
            default: "0".into(),
            ..same
        };
        assert_eq!(
            plan(Postgres, &change(more.clone())).unwrap(),
            [
                "ALTER TABLE \"public\".\"t\" RENAME COLUMN \"a\" TO \"b\"",
                "ALTER TABLE \"public\".\"t\"\n    ALTER COLUMN \"b\" TYPE int USING \"b\"::int,\n    \
                 ALTER COLUMN \"b\" SET DEFAULT 0,\n    ALTER COLUMN \"b\" SET NOT NULL",
            ]
        );
        assert_eq!(
            plan(Mysql, &change(more.clone())).unwrap(),
            ["ALTER TABLE `public`.`t` CHANGE COLUMN `a` `b` int NOT NULL DEFAULT 0"]
        );
        assert!(plan(Sqlite, &change(more)).is_err());
    }
}
