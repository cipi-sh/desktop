use super::{
    key, missing, Database, ForeignKey, Index, Key, Object, Objects, Table, TableColumn,
    TableEntry, TableKind, Trigger,
};
use crate::conn::{fetch, Connection, RowExt};
use crate::error::DbError;
use crate::sql::dialect::Dialect;
use crate::sql::lex::{tokens, Token};
use crate::value::{Kind, Row, Value};

pub(super) const NAMES: &str = "SELECT '', m.name, c.name FROM sqlite_master m \
     JOIN pragma_table_xinfo(m.name) c WHERE m.type IN ('table', 'view') \
     AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, c.cid";

/// Every column with its table, for a drawing of them all.
pub(super) const DIAGRAM: &str = "SELECT '', m.name, m.type, c.name, LOWER(c.type), \
     c.\"notnull\" = 0 AND c.pk = 0, c.pk > 0, \
     EXISTS (SELECT 1 FROM pragma_index_list(m.name) i WHERE i.\"unique\" AND NOT i.partial \
      AND i.origin <> 'pk' AND (SELECT COUNT(*) FROM pragma_index_info(i.name)) = 1 \
      AND (SELECT name FROM pragma_index_info(i.name)) = c.name), '', m.sql \
     FROM sqlite_master m JOIN pragma_table_xinfo(m.name) c \
     WHERE m.type IN ('table', 'view') AND c.hidden <> 1 \
     AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, c.cid";

/// Up to this size every table is counted: it takes no time.
const COUNTED: u64 = 64 << 20;

pub(super) async fn databases(conn: &mut dyn Connection) -> Result<Vec<Database>, DbError> {
    let encoding = fetch(conn, "PRAGMA encoding", &[]).await?;
    Ok(vec![Database {
        name: "main".to_owned(),
        size: Some(size(conn).await?),
        system: false,
        encoding: encoding.first().map(|r| r.text(0)).unwrap_or_default(),
    }])
}

async fn size(conn: &mut dyn Connection) -> Result<u64, DbError> {
    let mut size = 1;
    for pragma in ["PRAGMA page_count", "PRAGMA page_size"] {
        let rows = fetch(conn, pragma, &[]).await?;
        size *= rows.first().and_then(|r| r.number(0)).unwrap_or_default();
    }
    Ok(size)
}

pub(super) async fn objects(conn: &mut dyn Connection) -> Result<Objects, DbError> {
    let small = size(conn).await? <= COUNTED;
    let rows = fetch(
        conn,
        "SELECT type, name, tbl_name, sql FROM sqlite_master \
         WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
        &[],
    )
    .await?;
    let mut found = Objects::default();
    for row in rows {
        let (name, sql) = (row.text(1), row.text(3));
        match row.text(0).as_str() {
            "table" | "view" => {
                let kind = table_kind(&row.text(0), &sql);
                let count = format!("SELECT count(*) FROM {}", Dialect::Sqlite.name(&name));
                let rows = if small && kind == TableKind::Table {
                    let rows = fetch(conn, &count, &[]).await.unwrap_or_default();
                    rows.first().and_then(|r| r.number(0))
                } else {
                    None
                };
                found.tables.push(TableEntry {
                    schema: String::new(),
                    name,
                    kind,
                    rows,
                    size: None,
                    comment: String::new(),
                });
            }
            "trigger" => found.triggers.push(trigger(&row)),
            _ => {}
        }
    }
    Ok(found)
}

pub(super) fn table_kind(kind: &str, sql: &str) -> TableKind {
    if kind == "view" {
        TableKind::View
    } else if words(sql).get(1).is_some_and(|w| w == "VIRTUAL") {
        TableKind::Foreign
    } else {
        TableKind::Table
    }
}

fn words(sql: &str) -> Vec<String> {
    tokens(Dialect::Sqlite, sql)
        .into_iter()
        .filter(|(token, _)| *token == Token::Word)
        .map(|(_, text)| text.to_ascii_uppercase())
        .collect()
}

