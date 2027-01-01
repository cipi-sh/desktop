use std::path::Path;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use super::files::Output;
use super::format::Inserts;
use super::mask::{is_schema, MaskRule, Masking, Masks};
use super::Reporter;
use crate::conn::{execute, fetch, Connection, Flow, RowExt, Sink};
use crate::error::DbError;
use crate::schema::{self, definition, postgres, Object, TableEntry, TableKind};
use crate::sql::dialect::Dialect;
use crate::value::{Column, Kind, Row, Value};

/// What goes into a dump. A word it does not know is an error: a misspelt
/// `masks` must not let everything through.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DumpOptions {
    /// The tables and views; empty for the whole database, with its routines.
    #[serde(default)]
    pub tables: Vec<TableName>,
    /// How to make them.
    pub structure: bool,
    /// Their rows.
    pub data: bool,
    /// Whether to drop what is there under the same name first.
    pub drop: bool,
    /// The columns to make anonymous on the way.
    #[serde(default)]
    pub masks: Vec<MaskRule>,
    /// Tables to make without their rows. Without a schema, those of that name
    /// in every schema.
    #[serde(default)]
    pub skip_data: Vec<TableName>,
}

/// What a dump or a copy wrote.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Written {
    /// The rows.
    pub rows: u64,
    /// The values in them that were made anonymous.
    pub masked: u64,
    /// What came out otherwise than the rules asked, e.g. NULL in a column of
    /// numbers.
    pub notes: Vec<String>,
}

/// A table by name.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct TableName {
    /// Its schema (`PostgreSQL`), else empty.
    #[serde(default)]
    pub schema: String,
    /// Its name.
    pub name: String,
}

impl DumpOptions {
    fn wants(&self, schema: &str, name: &str) -> bool {
        self.tables.is_empty()
            || self
                .tables
                .iter()
                .any(|t| t.schema == schema && t.name == name)
    }

    fn is_whole(&self) -> bool {
        self.tables.is_empty()
    }
}

/// Where the statements of a dump go.
#[async_trait]
trait Target: Send {
    /// A line for whoever reads it.
    async fn note(&mut self, text: &str) -> Result<(), DbError>;
    /// A statement.
    async fn sql(&mut self, sql: &str) -> Result<(), DbError>;
    /// A statement with others inside, which `MySQL`'s tool has to be told.
    async fn body(&mut self, sql: &str) -> Result<(), DbError>;
}

struct ToFile {
    out: Output,
    dialect: Dialect,
}

#[async_trait]
impl Target for ToFile {
    async fn note(&mut self, text: &str) -> Result<(), DbError> {
        self.out.write(format!("\n-- {text}\n").as_bytes()).await
    }

    async fn sql(&mut self, sql: &str) -> Result<(), DbError> {
        self.out.write(sql.as_bytes()).await?;
        self.out.write(b";\n").await
    }

    async fn body(&mut self, sql: &str) -> Result<(), DbError> {
        if self.dialect != Dialect::Mysql {
            return self.sql(sql).await;
        }
        let text = format!("DELIMITER ;;\n{sql};;\nDELIMITER ;\n");
        self.out.write(text.as_bytes()).await
    }
}

struct ToServer<'a> {
    conn: &'a mut dyn Connection,
}

#[async_trait]
impl Target for ToServer<'_> {
    async fn note(&mut self, _: &str) -> Result<(), DbError> {
        Ok(())
    }

    async fn sql(&mut self, sql: &str) -> Result<(), DbError> {
        let done = execute(self.conn, sql, &[]).await;
        done.map(|_| ()).map_err(|e| DbError::Import {
            line: 0,
            statement: sql.chars().take(200).collect(),
            cause: Box::new(e),
        })
    }

    async fn body(&mut self, sql: &str) -> Result<(), DbError> {
        self.sql(sql).await
    }
}

/// What is not to go out as it is, checked against the database.
struct Kept {
    masks: Masks,
    /// The tables whose rows stay where they are, with their schema.
    empty: Vec<(String, String)>,
    notes: Vec<String>,
}

