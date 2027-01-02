use super::{
    key, missing, Database, ForeignKey, Index, Object, Objects, Routine, Table, TableColumn,
    TableEntry, TableKind, Trigger, User,
};
use crate::conn::{fetch, Connection, RowExt};
use crate::error::DbError;
use crate::options::Engine;
use crate::sql::dialect::Dialect;
use crate::value::{Kind, Row, Value};

const SYSTEM: &[&str] = &["information_schema", "mysql", "performance_schema", "sys"];

pub(super) const NAMES: &str =
    "SELECT '', table_name, column_name FROM information_schema.columns \
     WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position";

/// Every column with its table, for a drawing of them all.
pub(super) const DIAGRAM: &str = "SELECT '', c.table_name, t.table_type, c.column_name, \
     c.column_type, c.is_nullable, c.column_key = 'PRI', c.column_key = 'UNI', c.column_comment, \
     t.table_comment FROM information_schema.columns c \
     JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name \
     WHERE c.table_schema = DATABASE() ORDER BY c.table_name, c.ordinal_position";

pub(super) async fn databases(
    conn: &mut dyn Connection,
    sizes: bool,
) -> Result<Vec<Database>, DbError> {
    let sql = if sizes {
        "SELECT s.schema_name, s.default_character_set_name, SUM(t.data_length + t.index_length) \
         FROM information_schema.schemata s \
         LEFT JOIN information_schema.tables t ON t.table_schema = s.schema_name \
         GROUP BY s.schema_name, s.default_character_set_name ORDER BY s.schema_name"
    } else {
        "SELECT schema_name, default_character_set_name, NULL \
         FROM information_schema.schemata ORDER BY schema_name"
    };
    let rows = fetch(conn, sql, &[]).await?;
    Ok(rows
        .iter()
        .map(|row| {
            let name = row.text(0);
            Database {
                system: SYSTEM.contains(&name.as_str()),
                name,
                encoding: row.text(1),
                size: row.number(2),
            }
        })
        .collect())
}

pub(super) async fn objects(conn: &mut dyn Connection) -> Result<Objects, DbError> {
    let tables = fetch(
        conn,
        "SELECT table_name, table_type, table_rows, data_length + index_length, table_comment \
         FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name",
        &[],
    )
    .await?;
    let routines = fetch(
        conn,
        "SELECT routine_name, LOWER(routine_type) FROM information_schema.routines \
         WHERE routine_schema = DATABASE() UNION ALL \
         SELECT event_name, 'event' FROM information_schema.events \
         WHERE event_schema = DATABASE() ORDER BY 1",
        &[],
    )
    .await?;
    let triggers = fetch(
        conn,
        "SELECT trigger_name, event_object_table, CONCAT(action_timing, ' ', event_manipulation) \
         FROM information_schema.triggers WHERE trigger_schema = DATABASE() ORDER BY 2, 1",
        &[],
    )
    .await?;
    Ok(Objects {
        schemas: Vec::new(),
        tables: tables
            .iter()
            .map(|row| {
                let kind = table_kind(&row.text(1));
                let is_table = kind == TableKind::Table;
                TableEntry {
                    schema: String::new(),
                    name: row.text(0),
                    kind,
                    rows: row.number(2).filter(|_| is_table),
                    size: row.number(3).filter(|_| is_table),
                    // A view's comment is always the word VIEW.
                    comment: if is_table { row.text(4) } else { String::new() },
                }
            })
            .collect(),
        routines: routines
            .iter()
            .map(|row| Routine {
                schema: String::new(),
                name: row.text(0),
                kind: row.text(1),
                arguments: String::new(),
            })
            .collect(),
        triggers: triggers.iter().map(trigger).collect(),
    })
}

fn trigger(row: &Row) -> Trigger {
    Trigger {
        schema: String::new(),
        name: row.text(0),
        table: row.text(1),
        timing: row.text(2),
    }
}

pub(super) fn table_kind(name: &str) -> TableKind {
    if name.contains("VIEW") {
        TableKind::View
    } else {
        TableKind::Table
    }
}