/// A row of `sqlite_master` about a trigger.
fn trigger(row: &Row) -> Trigger {
    let words = words(&row.text(3));
    let timing = words
        .iter()
        .skip(1)
        .filter(|w| {
            matches!(
                w.as_str(),
                "BEFORE" | "AFTER" | "INSTEAD" | "OF" | "INSERT" | "UPDATE" | "DELETE"
            )
        })
        .take_while(|w| !matches!(w.as_str(), "ON" | "BEGIN"));
    let mut said = Vec::new();
    for word in timing {
        said.push(word.clone());
        if matches!(word.as_str(), "INSERT" | "UPDATE" | "DELETE") {
            break;
        }
    }
    Trigger {
        schema: String::new(),
        name: row.text(1),
        table: row.text(2),
        timing: said.join(" "),
    }
}

pub(super) async fn table(conn: &mut dyn Connection, name: &str) -> Result<Table, DbError> {
    let this = [Value::from(name)];
    let found = fetch(
        conn,
        "SELECT type, sql FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?",
        &this,
    )
    .await?;
    let found = found.first().ok_or_else(|| missing("such table"))?;
    let (kind, sql) = (table_kind(&found.text(0), &found.text(1)), found.text(1));
    let info = fetch(
        conn,
        "SELECT name, type, \"notnull\", dflt_value, pk, hidden FROM pragma_table_xinfo(?) \
         WHERE hidden <> 1 ORDER BY cid",
        &this,
    )
    .await?;
    let numbered = numbers_itself(&info);
    let columns: Vec<TableColumn> = info
        .iter()
        .map(|row| {
            let type_name = row.text(1).to_lowercase();
            TableColumn {
                name: row.text(0),
                kind: Kind::of_type(&type_name),
                type_name,
                nullable: !row.flag(2) && row.text(4) == "0",
                default: row.opt(3),
                auto: numbered.as_ref() == Some(&row.text(0)),
                generated: matches!(row.text(5).as_str(), "2" | "3")
                    .then(|| "generated".to_owned()),
                // Any column can hold anything.
                long: true,
                ..TableColumn::default()
            }
        })
        .collect();
    let indexes = indexes(conn, &info, &this).await?;
    let triggers = fetch(
        conn,
        "SELECT type, name, tbl_name, sql FROM sqlite_master \
         WHERE type = 'trigger' AND tbl_name = ? ORDER BY name",
        &this,
    )
    .await?;
    let without_rowid = words(&sql).windows(2).any(|w| w == ["WITHOUT", "ROWID"]);
    let hidden = ["rowid", "_rowid_", "oid"]
        .into_iter()
        .find(|alias| !columns.iter().any(|c| c.name.eq_ignore_ascii_case(alias)));
    let key = match hidden {
        _ if !kind.holds_rows() => Key::None,
        Some(alias) if !without_rowid => Key::Place(vec![alias.to_owned()]),
        _ => key(&indexes, &columns),
    };
    Ok(Table {
        schema: String::new(),
        name: name.to_owned(),
        kind,
        key,
        columns,
        indexes,
        foreign_keys: foreign_keys(conn, "m.name = ?", &this).await?,
        referenced_by: foreign_keys(conn, "f.\"table\" = ? COLLATE NOCASE", &this).await?,
        triggers: triggers.iter().map(trigger).collect(),
        checks: Vec::new(),
    })
}

/// The column that is another name of the row's number: the primary key, when
/// it is a single `INTEGER`.
fn numbers_itself(info: &[Row]) -> Option<String> {
    let mut keys = info.iter().filter(|row| row.text(4) != "0");
    let only = keys.next().filter(|_| keys.next().is_none())?;
    only.text(1)
        .eq_ignore_ascii_case("integer")
        .then(|| only.text(0))
}

