use std::fmt::Write as _;

use super::{
    key, list, missing, Database, ForeignKey, Index, Object, Objects, Routine, Table, TableColumn,
    TableEntry, TableKind, Trigger, User,
};
use crate::conn::{fetch, Connection, RowExt};
use crate::error::DbError;
use crate::sql::dialect::Dialect;
use crate::value::{Kind, Row, Value};

/// Schemas that are not the server's own.
const OWN: &str = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";

/// Things an extension brought along are its business.
fn not_from_extension(oid: &str) -> String {
    format!("NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.objid = {oid} AND x.deptype = 'e')")
}

pub(super) const NAMES: &str = "SELECT n.nspname, c.relname, a.attname FROM pg_attribute a \
     JOIN pg_class c ON c.oid = a.attrelid AND c.relkind IN ('r', 'p', 'v', 'm', 'f') \
     JOIN pg_namespace n ON n.oid = c.relnamespace \
     WHERE a.attnum > 0 AND NOT a.attisdropped \
     AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' \
     ORDER BY n.nspname, c.relname, a.attnum";

/// Every column with its table, for a drawing of them all. The parts of a
/// partitioned table are left out: it is there itself.
pub(super) const DIAGRAM: &str = "SELECT n.nspname, c.relname, c.relkind, a.attname, \
     format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, \
     EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary \
      AND a.attnum = ANY (i.indkey)), \
     EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisunique \
      AND NOT i.indisprimary AND i.indpred IS NULL AND i.indnatts = 1 AND i.indkey[0] = a.attnum), \
     col_description(a.attrelid, a.attnum), obj_description(c.oid, 'pg_class') \
     FROM pg_attribute a \
     JOIN pg_class c ON c.oid = a.attrelid AND c.relkind IN ('r', 'p', 'v', 'm', 'f') \
     JOIN pg_namespace n ON n.oid = c.relnamespace \
     WHERE a.attnum > 0 AND NOT a.attisdropped \
     AND COALESCE(to_jsonb(c) ->> 'relispartition', 'false') = 'false' \
     AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' \
     AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.objid = c.oid AND e.deptype = 'e') \
     ORDER BY n.nspname, c.relname, a.attnum";

pub(super) async fn databases(
    conn: &mut dyn Connection,
    sizes: bool,
) -> Result<Vec<Database>, DbError> {
    let size = if sizes {
        "CASE WHEN has_database_privilege(oid, 'CONNECT') THEN pg_database_size(oid) END"
    } else {
        "NULL"
    };
    let sql = format!(
        "SELECT datname, pg_encoding_to_char(encoding), {size} FROM pg_database \
         WHERE datallowconn AND NOT datistemplate ORDER BY datname"
    );
    let rows = fetch(conn, &sql, &[]).await?;
    Ok(rows
        .iter()
        .map(|row| Database {
            name: row.text(0),
            encoding: row.text(1),
            size: row.number(2),
            system: row.text(0) == "postgres",
        })
        .collect())
}

pub(super) async fn objects(conn: &mut dyn Connection) -> Result<Objects, DbError> {
    let schemas = format!("SELECT nspname FROM pg_namespace n WHERE {OWN} ORDER BY nspname");
    let schemas = fetch(conn, &schemas, &[]).await?;
    let tables = format!(
        "SELECT n.nspname, c.relname, c.relkind, c.reltuples::bigint, \
         CASE WHEN c.relkind IN ('r', 'm') THEN pg_total_relation_size(c.oid) END, \
         obj_description(c.oid, 'pg_class') \
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
         WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND {OWN} AND {} \
         ORDER BY n.nspname, c.relname",
        not_from_extension("c.oid")
    );
    let tables = fetch(conn, &tables, &[]).await?;
    // `prokind` came with version 11: read by name, it is just missing before.
    let routines = format!(
        "SELECT n.nspname, p.proname, to_jsonb(p) ->> 'prokind', \
         pg_get_function_identity_arguments(p.oid) \
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace \
         WHERE {OWN} AND {} ORDER BY n.nspname, p.proname",
        not_from_extension("p.oid")
    );
    let routines = fetch(conn, &routines, &[]).await?;
    let triggers = fetch(conn, &format!("{TRIGGERS} AND {OWN} ORDER BY 1, 2, 3"), &[]).await?;
    Ok(Objects {
        schemas: schemas.iter().map(|row| row.text(0)).collect(),
        tables: tables
            .iter()
            .map(|row| TableEntry {
                schema: row.text(0),
                name: row.text(1),
                kind: table_kind(&row.text(2)),
                // -1 says that nobody has counted yet.
                rows: row.number(3).filter(|_| row.text(2) != "v"),
                size: row.number(4),
                comment: row.text(5),
            })
            .collect(),
        routines: routines
            .iter()
            .map(|row| Routine {
                schema: row.text(0),
                name: row.text(1),
                kind: match row.text(2).as_str() {
                    "p" => "procedure",
                    "a" => "aggregate",
                    _ => "function",
                }
                .to_owned(),
                arguments: row.text(3),
            })
            .collect(),
        triggers: triggers.iter().map(trigger).collect(),
    })
}

