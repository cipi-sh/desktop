//! Looking into an SQL database and changing it.

use std::sync::Arc;

use cipi_dbclient::browse::{self, Count, Page, Query};
use cipi_dbclient::ddl::{self, Action};
use cipi_dbclient::edit::{self, Change};
use cipi_dbclient::schema::{self, Database, Diagram, Names, Object, Objects, Table, User};
use cipi_dbclient::script::{self, Found, Ran};
use cipi_dbclient::transfer::{self, Suggested};
use cipi_dbclient::{Cell, Engine, Input, Lane};
use serde::Serialize;
use tauri::AppHandle;

use super::{databases, held, session, Connection, Session};
use crate::error::GuiError;

/// The lane for looking around. Whatever may take long has its own, so that it
/// does not hold up the rest and can be stopped alone.
pub(super) const BROWSE: &str = "browse";
const COUNT: &str = "count";
const PEOPLE: &str = "people";

/// How many rows of one result go to the UI.
const MOST_ROWS: usize = 50_000;

impl Session {
    async fn lane(&self, name: &str, database: &str) -> Result<Lane, GuiError> {
        self.sql()?.lane(name, database).await.map_err(self.told())
    }

    /// A table as it was last seen, or as it is now with `fresh`.
    pub(super) async fn table(
        &self,
        lane: &mut Lane,
        place: [String; 3],
        fresh: bool,
    ) -> Result<Arc<Table>, GuiError> {
        if !fresh {
            if let Some(table) = held(&self.tables).get(&place) {
                return Ok(Arc::clone(table));
            }
        }
        let dialect = lane.dialect();
        let [_, schema, name] = &place;
        let table = schema::table(lane, dialect, schema, name).await;
        let table = Arc::new(table.map_err(self.told())?);
        held(&self.tables).insert(place, Arc::clone(&table));
        Ok(table)
    }
}

/// The databases of a server.
#[tauri::command]
pub async fn db_databases(
    app: AppHandle,
    connection: Connection,
    sizes: bool,
) -> Result<Vec<Database>, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, "").await?;
    let dialect = lane.dialect();
    let found = schema::databases(&mut lane, dialect, sizes).await;
    found.map_err(session.told())
}

/// What a database holds.
#[tauri::command]
pub async fn db_objects(
    app: AppHandle,
    connection: Connection,
    database: String,
) -> Result<Objects, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let dialect = lane.dialect();
    schema::objects(&mut lane, dialect)
        .await
        .map_err(session.told())
}

/// Every table with its columns, for completion.
#[tauri::command]
pub async fn db_names(
    app: AppHandle,
    connection: Connection,
    database: String,
) -> Result<Vec<Names>, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let dialect = lane.dialect();
    schema::names(&mut lane, dialect)
        .await
        .map_err(session.told())
}

/// Every table with its columns and what ties them, to draw the database.
#[tauri::command]
pub async fn db_diagram(
    app: AppHandle,
    connection: Connection,
    database: String,
) -> Result<Diagram, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let dialect = lane.dialect();
    schema::diagram(&mut lane, dialect)
        .await
        .map_err(session.told())
}

/// What would be made anonymous in a copy of a database, and which tables are
/// best left without their rows.
#[tauri::command]
pub async fn db_suggest_masks(
    app: AppHandle,
    connection: Connection,
    database: String,
) -> Result<Suggested, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(PEOPLE, &database).await?;
    let dialect = lane.dialect();
    transfer::suggest(&mut lane, dialect)
        .await
        .map_err(session.told())
}

/// Who can sign in to the server.
#[tauri::command]
pub async fn db_users(app: AppHandle, connection: Connection) -> Result<Vec<User>, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, "").await?;
    let dialect = lane.dialect();
    schema::users(&mut lane, dialect)
        .await
        .map_err(session.told())
}

/// Everything about a table, as it is now.
#[tauri::command]
pub async fn db_table(
    app: AppHandle,
    connection: Connection,
    database: String,
    schema: String,
    table: String,
) -> Result<Arc<Table>, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    session
        .table(&mut lane, [database, schema, table], true)
        .await
}

/// The SQL that creates something.
#[tauri::command]
pub async fn db_definition(
    app: AppHandle,
    connection: Connection,
    database: String,
    object: Object,
) -> Result<String, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let dialect = lane.dialect();
    schema::definition(&mut lane, dialect, &object)
        .await
        .map_err(session.told())
}

/// A page of a table, with the table its rows were read by.
#[derive(Debug, Serialize)]
pub struct TablePage {
    table: Arc<Table>,
    page: Page,
}

/// Some rows of a table. With `fresh` the table is described again first.
#[tauri::command]
pub async fn db_page(
    app: AppHandle,
    connection: Connection,
    database: String,
    schema: String,
    table: String,
    query: Query,
    fresh: bool,
) -> Result<TablePage, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let place = [database, schema, table];
    let table = session.table(&mut lane, place, fresh).await?;
    let dialect = lane.dialect();
    let page = browse::page(&mut lane, dialect, &table, &query).await;
    Ok(TablePage {
        page: page.map_err(session.told())?,
        table,
    })
}