impl Kept {
    /// Finds every table and column that the options name. One that is not
    /// there is an error, before anything is written: it may be misspelt, and
    /// then what it was for would go out.
    async fn new(
        conn: &mut dyn Connection,
        dialect: Dialect,
        options: &DumpOptions,
    ) -> Result<Self, DbError> {
        let mut kept = Self {
            masks: Masks::new(Vec::new()),
            empty: Vec::new(),
            notes: Vec::new(),
        };
        if options.masks.is_empty() && options.skip_data.is_empty() {
            return Ok(kept);
        }
        let found = schema::objects(conn, dialect).await?;
        let parts = if dialect == Dialect::Postgres {
            postgres::parts(conn).await?
        } else {
            Vec::new()
        };
        for table in &options.skip_data {
            for (schema, name) in named(&found.tables, Some(&table.schema), &table.name)? {
                kept.empty.extend(with_parts(&parts, schema, name));
            }
        }
        for rule in &options.masks {
            for (schema, name) in named(&found.tables, rule.schema.as_deref(), &rule.table)? {
                for (schema, table) in with_parts(&parts, schema, name) {
                    kept.masks.rules.push(MaskRule {
                        schema: Some(schema),
                        table,
                        ..rule.clone()
                    });
                }
            }
        }
        for entry in &found.tables {
            let (schema, name) = (&entry.schema, &entry.name);
            if kept.masks.rules.iter().any(|r| r.is_for(schema, name)) {
                let table = schema::table(conn, dialect, schema, name).await?;
                let notes = kept.masks.of(dialect, &table)?.notes;
                if options.data && options.wants(schema, name) && !kept.is_empty(schema, name) {
                    kept.notes.extend(notes);
                }
            }
        }
        Ok(kept)
    }

    fn is_empty(&self, schema: &str, name: &str) -> bool {
        self.empty.iter().any(|(s, n)| s == schema && n == name)
    }
}

/// The tables with a name, in one schema or in all.
fn named<'a>(
    tables: &'a [TableEntry],
    schema: Option<&str>,
    name: &str,
) -> Result<Vec<(&'a str, &'a str)>, DbError> {
    let found: Vec<_> = tables
        .iter()
        .filter(|t| t.kind == TableKind::Table && t.name == name && is_schema(schema, &t.schema))
        .map(|t| (t.schema.as_str(), t.name.as_str()))
        .collect();
    if found.is_empty() {
        return Err(DbError::Invalid(format!(
            "There is no table {name} here, so nothing was copied. Look at the tables again."
        )));
    }
    Ok(found)
}

/// A table and those that hold some of its rows: `PostgreSQL` keeps the rows
/// of a partitioned table in tables of their own.
fn with_parts(parts: &[[String; 4]], schema: &str, name: &str) -> Vec<(String, String)> {
    let mut all = vec![(schema.to_owned(), name.to_owned())];
    let mut next = 0;
    while let Some((schema, name)) = all.get(next).cloned() {
        for [to_schema, to, part_schema, part] in parts {
            let part = (part_schema.clone(), part.clone());
            if *to_schema == schema && *to == name && !all.contains(&part) {
                all.push(part);
            }
        }
        next += 1;
    }
    all
}

/// Writes a database, or some of its tables, to a file of SQL.
pub async fn dump(
    conn: &mut dyn Connection,
    dialect: Dialect,
    options: &DumpOptions,
    path: &Path,
    reporter: &mut Reporter,
) -> Result<Written, DbError> {
    let kept = Kept::new(conn, dialect, options).await?;
    let mut target = ToFile {
        out: Output::create(path).await?,
        dialect,
    };
    let server = conn.server().clone();
    let from = format!(
        "-- {} from {} {}\n",
        server.database,
        name_of(dialect),
        server.version
    );
    target.out.write(b"-- Exported by Cipi\n").await?;
    target.out.write(from.as_bytes()).await?;
    let written = write(conn, dialect, options, kept, &mut target, reporter).await?;
    target.out.finish().await?;
    Ok(written)
}

fn name_of(dialect: Dialect) -> &'static str {
    match dialect {
        Dialect::Mysql => "MySQL",
        Dialect::Postgres => "PostgreSQL",
        Dialect::Sqlite => "SQLite",
    }
}