const TRIGGERS: &str = "SELECT n.nspname, c.relname, t.tgname, t.tgtype, pg_get_triggerdef(t.oid) \
     FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid \
     JOIN pg_namespace n ON n.oid = c.relnamespace WHERE NOT t.tgisinternal";

fn trigger(row: &Row) -> Trigger {
    let bits = row.number(3).unwrap_or_default();
    let when = match bits & 0b100_0010 {
        0b10 => "BEFORE",
        0b100_0000 => "INSTEAD OF",
        _ => "AFTER",
    };
    let events: Vec<&str> = [
        (0b100, "INSERT"),
        (0b1000, "DELETE"),
        (0b1_0000, "UPDATE"),
        (0b10_0000, "TRUNCATE"),
    ]
    .into_iter()
    .filter(|(bit, _)| bits & bit != 0)
    .map(|(_, name)| name)
    .collect();
    Trigger {
        schema: row.text(0),
        table: row.text(1),
        name: row.text(2),
        timing: format!("{when} {}", events.join(" OR ")),
    }
}

pub(super) fn table_kind(relkind: &str) -> TableKind {
    match relkind {
        "v" => TableKind::View,
        "m" => TableKind::MaterializedView,
        "f" => TableKind::Foreign,
        _ => TableKind::Table,
    }
}

/// The table's number, which every other question is asked by, and its kind.
async fn find(
    conn: &mut dyn Connection,
    schema: &str,
    name: &str,
) -> Result<(String, String), DbError> {
    let rows = fetch(
        conn,
        "SELECT c.oid, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = $1 AND c.relname = $2",
        &[schema.into(), name.into()],
    )
    .await?;
    let row = rows.first().ok_or_else(|| missing("such table"))?;
    Ok((row.text(0), row.text(1)))
}

pub(super) async fn table(
    conn: &mut dyn Connection,
    schema: &str,
    name: &str,
) -> Result<Table, DbError> {
    let (oid, relkind) = find(conn, schema, name).await?;
    let kind = table_kind(&relkind);
    let columns = columns(conn, &oid).await?;
    let indexes = indexes(conn, &oid).await?;
    let triggers = fetch(
        conn,
        &format!("{TRIGGERS} AND c.oid = {oid} ORDER BY 3"),
        &[],
    )
    .await?;
    let checks = format!(
        "SELECT pg_get_constraintdef(oid, true) FROM pg_constraint \
         WHERE conrelid = {oid} AND contype = 'c' ORDER BY conname"
    );
    let checks = fetch(conn, &checks, &[]).await?;
    let mut key = if kind.holds_rows() {
        key(&indexes, &columns)
    } else {
        super::Key::None
    };
    // The parts of a partitioned table number their rows each on its own.
    if key == super::Key::None && relkind == "r" {
        key = super::Key::Place(vec!["ctid".to_owned(), "xmin".to_owned()]);
    }
    Ok(Table {
        schema: schema.to_owned(),
        name: name.to_owned(),
        kind,
        key,
        columns,
        indexes,
        foreign_keys: foreign_keys(conn, &format!("c.conrelid = {oid}")).await?,
        referenced_by: foreign_keys(conn, &format!("c.confrelid = {oid}")).await?,
        triggers: triggers.iter().map(trigger).collect(),
        checks: checks
            .iter()
            .map(|row| {
                let sql = row.text(0);
                sql.strip_prefix("CHECK ").unwrap_or(&sql).to_owned()
            })
            .collect(),
    })
}