pub(super) async fn table(conn: &mut dyn Connection, name: &str) -> Result<Table, DbError> {
    let this = [Value::from(name)];
    let found = fetch(
        conn,
        "SELECT table_type FROM information_schema.tables \
         WHERE table_schema = DATABASE() AND table_name = ?",
        &this,
    )
    .await?;
    let kind = table_kind(&found.first().ok_or_else(|| missing("such table"))?.text(0));
    let mariadb = conn.server().engine == Engine::Mariadb;
    let columns: Vec<TableColumn> = fetch(
        conn,
        "SELECT column_name, column_type, is_nullable, column_default, extra, column_comment, \
         generation_expression, collation_name, character_maximum_length \
         FROM information_schema.columns \
         WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position",
        &this,
    )
    .await?
    .iter()
    .map(|row| column(row, mariadb))
    .collect();
    let mut indexes: Vec<Index> = Vec::new();
    if kind == TableKind::Table {
        let sql = format!("SHOW INDEX FROM {}", Dialect::Mysql.name(name));
        for row in fetch(conn, &sql, &[]).await? {
            let part = match (row.opt(4), row.number(7), row.opt(14)) {
                (Some(column), Some(length), _) => format!("{column}({length})"),
                (Some(column), None, _) => column,
                (None, _, expression) => format!("({})", expression.unwrap_or_default()),
            };
            match indexes.iter_mut().find(|i| i.name == row.text(2)) {
                Some(index) => index.columns.push(part),
                None => indexes.push(Index {
                    name: row.text(2),
                    columns: vec![part],
                    unique: row.text(1) == "0",
                    primary: row.text(2) == "PRIMARY",
                    method: row.text(10),
                    condition: None,
                }),
            }
        }
    }
    let triggers = fetch(
        conn,
        "SELECT trigger_name, event_object_table, CONCAT(action_timing, ' ', event_manipulation) \
         FROM information_schema.triggers \
         WHERE trigger_schema = DATABASE() AND event_object_table = ? ORDER BY 1",
        &this,
    )
    .await?;
    Ok(Table {
        schema: String::new(),
        name: name.to_owned(),
        kind,
        key: if kind.holds_rows() {
            key(&indexes, &columns)
        } else {
            super::Key::None
        },
        columns,
        indexes,
        foreign_keys: foreign_keys(conn, "k.table_name", &this).await?,
        referenced_by: foreign_keys(conn, "k.referenced_table_name", &this).await?,
        triggers: triggers.iter().map(trigger).collect(),
        checks: checks(conn, mariadb, &this).await,
    })
}

/// Checks came with `MySQL` 8.0.16 and `MariaDB` 10.2: older servers just have none.
async fn checks(conn: &mut dyn Connection, mariadb: bool, this: &[Value]) -> Vec<String> {
    let sql = if mariadb {
        "SELECT check_clause FROM information_schema.check_constraints \
         WHERE constraint_schema = DATABASE() AND table_name = ? ORDER BY constraint_name"
    } else {
        "SELECT c.check_clause FROM information_schema.check_constraints c \
         JOIN information_schema.table_constraints t ON t.constraint_schema = c.constraint_schema \
         AND t.constraint_name = c.constraint_name AND t.constraint_type = 'CHECK' \
         WHERE c.constraint_schema = DATABASE() AND t.table_name = ? ORDER BY c.constraint_name"
    };
    fetch(conn, sql, this)
        .await
        .map(|rows| rows.iter().map(|row| row.text(0)).collect())
        .unwrap_or_default()
}

fn column(row: &Row, mariadb: bool) -> TableColumn {
    let type_name = row.text(1);
    let extra = row.text(4).to_uppercase();
    let word = type_name.split(['(', ' ']).next().unwrap_or_default();
    let kind = match word {
        "bit" | "geometry" | "point" | "linestring" | "polygon" | "multipoint"
        | "multilinestring" | "multipolygon" | "geometrycollection" | "geomcollection" => {
            Kind::Binary
        }
        _ => Kind::of_type(&type_name),
    };
    let default = row.opt(3).and_then(|text| {
        if mariadb {
            return (text != "NULL").then_some(text);
        }
        let is_sql = extra.contains("DEFAULT_GENERATED")
            || kind.is_numeric()
            || text.starts_with("CURRENT_TIMESTAMP")
            || text.starts_with("b'");
        Some(if is_sql {
            text
        } else {
            Dialect::Mysql.literal(&Value::Text(text), Kind::Text)
        })
    });
    TableColumn {
        name: row.text(0),
        kind,
        nullable: row.flag(2),
        default,
        auto: extra.contains("AUTO_INCREMENT"),
        generated: row.opt(6).filter(|sql| !sql.is_empty()),
        options: if word == "enum" {
            members(&type_name)
        } else {
            Vec::new()
        },
        collation: row.text(7),
        comment: row.text(5),
        long: matches!(kind, Kind::Json) || row.number(8).is_some_and(|n| n > 500),
        type_name,
    }
}