/// Copies a database, or some of its tables, to another server of the same
/// family.
pub async fn copy(
    from: &mut dyn Connection,
    to: &mut dyn Connection,
    dialect: Dialect,
    options: &DumpOptions,
    reporter: &mut Reporter,
) -> Result<Written, DbError> {
    let kept = Kept::new(from, dialect, options).await?;
    let mut target = ToServer { conn: to };
    write(from, dialect, options, kept, &mut target, reporter).await
}

async fn write(
    conn: &mut dyn Connection,
    dialect: Dialect,
    options: &DumpOptions,
    kept: Kept,
    target: &mut dyn Target,
    reporter: &mut Reporter,
) -> Result<Written, DbError> {
    // One moment in time for everything, however long it takes.
    let (before, header): (&[&str], &[&str]) = match dialect {
        Dialect::Mysql => (
            &[
                "SET time_zone = '+00:00'",
                "SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ",
                "START TRANSACTION WITH CONSISTENT SNAPSHOT",
            ],
            &[
                "SET NAMES utf8mb4",
                "SET time_zone = '+00:00'",
                "SET foreign_key_checks = 0",
                "SET unique_checks = 0",
                "SET sql_mode = 'NO_AUTO_VALUE_ON_ZERO'",
            ],
        ),
        Dialect::Postgres => (
            &[
                "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
                "SET search_path TO ''",
            ],
            &[
                "SET client_encoding = 'UTF8'",
                "SET standard_conforming_strings = on",
                "SET check_function_bodies = false",
                "SET search_path TO ''",
            ],
        ),
        Dialect::Sqlite => (&["BEGIN"], &["PRAGMA foreign_keys = OFF", "BEGIN"]),
    };
    for sql in before {
        execute(conn, sql, &[]).await?;
    }
    for sql in header {
        target.sql(sql).await?;
    }
    let result = contents(conn, dialect, options, kept, target, reporter).await;
    let _ = execute(conn, "ROLLBACK", &[]).await;
    let written = result?;
    match dialect {
        Dialect::Mysql => {
            target.sql("SET foreign_key_checks = 1").await?;
            target.sql("SET unique_checks = 1").await?;
        }
        Dialect::Postgres => target.sql("SET search_path TO DEFAULT").await?,
        Dialect::Sqlite => {
            target.sql("COMMIT").await?;
            target.sql("PRAGMA foreign_keys = ON").await?;
        }
    }
    Ok(written)
}

async fn contents(
    conn: &mut dyn Connection,
    dialect: Dialect,
    options: &DumpOptions,
    kept: Kept,
    target: &mut dyn Target,
    reporter: &mut Reporter,
) -> Result<Written, DbError> {
    let found = schema::objects(conn, dialect).await?;
    let (tables, views): (Vec<_>, Vec<_>) = found
        .tables
        .iter()
        .filter(|t| options.wants(&t.schema, &t.name))
        .partition(|t| matches!(t.kind, TableKind::Table | TableKind::Foreign));
    if options.data {
        let known: Option<Vec<u64>> = tables
            .iter()
            .filter(|t| !kept.is_empty(&t.schema, &t.name))
            .map(|t| t.rows)
            .collect();
        reporter.total(known.map(|rows| rows.iter().sum()));
    }
    let mut writing = Writing {
        conn,
        dialect,
        options,
        target,
        reporter,
        written: Written {
            notes: kept.notes.clone(),
            ..Written::default()
        },
        kept,
    };
    match dialect {
        Dialect::Postgres => writing.postgres(&tables, &views).await?,
        _ => writing.others(&tables, &views, &found).await?,
    }
    Ok(writing.written)
}

struct Writing<'a> {
    conn: &'a mut dyn Connection,
    dialect: Dialect,
    options: &'a DumpOptions,
    target: &'a mut dyn Target,
    reporter: &'a mut Reporter,
    kept: Kept,
    written: Written,
}