async fn indexes(
    conn: &mut dyn Connection,
    info: &[Row],
    this: &[Value],
) -> Result<Vec<Index>, DbError> {
    let mut keys: Vec<&Row> = info.iter().filter(|row| row.text(4) != "0").collect();
    keys.sort_by_key(|row| row.number(4));
    let mut found = Vec::new();
    if !keys.is_empty() {
        found.push(Index {
            name: "PRIMARY KEY".to_owned(),
            columns: keys.iter().map(|row| row.text(0)).collect(),
            unique: true,
            primary: true,
            method: String::new(),
            condition: None,
        });
    }
    let rows = fetch(
        conn,
        "SELECT i.name, i.\"unique\", i.origin, i.partial, c.name, m.sql \
         FROM pragma_index_list(?) i JOIN pragma_index_info(i.name) c \
         LEFT JOIN sqlite_master m ON m.name = i.name AND m.type = 'index' \
         ORDER BY i.name, c.seqno",
        this,
    )
    .await?;
    for row in rows.iter().filter(|row| row.text(2) != "pk") {
        let column = row.opt(4).unwrap_or_else(|| "(expression)".to_owned());
        match found.last_mut() {
            Some(index) if index.name == row.text(0) => index.columns.push(column),
            _ => found.push(Index {
                name: row.text(0),
                columns: vec![column],
                unique: row.flag(1),
                primary: false,
                method: String::new(),
                condition: row.flag(3).then(|| {
                    let sql = row.text(5);
                    let lower = sql.to_ascii_lowercase();
                    let at = lower.rfind(" where ").map(|at| at + 7);
                    at.and_then(|at| sql.get(at..))
                        .unwrap_or_default()
                        .to_owned()
                }),
            }),
        }
    }
    Ok(found)
}

pub(super) async fn foreign_keys(
    conn: &mut dyn Connection,
    whose: &str,
    this: &[Value],
) -> Result<Vec<ForeignKey>, DbError> {
    let sql = format!(
        "SELECT m.name, f.id, f.\"from\", f.\"table\", f.\"to\", f.on_update, f.on_delete \
         FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f \
         WHERE m.type = 'table' AND {whose} ORDER BY m.name, f.id, f.seq"
    );
    let mut keys: Vec<(String, ForeignKey)> = Vec::new();
    for row in fetch(conn, &sql, this).await? {
        let id = format!("{}#{}", row.text(0), row.text(1));
        if let Some((_, key)) = keys.last_mut().filter(|(last, _)| *last == id) {
            key.columns.push(row.text(2));
            key.to_columns.extend(row.opt(4));
            continue;
        }
        keys.push((
            id,
            ForeignKey {
                name: String::new(),
                schema: String::new(),
                table: row.text(0),
                columns: vec![row.text(2)],
                to_schema: String::new(),
                to_table: row.text(3),
                to_columns: row.opt(4).into_iter().collect(),
                on_update: row.text(5),
                on_delete: row.text(6),
            },
        ));
    }
    Ok(keys.into_iter().map(|(_, key)| key).collect())
}

pub(super) async fn definition(
    conn: &mut dyn Connection,
    object: &Object,
) -> Result<String, DbError> {
    let (filter, name) = match object {
        Object::Table { name, .. } => (
            "tbl_name = ? AND type <> 'trigger' ORDER BY type IN ('table', 'view') DESC, name",
            name,
        ),
        Object::Trigger { name, .. } => ("name = ? AND type = 'trigger'", name),
        Object::Routine { .. } => return Err(missing("such routine")),
    };
    let sql = format!("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND {filter}");
    let rows = fetch(conn, &sql, &[Value::from(name.as_str())]).await?;
    if rows.is_empty() {
        return Err(missing("such table"));
    }
    let all: Vec<String> = rows.iter().map(|row| row.text(0)).collect();
    Ok(all.join(";\n\n"))
}