async fn columns(conn: &mut dyn Connection, oid: &str) -> Result<Vec<TableColumn>, DbError> {
    // Identity and generated columns came with versions 10 and 12.
    let sql = format!(
        "SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, \
         pg_get_expr(d.adbin, d.adrelid), to_jsonb(a) ->> 'attidentity', \
         to_jsonb(a) ->> 'attgenerated', col_description(a.attrelid, a.attnum), \
         (SELECT json_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e \
          WHERE e.enumtypid = COALESCE(NULLIF(t.typbasetype, 0), t.oid)), \
         CASE WHEN a.attcollation <> t.typcollation THEN \
          (SELECT quote_ident(n.nspname) || '.' || quote_ident(o.collname) FROM pg_collation o \
           JOIN pg_namespace n ON n.oid = o.collnamespace WHERE o.oid = a.attcollation) END, \
         a.attlen, format_type(COALESCE(NULLIF(t.typbasetype, 0), t.oid), NULL) \
         FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid \
         LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum \
         WHERE a.attrelid = {oid} AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum"
    );
    let rows = fetch(conn, &sql, &[]).await?;
    Ok(rows
        .iter()
        .map(|row| {
            let type_name = row.text(1);
            let default = row.opt(3);
            let generated = !row.text(5).is_empty();
            let identity = !row.text(4).is_empty();
            let serial = default
                .as_deref()
                .is_some_and(|d| d.starts_with("nextval("));
            let options = list(row.opt(7));
            let mut kind = Kind::of_type(&row.text(10));
            if !options.is_empty() {
                kind = Kind::Text;
            }
            TableColumn {
                name: row.text(0),
                kind,
                nullable: row.flag(2),
                auto: identity || serial,
                generated: if generated { default.clone() } else { None },
                default: default.filter(|_| !generated),
                options,
                collation: row.text(8),
                comment: row.text(6),
                long: row.text(9) == "-1" && !kind.is_numeric(),
                type_name,
            }
        })
        .collect())
}

async fn indexes(conn: &mut dyn Connection, oid: &str) -> Result<Vec<Index>, DbError> {
    let sql = format!(
        "SELECT c.relname, i.indisunique, i.indisprimary, m.amname, \
         pg_get_expr(i.indpred, i.indrelid, true), \
         (SELECT json_agg(COALESCE(a.attname, pg_get_indexdef(i.indexrelid, k.n::int, true)) ORDER BY k.n) \
          FROM unnest(i.indkey) WITH ORDINALITY k(attnum, n) \
          LEFT JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum AND k.attnum > 0) \
         FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am m ON m.oid = c.relam \
         WHERE i.indrelid = {oid} ORDER BY i.indisprimary DESC, c.relname"
    );
    let rows = fetch(conn, &sql, &[]).await?;
    Ok(rows
        .iter()
        .map(|row| Index {
            name: row.text(0),
            unique: row.flag(1),
            primary: row.flag(2),
            method: row.text(3),
            condition: row.opt(4),
            columns: list(row.opt(5)),
        })
        .collect())
}