impl Writing<'_> {
    async fn others(
        &mut self,
        tables: &[&TableEntry],
        views: &[&TableEntry],
        found: &schema::Objects,
    ) -> Result<(), DbError> {
        for table in tables {
            let name = self.dialect.name(&table.name);
            self.target.note(&table.name).await?;
            let mut after = Vec::new();
            if self.options.structure {
                if self.options.drop {
                    self.target
                        .sql(&format!("DROP TABLE IF EXISTS {name}"))
                        .await?;
                }
                let sql = self.definition_of(&table.name).await?;
                let mut statements = sql.split(";\n\n").map(str::to_owned);
                if let Some(create) = statements.next() {
                    self.target.sql(&create).await?;
                }
                after.extend(statements);
            }
            if self.options.data && table.kind == TableKind::Table {
                self.data("", &table.name, "").await?;
            }
            for sql in after {
                self.target.sql(&sql).await?;
            }
        }
        if !self.options.structure {
            return Ok(());
        }
        if self.options.is_whole() && self.dialect == Dialect::Mysql {
            self.routines(found).await?;
        }
        self.views(views).await?;
        // Triggers last, or the rows above would set them off.
        for trigger in &found.triggers {
            if tables.iter().any(|t| t.name == trigger.table) {
                let object = Object::Trigger {
                    schema: String::new(),
                    table: trigger.table.clone(),
                    name: trigger.name.clone(),
                };
                let sql = definition(self.conn, self.dialect, &object).await?;
                if self.options.drop && !tables.is_empty() {
                    let name = self.dialect.name(&trigger.name);
                    self.target
                        .sql(&format!("DROP TRIGGER IF EXISTS {name}"))
                        .await?;
                }
                self.target.body(&ownerless(self.dialect, &sql)).await?;
            }
        }
        Ok(())
    }

    async fn definition_of(&mut self, name: &str) -> Result<String, DbError> {
        let object = Object::Table {
            schema: String::new(),
            name: name.to_owned(),
        };
        definition(self.conn, self.dialect, &object).await
    }

    async fn routines(&mut self, found: &schema::Objects) -> Result<(), DbError> {
        for routine in &found.routines {
            let word = routine.kind.to_uppercase();
            let name = self.dialect.name(&routine.name);
            let object = Object::Routine {
                schema: String::new(),
                name: routine.name.clone(),
                kind: routine.kind.clone(),
                arguments: String::new(),
            };
            let sql = definition(self.conn, self.dialect, &object).await?;
            self.target.note(&routine.name).await?;
            if self.options.drop {
                self.target
                    .sql(&format!("DROP {word} IF EXISTS {name}"))
                    .await?;
            }
            self.target.body(&ownerless(self.dialect, &sql)).await?;
        }
        Ok(())
    }

    /// Views, those that others are built on first.
    async fn views(&mut self, views: &[&TableEntry]) -> Result<(), DbError> {
        let mut waiting = Vec::new();
        for view in views {
            waiting.push((view.name.clone(), self.definition_of(&view.name).await?));
        }
        if self.options.drop {
            for (name, _) in &waiting {
                let name = self.dialect.name(name);
                self.target
                    .sql(&format!("DROP VIEW IF EXISTS {name}"))
                    .await?;
            }
        }
        for (name, sql) in in_order(waiting) {
            self.target.note(&name).await?;
            self.target.sql(&ownerless(self.dialect, &sql)).await?;
        }
        Ok(())
    }

    async fn postgres(
        &mut self,
        tables: &[&TableEntry],
        views: &[&TableEntry],
    ) -> Result<(), DbError> {
        let d = self.dialect;
        if self.options.structure {
            if self.options.drop {
                for (word, list) in [("VIEW", views), ("TABLE", tables)] {
                    for entry in list {
                        let word = match entry.kind {
                            TableKind::MaterializedView => "MATERIALIZED VIEW",
                            _ => word,
                        };
                        let name = d.table(&entry.schema, &entry.name);
                        self.target
                            .sql(&format!("DROP {word} IF EXISTS {name} CASCADE"))
                            .await?;
                    }
                }
            }
            if self.options.is_whole() {
                self.types_and_functions(false).await?;
            }
        }
        let mut last = Vec::new();
        for table in tables {
            let created = postgres::create(self.conn, &table.schema, &table.name).await?;
            self.target
                .note(&format!("{}.{}", table.schema, table.name))
                .await?;
            if self.options.structure {
                for sql in &created.table {
                    self.target.sql(sql).await?;
                }
            }
            if self.options.data && table.kind == TableKind::Table {
                self.data(&table.schema, &table.name, "ONLY ").await?;
                for sequence in &created.sequences {
                    self.sequence(sequence).await?;
                }
            }
            if self.options.structure {
                for sql in &created.indexes {
                    self.target.sql(sql).await?;
                }
                last.extend(created.after);
            }
        }
        if !self.options.structure {
            return Ok(());
        }
        for sql in last {
            self.target.sql(&sql).await?;
        }
        if self.options.is_whole() {
            self.types_and_functions(true).await?;
        }
        let mut waiting = Vec::new();
        for view in views {
            let created = postgres::create(self.conn, &view.schema, &view.name).await?;
            waiting.push((view.name.clone(), created));
        }
        // They were made in an order that worked.
        let order = "SELECT c.relname FROM pg_catalog.pg_class c WHERE c.relkind IN ('v', 'm') ORDER BY c.oid";
        let order: Vec<String> = fetch(self.conn, order, &[])
            .await?
            .iter()
            .map(|row| row.text(0))
            .collect();
        waiting.sort_by_key(|(name, _)| order.iter().position(|o| o == name));
        for (name, created) in waiting {
            self.target.note(&name).await?;
            for sql in [created.table, created.indexes, created.after].concat() {
                self.target.sql(&sql).await?;
            }
        }
        Ok(())
    }

    /// Schemas, extensions, types, loose sequences and functions, before the
    /// tables that use them; functions that need the tables come `after`.
    async fn types_and_functions(&mut self, after: bool) -> Result<(), DbError> {
        const OWN: &str = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";
        const NOT_EXTENSION: &str =
            "NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.objid = o.oid AND x.deptype = 'e')";
        const ROW_TYPES: &str =
            "EXISTS (SELECT 1 FROM pg_type t LEFT JOIN pg_type e ON e.oid = t.typelem \
             WHERE t.oid = ANY (o.proargtypes::oid[] || o.prorettype) \
             AND COALESCE(NULLIF(t.typrelid, 0), e.typrelid, 0) <> 0)";
        let not = if after { "" } else { "NOT " };
        let drop = if self.options.drop {
            "DROP TYPE IF EXISTS %s CASCADE"
        } else {
            ""
        };
        let functions = format!(
            "SELECT pg_get_functiondef(o.oid) FROM pg_proc o \
             JOIN pg_namespace n ON n.oid = o.pronamespace WHERE {OWN} AND {NOT_EXTENSION} \
             AND COALESCE(to_jsonb(o) ->> 'prokind', 'f') IN ('f', 'p') AND {not}{ROW_TYPES} \
             ORDER BY o.oid"
        );
        let mut questions = Vec::new();
        if !after {
            questions.extend([
                format!("SELECT format('CREATE SCHEMA IF NOT EXISTS %I', nspname) FROM pg_namespace n WHERE {OWN} AND nspname <> 'public' ORDER BY 1"),
                "SELECT format('CREATE EXTENSION IF NOT EXISTS %I WITH SCHEMA %I', extname, nspname) \
                 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace \
                 WHERE extname <> 'plpgsql' ORDER BY e.oid".to_owned(),
                format!("SELECT format('{drop}', o.oid::regtype) FROM pg_type o JOIN pg_namespace n ON n.oid = o.typnamespace \
                 WHERE '{drop}' <> '' AND o.typtype IN ('e', 'd') AND {OWN} AND {NOT_EXTENSION} ORDER BY o.oid"),
                format!("SELECT format('CREATE TYPE %s AS ENUM (%s)', o.oid::regtype, \
                 (SELECT string_agg(quote_literal(enumlabel), ', ' ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = o.oid)) \
                 FROM pg_type o JOIN pg_namespace n ON n.oid = o.typnamespace \
                 WHERE o.typtype = 'e' AND {OWN} AND {NOT_EXTENSION} ORDER BY o.oid"),
                format!("SELECT format('CREATE TYPE %s AS (%s)', o.oid::regtype, \
                 (SELECT string_agg(format('%I %s', attname, format_type(atttypid, atttypmod)), ', ' ORDER BY attnum) \
                 FROM pg_attribute WHERE attrelid = o.typrelid AND attnum > 0 AND NOT attisdropped)) \
                 FROM pg_type o JOIN pg_namespace n ON n.oid = o.typnamespace \
                 JOIN pg_class c ON c.oid = o.typrelid AND c.relkind = 'c' \
                 WHERE {OWN} AND {NOT_EXTENSION} ORDER BY o.oid"),
                format!("SELECT format('CREATE DOMAIN %s AS %s%s%s %s', o.oid::regtype, format_type(o.typbasetype, o.typtypmod), \
                 ' DEFAULT ' || o.typdefault, CASE WHEN o.typnotnull THEN ' NOT NULL' END, \
                 (SELECT string_agg(format('CONSTRAINT %I %s', conname, pg_get_constraintdef(oid)), ' ') FROM pg_constraint WHERE contypid = o.oid AND contype = 'c')) \
                 FROM pg_type o JOIN pg_namespace n ON n.oid = o.typnamespace \
                 WHERE o.typtype = 'd' AND {OWN} AND {NOT_EXTENSION} ORDER BY o.oid"),
                format!("SELECT format('CREATE SEQUENCE IF NOT EXISTS %s', o.oid::regclass) FROM pg_class o \
                 JOIN pg_namespace n ON n.oid = o.relnamespace WHERE o.relkind = 'S' AND {OWN} \
                 AND NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.objid = o.oid AND x.deptype IN ('a', 'i', 'e')) ORDER BY o.oid"),
            ]);
        }
        questions.push(functions);
        for question in questions {
            for row in fetch(self.conn, &question, &[]).await? {
                self.target.body(row.text(0).trim_end()).await?;
            }
        }
        Ok(())
    }

    /// Where a sequence got to. One that was never used stays so.
    async fn sequence(&mut self, name: &str) -> Result<(), DbError> {
        let rows = fetch(
            self.conn,
            &format!("SELECT last_value, is_called FROM {name}"),
            &[],
        )
        .await?;
        if let Some(row) = rows.first() {
            let name = self.dialect.literal(&Value::from(name), Kind::Text);
            let sql = format!(
                "SELECT pg_catalog.setval({name}, {}, {})",
                row.text(0),
                row.flag(1)
            );
            self.target.sql(&sql).await?;
        }
        Ok(())
    }

    async fn data(&mut self, schema: &str, name: &str, only: &str) -> Result<(), DbError> {
        if self.kept.is_empty(schema, name) {
            return Ok(());
        }
        let table = schema::table(self.conn, self.dialect, schema, name).await?;
        let full = self.dialect.table(schema, name);
        let columns: Vec<String> = table
            .columns
            .iter()
            .filter(|c| c.generated.is_none())
            .map(|c| self.dialect.name(&c.name))
            .collect();
        if columns.is_empty() {
            return Ok(());
        }
        // Against the table as it is now, so the places are those of its rows.
        let masking = self.kept.masks.of(self.dialect, &table)?;
        self.reporter.item(name);
        let clause = if self.dialect == Dialect::Postgres && table.columns.iter().any(|c| c.auto) {
            " OVERRIDING SYSTEM VALUE"
        } else {
            ""
        };
        let kinds = table
            .columns
            .iter()
            .filter(|c| c.generated.is_none())
            .map(|c| c.kind);
        let mut sink = Rows {
            target: self.target,
            inserts: Inserts::new(self.dialect, &full).with_clause(clause),
            kinds: kinds.collect(),
            masking,
            reporter: self.reporter,
            count: 0,
            masked: 0,
        };
        let sql = format!("SELECT {} FROM {only}{full}", columns.join(", "));
        self.conn.run(sql.as_bytes(), &[], &mut sink).await?;
        self.written.rows += sink.count;
        self.written.masked += sink.masked;
        if let Some(sql) = sink.inserts.rest() {
            self.target.sql(&sql).await?;
        }
        Ok(())
    }
}