/// The values of `enum('a','it''s')`.
fn members(type_name: &str) -> Vec<String> {
    let inside = type_name
        .split_once('(')
        .and_then(|(_, rest)| rest.strip_suffix(')'))
        .unwrap_or_default();
    super::super::sql::lex::tokens(Dialect::Sqlite, inside)
        .into_iter()
        .filter_map(|(_, text)| text.strip_prefix('\'')?.strip_suffix('\''))
        .map(|text| text.replace("''", "'"))
        .collect()
}

pub(super) async fn foreign_keys(
    conn: &mut dyn Connection,
    whose: &str,
    this: &[Value],
) -> Result<Vec<ForeignKey>, DbError> {
    let sql = format!(
        "SELECT k.constraint_name, k.table_name, k.column_name, \
         IF(k.referenced_table_schema = DATABASE(), '', k.referenced_table_schema), \
         k.referenced_table_name, k.referenced_column_name, r.update_rule, r.delete_rule, \
         IF(k.table_schema = DATABASE(), '', k.table_schema) \
         FROM information_schema.key_column_usage k \
         JOIN information_schema.referential_constraints r \
         ON r.constraint_schema = k.constraint_schema AND r.constraint_name = k.constraint_name \
         AND r.table_name = k.table_name \
         WHERE k.referenced_table_name IS NOT NULL AND k.constraint_schema = DATABASE() \
         AND {whose} = ? ORDER BY k.table_name, k.constraint_name, k.ordinal_position"
    );
    let mut keys: Vec<ForeignKey> = Vec::new();
    for row in fetch(conn, &sql, this).await? {
        let same = keys
            .last_mut()
            .filter(|k| k.name == row.text(0) && k.table == row.text(1));
        if let Some(key) = same {
            key.columns.push(row.text(2));
            key.to_columns.push(row.text(5));
            continue;
        }
        keys.push(ForeignKey {
            name: row.text(0),
            schema: row.text(8),
            table: row.text(1),
            columns: vec![row.text(2)],
            to_schema: row.text(3),
            to_table: row.text(4),
            to_columns: vec![row.text(5)],
            on_update: row.text(6),
            on_delete: row.text(7),
        });
    }
    Ok(keys)
}

pub(super) async fn definition(
    conn: &mut dyn Connection,
    object: &Object,
) -> Result<String, DbError> {
    let quoted = |name: &str| Dialect::Mysql.name(name);
    // The text is in another place for each kind of thing.
    let (sql, place) = match object {
        Object::Table { name, .. } => (format!("SHOW CREATE TABLE {}", quoted(name)), 1),
        Object::Routine { name, kind, .. } => {
            let (word, place) = match kind.as_str() {
                "procedure" => ("PROCEDURE", 2),
                "event" => ("EVENT", 3),
                _ => ("FUNCTION", 2),
            };
            (format!("SHOW CREATE {word} {}", quoted(name)), place)
        }
        Object::Trigger { name, .. } => (format!("SHOW CREATE TRIGGER {}", quoted(name)), 2),
    };
    let rows = fetch(conn, &sql, &[]).await?;
    rows.first().and_then(|row| row.opt(place)).ok_or_else(|| {
        DbError::Invalid("The server shows this only to its owner and to administrators".to_owned())
    })
}

pub(super) async fn users(conn: &mut dyn Connection) -> Result<Vec<User>, DbError> {
    let rows = fetch(
        conn,
        "SELECT user, host, super_priv, plugin FROM mysql.user ORDER BY user, host",
        &[],
    )
    .await?;
    Ok(rows
        .iter()
        .map(|row| User {
            name: row.text(0),
            host: row.text(1),
            superuser: row.text(2) == "Y",
            login: !row.text(1).is_empty(),
            notes: row.opt(3).filter(|p| !p.is_empty()).into_iter().collect(),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enum_values_are_read_from_the_type() {
        assert_eq!(members("enum('new','it''s, paid')"), ["new", "it's, paid"]);
        assert!(members("int").is_empty());
    }
}