pub(super) async fn foreign_keys(
    conn: &mut dyn Connection,
    whose: &str,
) -> Result<Vec<ForeignKey>, DbError> {
    let names = |numbers: &str, table: &str| {
        format!(
            "(SELECT json_agg(a.attname ORDER BY k.n) \
             FROM unnest(c.{numbers}) WITH ORDINALITY k(attnum, n) \
             JOIN pg_attribute a ON a.attrelid = c.{table} AND a.attnum = k.attnum)"
        )
    };
    let sql = format!(
        "SELECT c.conname, f.nspname, t.relname, {}, g.nspname, u.relname, {}, \
         c.confupdtype, c.confdeltype FROM pg_constraint c \
         JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace f ON f.oid = t.relnamespace \
         JOIN pg_class u ON u.oid = c.confrelid JOIN pg_namespace g ON g.oid = u.relnamespace \
         WHERE c.contype = 'f' AND {whose} ORDER BY t.relname, c.conname",
        names("conkey", "conrelid"),
        names("confkey", "confrelid"),
    );
    let action = |code: &str| {
        match code {
            "c" => "CASCADE",
            "n" => "SET NULL",
            "d" => "SET DEFAULT",
            "r" => "RESTRICT",
            _ => "NO ACTION",
        }
        .to_owned()
    };
    let rows = fetch(conn, &sql, &[]).await?;
    Ok(rows
        .iter()
        .map(|row| ForeignKey {
            name: row.text(0),
            schema: row.text(1),
            table: row.text(2),
            columns: list(row.opt(3)),
            to_schema: row.text(4),
            to_table: row.text(5),
            to_columns: list(row.opt(6)),
            on_update: action(&row.text(7)),
            on_delete: action(&row.text(8)),
        })
        .collect())
}

/// The statements that make a table, in the order a dump needs them: the rows
/// go in between, so they are not checked one by one.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Created {
    /// The table or view, and the sequences its columns count with.
    pub(crate) table: Vec<String>,
    /// Indexes, unique constraints' own aside.
    pub(crate) indexes: Vec<String>,
    /// Foreign keys and triggers, once every table is there.
    pub(crate) after: Vec<String>,
    /// The sequences of its columns.
    pub(crate) sequences: Vec<String>,
}

/// The tables that hold rows of another one, as partitions or by inheritance:
/// the schema and the name of the other one, then their own.
pub(crate) async fn parts(conn: &mut dyn Connection) -> Result<Vec<[String; 4]>, DbError> {
    let sql = format!(
        "SELECT n.nspname, p.relname, m.nspname, c.relname FROM pg_inherits i \
         JOIN pg_class p ON p.oid = i.inhparent JOIN pg_namespace n ON n.oid = p.relnamespace \
         JOIN pg_class c ON c.oid = i.inhrelid JOIN pg_namespace m ON m.oid = c.relnamespace \
         WHERE c.relkind IN ('r', 'p') AND {OWN}"
    );
    let rows = fetch(conn, &sql, &[]).await?;
    Ok(rows
        .iter()
        .map(|row| [row.text(0), row.text(1), row.text(2), row.text(3)])
        .collect())
}

/// Writes the statements for a table or a view: `PostgreSQL` has no
/// `SHOW CREATE TABLE`.
pub(crate) async fn create(
    conn: &mut dyn Connection,
    schema: &str,
    name: &str,
) -> Result<Created, DbError> {
    let quote = |name: &str| Dialect::Postgres.name(name);
    let full = Dialect::Postgres.table(schema, name);
    let (oid, relkind) = find(conn, schema, name).await?;
    let mut created = Created::default();
    let about = format!(
        "SELECT pg_get_viewdef(c.oid, true), obj_description(c.oid, 'pg_class'), \
         c.relpersistence, CASE WHEN c.relkind = 'p' THEN pg_get_partkeydef(c.oid) END, \
         pg_get_expr(c.relpartbound, c.oid), \
         (SELECT i.inhparent::regclass::text FROM pg_inherits i WHERE i.inhrelid = c.oid LIMIT 1) \
         FROM pg_class c WHERE c.oid = {oid}"
    );
    let about = fetch(conn, &about, &[]).await?;
    let about = about.first().ok_or_else(|| missing("such table"))?;
    let columns = columns(conn, &oid).await?;
    match relkind.as_str() {
        "v" | "m" => {
            let word = if relkind == "m" {
                "MATERIALIZED VIEW"
            } else {
                "VIEW"
            };
            let query = about.text(0);
            created.table.push(format!(
                "CREATE {word} {full} AS\n{}",
                query.trim_end_matches(';')
            ));
        }
        _ => table_statements(conn, &oid, &full, about, &columns, &mut created).await?,
    }
    if let Some(comment) = about.opt(1) {
        let word = match relkind.as_str() {
            "v" => "VIEW",
            "m" => "MATERIALIZED VIEW",
            _ => "TABLE",
        };
        created
            .table
            .push(format!("COMMENT ON {word} {full} IS {}", said(comment)));
    }
    for column in columns.iter().filter(|c| !c.comment.is_empty()) {
        created.table.push(format!(
            "COMMENT ON COLUMN {full}.{} IS {}",
            quote(&column.name),
            said(column.comment.clone())
        ));
    }
    let indexes = format!(
        "SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = {oid} \
         AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid \
         AND c.contype IN ('p', 'u', 'x')) ORDER BY 1"
    );
    for row in fetch(conn, &indexes, &[]).await? {
        created.indexes.push(row.text(0));
    }
    let triggers = format!("{TRIGGERS} AND c.oid = {oid} ORDER BY 3");
    for row in fetch(conn, &triggers, &[]).await? {
        created.after.push(row.text(4));
    }
    Ok(created)
}