struct Rows<'a> {
    target: &'a mut dyn Target,
    inserts: Inserts,
    kinds: Vec<Kind>,
    masking: Masking,
    reporter: &'a mut Reporter,
    count: u64,
    masked: u64,
}

#[async_trait]
impl Sink for Rows<'_> {
    async fn columns(&mut self, columns: &[Column]) -> Result<(), DbError> {
        if !self.masking.is_empty() && columns.len() != self.kinds.len() {
            return Err(DbError::invalid(
                "The table changed while it was being read. Start again.",
            ));
        }
        // The table knows its columns better than the result does.
        let columns: Vec<Column> = columns
            .iter()
            .zip(&self.kinds)
            .map(|(c, kind)| Column::new(&c.name, &c.type_name, *kind))
            .collect();
        self.inserts.columns(&columns);
        Ok(())
    }

    async fn rows(&mut self, mut rows: Vec<Row>) -> Result<Flow, DbError> {
        for row in &mut rows {
            self.masked += self.masking.apply(row)?;
            if let Some(sql) = self.inserts.add(row) {
                self.target.sql(&sql).await?;
            }
        }
        self.count += rows.len() as u64;
        self.reporter.add(rows.len() as u64);
        Ok(Flow::More)
    }
}

/// Leaves out who made a view or a routine: another server does not know them,
/// and only an administrator may name someone else.
fn ownerless(dialect: Dialect, sql: &str) -> String {
    if dialect != Dialect::Mysql {
        return sql.to_owned();
    }
    let Some((before, rest)) = sql.split_once(" DEFINER=") else {
        return sql.to_owned();
    };
    // `user`@`host`, either of which can hold a space.
    let mut quoted = false;
    let end = rest.find(|c| {
        if c == '`' {
            quoted = !quoted;
        }
        c == ' ' && !quoted
    });
    match end.and_then(|end| rest.get(end..)) {
        // The word also turns up in a body or in SQL SECURITY DEFINER.
        Some(after) if before.starts_with("CREATE") && before.len() < 60 => {
            format!("{before}{after}")
        }
        _ => sql.to_owned(),
    }
}