/// How many rows match, counting up to `limit`.
#[tauri::command]
pub async fn db_count(
    app: AppHandle,
    connection: Connection,
    database: String,
    schema: String,
    table: String,
    query: Query,
    limit: Option<u64>,
) -> Result<Count, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(COUNT, &database).await?;
    let place = [database, schema, table];
    let table = session.table(&mut lane, place, false).await?;
    let dialect = lane.dialect();
    browse::count(&mut lane, dialect, &table, &query, limit)
        .await
        .map_err(session.told())
}

/// The whole value of a cell that a page cut short.
#[tauri::command]
pub async fn db_cell(
    app: AppHandle,
    connection: Connection,
    database: String,
    schema: String,
    table: String,
    key: Vec<Input>,
    column: String,
) -> Result<Cell, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let place = [database, schema, table];
    let table = session.table(&mut lane, place, false).await?;
    let dialect = lane.dialect();
    let value = browse::cell(&mut lane, dialect, &table, &key, &column).await;
    Ok(Cell::whole(value.map_err(session.told())?))
}

/// Changes to rows as the SQL that makes them, to be read before they are made.
#[tauri::command]
pub async fn db_review(
    app: AppHandle,
    connection: Connection,
    database: String,
    schema: String,
    table: String,
    changes: Vec<Change>,
) -> Result<Vec<String>, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let place = [database, schema, table];
    let table = session.table(&mut lane, place, false).await?;
    let dialect = lane.dialect();
    let sql = changes
        .iter()
        .map(|change| Ok(edit::statement(dialect, &table, change)?.preview(dialect)));
    sql.collect()
}

/// Why changes were refused. None of them was made.
#[derive(Debug, Serialize)]
pub struct Refused {
    /// The change it is about, by its place; `None` for all of them.
    change: Option<usize>,
    message: String,
}

/// Makes changes to rows: all of them, or none.
#[tauri::command]
pub async fn db_change(
    app: AppHandle,
    connection: Connection,
    database: String,
    schema: String,
    table: String,
    changes: Vec<Change>,
) -> Result<Option<Refused>, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(BROWSE, &database).await?;
    let place = [database, schema, table];
    let table = session.table(&mut lane, place, false).await?;
    let dialect = lane.dialect();
    let done = edit::apply(&mut lane, dialect, &table, &changes).await;
    Ok(done.err().map(|refused| Refused {
        change: refused.change,
        message: refused.error.to_string(),
    }))
}

/// A change to the structure as the SQL that makes it. Run it with [`db_run`].
#[tauri::command]
pub fn db_plan(engine: Engine, action: Action) -> Result<Vec<String>, GuiError> {
    let dialect = engine
        .dialect()
        .ok_or_else(|| GuiError::daemon("invalid", "Redis has no tables."))?;
    Ok(ddl::plan(dialect, &action)?)
}

/// The statements of a script: where they are, and what each would do.
#[tauri::command]
pub fn db_read_script(engine: Engine, text: &str) -> Vec<Found> {
    engine
        .dialect()
        .map(|dialect| script::read(dialect, text))
        .unwrap_or_default()
}

/// The statement that shows how the server would run another.
#[tauri::command]
pub fn db_explain(engine: Engine, sql: &str, measure: bool) -> Result<String, GuiError> {
    Ok(script::explain(engine, sql, measure)?)
}

/// Runs statements in `lane`, one after the other, up to the first that fails.
/// A lane keeps its transaction and its variables until it is closed.
#[tauri::command]
pub async fn db_run(
    app: AppHandle,
    connection: Connection,
    database: String,
    lane: String,
    statements: Vec<String>,
    limit: usize,
) -> Result<Ran, GuiError> {
    let session = session(&app, &connection).await?;
    let mut lane = session.lane(&lane, &database).await?;
    let dialect = lane.dialect();
    let ran = script::run(&mut lane, dialect, &statements, limit.min(MOST_ROWS)).await;
    held(&session.tables).clear();
    Ok(ran)
}

/// Stops what a lane is doing, on the server.
#[tauri::command]
pub async fn db_cancel(
    app: AppHandle,
    connection: Connection,
    lane: String,
) -> Result<(), GuiError> {
    let session = held(&databases(&app).sessions).get(&connection).cloned();
    match session {
        Some(session) => session.sql()?.cancel(&lane).await.map_err(session.told()),
        None => Ok(()),
    }
}

/// Closes a lane: a transaction left open there is rolled back.
#[tauri::command]
pub async fn db_close_lane(
    app: AppHandle,
    connection: Connection,
    lane: String,
) -> Result<(), GuiError> {
    let session = held(&databases(&app).sessions).get(&connection).cloned();
    if let Some(session) = session {
        session.sql()?.close(&lane).await;
    }
    Ok(())
}