/// The statements for a table itself: its sequences, columns and constraints.
async fn table_statements(
    conn: &mut dyn Connection,
    oid: &str,
    full: &str,
    about: &Row,
    columns: &[TableColumn],
    created: &mut Created,
) -> Result<(), DbError> {
    let quote = |name: &str| Dialect::Postgres.name(name);
    for row in sequences(conn, oid).await? {
        let sequence = row.text(0);
        created
            .table
            .push(format!("CREATE SEQUENCE {sequence} AS {}", row.text(2)));
        created.after.push(format!(
            "ALTER SEQUENCE {sequence} OWNED BY {full}.{}",
            quote(&row.text(1))
        ));
    }
    let numbered = format!(
        "SELECT pg_get_serial_sequence({}, attname) FROM pg_attribute \
         WHERE attrelid = {oid} AND attnum > 0 AND NOT attisdropped \
         AND pg_get_serial_sequence({0}, attname) IS NOT NULL",
        Dialect::Postgres.literal(&Value::from(full), Kind::Text)
    );
    created.sequences = fetch(conn, &numbered, &[])
        .await?
        .iter()
        .map(|row| row.text(0))
        .collect();
    let constraints = format!(
        "SELECT conname, contype, pg_get_constraintdef(oid, true) FROM pg_constraint \
         WHERE conrelid = {oid} AND contype IN ('p', 'u', 'c', 'x', 'f') \
         ORDER BY contype = 'p' DESC, contype, conname"
    );
    let constraints = fetch(conn, &constraints, &[]).await?;
    let identity = identities(conn, oid).await?;
    let mut lines: Vec<String> = columns
        .iter()
        .map(|column| {
            let identity = identity.iter().find(|(name, _)| *name == column.name);
            column_sql(column, identity.map(|(_, always)| *always))
        })
        .collect();
    for row in &constraints {
        let line = format!("CONSTRAINT {} {}", quote(&row.text(0)), row.text(2));
        if row.text(1) == "f" {
            created.after.push(format!("ALTER TABLE {full} ADD {line}"));
        } else {
            lines.push(line);
        }
    }
    let unlogged = if row_is(about, 2, "u") {
        "UNLOGGED "
    } else {
        ""
    };
    let mut sql = format!(
        "CREATE {unlogged}TABLE {full} (\n    {}\n)",
        lines.join(",\n    ")
    );
    if let Some(by) = about.opt(3) {
        let _ = write!(sql, "\nPARTITION BY {by}");
    }
    created.table.push(sql);
    if let (Some(bound), Some(parent)) = (about.opt(4), about.opt(5)) {
        created.after.insert(
            0,
            format!("ALTER TABLE {parent} ATTACH PARTITION {full} {bound}"),
        );
    }
    Ok(())
}

fn row_is(row: &Row, i: usize, value: &str) -> bool {
    row.text(i) == value
}

fn said(text: String) -> String {
    Dialect::Postgres.literal(&Value::Text(text), Kind::Text)
}