/// Puts what others mention before them. What mentions each other stays as it is.
fn in_order(mut waiting: Vec<(String, String)>) -> Vec<(String, String)> {
    let mut out = Vec::new();
    while !waiting.is_empty() {
        let free = waiting.iter().position(|(name, sql)| {
            !waiting
                .iter()
                .any(|(other, _)| other != name && mentions(sql, other))
        });
        out.push(waiting.remove(free.unwrap_or_default()));
    }
    out
}

pub(super) fn mentions(sql: &str, name: &str) -> bool {
    let inside = |c: char| c.is_alphanumeric() || c == '_';
    sql.match_indices(name).any(|(at, _)| {
        let before = sql.get(..at).and_then(|s| s.chars().next_back());
        let after = sql.get(at + name.len()..).and_then(|s| s.chars().next());
        !before.is_some_and(inside) && !after.is_some_and(inside)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_owner_is_left_out() {
        for (sql, expected) in [
            (
                "CREATE ALGORITHM=UNDEFINED DEFINER=`ro ot`@`%` SQL SECURITY DEFINER VIEW `a` AS select 1",
                "CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `a` AS select 1",
            ),
            ("CREATE DEFINER=`a`@`b` PROCEDURE `p`() SELECT ' DEFINER='", "CREATE PROCEDURE `p`() SELECT ' DEFINER='"),
            ("CREATE PROCEDURE `p`() SELECT 1", "CREATE PROCEDURE `p`() SELECT 1"),
        ] {
            assert_eq!(ownerless(Dialect::Mysql, sql), expected);
        }
    }

    #[test]
    fn views_wait_for_those_they_use() {
        let view = |name: &str, sql: &str| (name.to_owned(), sql.to_owned());
        let order = in_order(vec![
            view("a", "select * from `b`"),
            view("b", "select * from `bb`, c"),
            view("bb", "select 1"),
            view("c", "select 1"),
        ]);
        let names: Vec<_> = order.iter().map(|(name, _)| name.as_str()).collect();
        assert_eq!(names, ["bb", "c", "b", "a"]);
    }
}
