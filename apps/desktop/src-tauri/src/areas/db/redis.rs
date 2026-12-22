//! Looking into a Redis server and changing its keys.

use cipi_dbclient::redis::{self, Edit, Entries, Found, Keyspace, Line, Page, Risk, Scan};
use cipi_dbclient::{Cell, Input};
use tauri::AppHandle;

use super::{session, Connection};
use crate::error::GuiError;

/// The databases of a server.
#[tauri::command]
pub async fn redis_databases(
    app: AppHandle,
    connection: Connection,
) -> Result<Vec<Keyspace>, GuiError> {
    let session = session(&app, &connection).await?;
    let found = session.redis()?.databases().await;
    found.map_err(session.told())
}

/// What the server says about itself.
#[tauri::command]
pub async fn redis_info(
    app: AppHandle,
    connection: Connection,
) -> Result<Vec<(String, Vec<(String, String)>)>, GuiError> {
    let session = session(&app, &connection).await?;
    let found = session.redis()?.info().await;
    found.map_err(session.told())
}

/// Finds some keys.
#[tauri::command]
pub async fn redis_scan(
    app: AppHandle,
    connection: Connection,
    database: u32,
    scan: Scan,
) -> Result<Found, GuiError> {
    let session = session(&app, &connection).await?;
    let found = session.redis()?.scan(database, &scan).await;
    found.map_err(session.told())
}

/// Reads a key: its value, or a page of its entries.
#[tauri::command]
pub async fn redis_entries(
    app: AppHandle,
    connection: Connection,
    database: u32,
    key: Input,
    page: Page,
) -> Result<Entries, GuiError> {
    let session = session(&app, &connection).await?;
    let found = session.redis()?.entries(database, &key, &page).await;
    found.map_err(session.told())
}

/// The whole value of an entry that a page cut short.
#[tauri::command]
pub async fn redis_entry(
    app: AppHandle,
    connection: Connection,
    database: u32,
    key: Input,
    kind: String,
    id: Input,
) -> Result<Cell, GuiError> {
    let session = session(&app, &connection).await?;
    let found = session.redis()?.entry(database, &key, &kind, &id).await;
    found.map_err(session.told())
}

/// Changes a key, or creates it.
#[tauri::command]
pub async fn redis_edit(
    app: AppHandle,
    connection: Connection,
    database: u32,
    key: Input,
    edit: Edit,
) -> Result<(), GuiError> {
    let session = session(&app, &connection).await?;
    let done = session.redis()?.edit(database, &key, &edit).await;
    done.map_err(session.told())
}

/// Deletes keys, and returns how many were there.
#[tauri::command]
pub async fn redis_delete(
    app: AppHandle,
    connection: Connection,
    database: u32,
    keys: Vec<Input>,
) -> Result<u64, GuiError> {
    let session = session(&app, &connection).await?;
    let done = session.redis()?.delete(database, &keys).await;
    done.map_err(session.told())
}

/// What a console line would do, to ask before it does it.
#[tauri::command]
pub fn redis_risk(line: &str) -> Result<Risk, GuiError> {
    Ok(redis::classify(&redis::split_words(line)?))
}

/// The commands that start with what was typed.
#[tauri::command]
pub fn redis_complete(start: &str) -> Vec<&'static str> {
    redis::complete(start)
}

/// Runs a console line.
#[tauri::command]
pub async fn redis_console(
    app: AppHandle,
    connection: Connection,
    database: u32,
    line: String,
) -> Result<Vec<Line>, GuiError> {
    let session = session(&app, &connection).await?;
    let words = redis::split_words(&line)?;
    let lines = session.redis()?.console(database, &words).await;
    lines.map_err(session.told())
}