/// The identity columns, and whether the server insists on numbering them.
async fn identities(conn: &mut dyn Connection, oid: &str) -> Result<Vec<(String, bool)>, DbError> {
    let sql = format!(
        "SELECT attname, to_jsonb(a) ->> 'attidentity' FROM pg_attribute a \
         WHERE attrelid = {oid} AND COALESCE(to_jsonb(a) ->> 'attidentity', '') <> ''"
    );
    let rows = fetch(conn, &sql, &[]).await?;
    Ok(rows
        .iter()
        .map(|row| (row.text(0), row.text(1) == "a"))
        .collect())
}

/// The sequences behind serial columns, which are made on their own.
async fn sequences(conn: &mut dyn Connection, oid: &str) -> Result<Vec<Row>, DbError> {
    let sql = format!(
        "SELECT d.objid::regclass::text, a.attname, format_type(a.atttypid, NULL) \
         FROM pg_depend d JOIN pg_class s ON s.oid = d.objid AND s.relkind = 'S' \
         JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid \
         WHERE d.refobjid = {oid} AND d.classid = 'pg_class'::regclass AND d.deptype = 'a' \
         ORDER BY a.attnum"
    );
    fetch(conn, &sql, &[]).await
}

fn column_sql(column: &TableColumn, identity: Option<bool>) -> String {
    let mut sql = format!(
        "{} {}",
        Dialect::Postgres.name(&column.name),
        column.type_name
    );
    if !column.collation.is_empty() {
        let _ = write!(sql, " COLLATE {}", column.collation);
    }
    if let Some(always) = identity {
        let how = if always { "ALWAYS" } else { "BY DEFAULT" };
        let _ = write!(sql, " GENERATED {how} AS IDENTITY");
    } else if let Some(expression) = &column.generated {
        let _ = write!(sql, " GENERATED ALWAYS AS ({expression}) STORED");
    } else if let Some(default) = &column.default {
        let _ = write!(sql, " DEFAULT {default}");
    }
    if !column.nullable {
        sql.push_str(" NOT NULL");
    }
    sql
}

pub(super) async fn definition(
    conn: &mut dyn Connection,
    object: &Object,
) -> Result<String, DbError> {
    let (sql, params) = match object {
        Object::Table { schema, name } => {
            let created = create(conn, schema, name).await?;
            return Ok([created.table, created.indexes, created.after]
                .concat()
                .join(";\n\n"));
        }
        Object::Routine {
            schema,
            name,
            arguments,
            ..
        } => (
            "SELECT pg_get_functiondef(p.oid) FROM pg_proc p \
             JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = $1 \
             AND p.proname = $2 AND pg_get_function_identity_arguments(p.oid) = $3",
            vec![schema, name, arguments],
        ),
        Object::Trigger {
            schema,
            table,
            name,
        } => (
            "SELECT pg_get_triggerdef(t.oid, true) FROM pg_trigger t \
             JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace \
             WHERE n.nspname = $1 AND c.relname = $2 AND t.tgname = $3",
            vec![schema, table, name],
        ),
    };
    let params: Vec<Value> = params.into_iter().map(|p| p.as_str().into()).collect();
    let rows = fetch(conn, sql, &params).await?;
    rows.first()
        .and_then(|row| row.opt(0))
        .ok_or_else(|| missing("such object"))
}

pub(super) async fn users(conn: &mut dyn Connection) -> Result<Vec<User>, DbError> {
    let rows = fetch(
        conn,
        "SELECT rolname, rolsuper, rolcanlogin, rolcreatedb, rolcreaterole, rolreplication, \
         rolvaliduntil FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY rolname",
        &[],
    )
    .await?;
    Ok(rows
        .iter()
        .map(|row| {
            let mut notes: Vec<String> = [
                (3, "can create databases"),
                (4, "can create roles"),
                (5, "can replicate"),
            ]
            .into_iter()
            .filter(|(i, _)| row.flag(*i))
            .map(|(_, note)| note.to_owned())
            .collect();
            notes.extend(row.opt(6).map(|until| format!("until {until}")));
            User {
                name: row.text(0),
                host: String::new(),
                superuser: row.flag(1),
                login: row.flag(2),
                notes,
            }
        })
        .collect())
}
