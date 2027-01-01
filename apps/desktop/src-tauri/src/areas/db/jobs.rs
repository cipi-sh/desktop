//! Exports, imports and copies. They go on while the user is elsewhere in the
//! app: every window hears how they are doing, and can ask at any time.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use cipi_dbclient::browse::{all_rows, Query};
use cipi_dbclient::redis;
use cipi_dbclient::transfer::{
    self, CsvOptions, CsvPreview, DumpOptions, Format, Inspected, LoadOptions, Problem, Progress,
    Reporter, Written,
};
use cipi_dbclient::{classify, expand_home, DbError};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::sync::watch;

use super::{databases, explained, held, session, Connection, Kind, Session};
use crate::areas::now;
use crate::error::GuiError;

/// Sent to every window with the [`View`] of a job that moved on.
const JOB: &str = "db-job";

/// How long a job that was stopped gets to end by itself.
const GRACE: Duration = Duration::from_secs(10);

/// What to do.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Task {
    /// The rows of a table that match a query, to a file.
    ExportTable {
        schema: String,
        table: String,
        query: Query,
        format: Format,
        path: String,
    },
    /// The rows of a statement, to a file.
    ExportResult {
        sql: String,
        format: Format,
        path: String,
    },
    /// A database, or some of its tables, to an SQL file.
    Dump { options: DumpOptions, path: String },
    /// A database, or some of its tables, to another connection.
    Copy {
        options: DumpOptions,
        to: Connection,
        to_database: String,
    },
    /// An SQL file.
    Load { path: String, options: LoadOptions },
    /// A CSV file into a table.
    LoadCsv {
        schema: String,
        table: String,
        path: String,
        options: CsvOptions,
    },
    /// Redis keys to a file.
    ExportKeys { pattern: String, path: String },
    /// Redis keys from a file.
    ImportKeys { path: String, replace: bool },
}

/// How a job is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Running,
    Done,
    Failed,
    Stopped,
}

/// Why a job failed, and where.
#[derive(Debug, Clone, Serialize)]
pub struct Failure {
    message: String,
    /// The line of the file, for an import.
    line: Option<u64>,
    /// The start of the statement or of the line it stopped at.
    statement: Option<String>,
}

/// What came of a job.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Outcome {
    count: u64,
    /// What was counted: `row`, `statement` or `key`.
    unit: &'static str,
    /// Statements that were not run on purpose, and why.
    skipped: Vec<String>,
    failed: u64,
    problems: Vec<Problem>,
    /// The values that were made anonymous on the way.
    masked: u64,
    /// What came out otherwise than asked, in sentences.
    notes: Vec<String>,
}

impl From<Written> for Outcome {
    fn from(written: Written) -> Self {
        Self {
            count: written.rows,
            unit: "row",
            masked: written.masked,
            notes: written.notes,
            ..Self::default()
        }
    }
}

/// A job as the UI shows it.
#[derive(Debug, Clone, Serialize)]
pub struct View {
    id: String,
    connection: Connection,
    connection_name: String,
    database: String,
    kind: &'static str,
    /// What it is about: a table, a file, a database.
    title: String,
    /// The file it writes.
    path: Option<String>,
    state: State,
    progress: Progress,
    outcome: Option<Outcome>,
    failure: Option<Failure>,
    started_at: u64,
    took_ms: u64,
}

/// A job and the way to stop it.
pub struct Job {
    view: View,
    stop: watch::Sender<bool>,
}

fn file_name(path: &str) -> String {
    let name = Path::new(path).file_name();
    name.map_or_else(|| path.to_owned(), |n| n.to_string_lossy().into_owned())
}

/// The kind of a task, what it is about, and the file it writes.
fn about(task: &Task, database: &str) -> (&'static str, String, Option<String>) {
    match task {
        Task::ExportTable { table, path, .. } => ("export", table.clone(), Some(path.clone())),
        Task::ExportResult { path, .. } => ("export", file_name(path), Some(path.clone())),
        Task::Dump { path, .. } => ("export", database.to_owned(), Some(path.clone())),
        Task::Copy { .. } => ("copy", database.to_owned(), None),
        Task::Load { path, .. } | Task::ImportKeys { path, .. } => {
            ("import", file_name(path), None)
        }
        Task::LoadCsv { path, .. } => ("import", file_name(path), None),
        Task::ExportKeys { path, .. } => ("export", "Keys".to_owned(), Some(path.clone())),
    }
}

/// Changes a job and tells every window.
fn update(app: &AppHandle, id: &str, change: impl FnOnce(&mut View)) {
    let state = databases(app);
    let mut jobs = held(&state.jobs);
    let Some(job) = jobs.iter_mut().find(|j| j.view.id == id) else {
        return;
    };
    change(&mut job.view);
    let view = job.view.clone();
    drop(jobs);
    let _ = app.emit(JOB, view);
}

/// Starts a job and returns its id at once.
#[tauri::command]
pub async fn db_start(
    app: AppHandle,
    connection: Connection,
    database: String,
    task: Task,
) -> Result<String, GuiError> {
    let from = session(&app, &connection).await?;
    let to = match &task {
        Task::Copy { to, .. } => Some(session(&app, to).await?),
        _ => None,
    };
    let id = cipi_vault::new_id();
    let (kind, title, path) = about(&task, &database);
    let (stop, stopped) = watch::channel(false);
    let view = View {
        id: id.clone(),
        connection,
        connection_name: from.name.clone(),
        database: database.clone(),
        kind,
        title,
        path,
        state: State::Running,
        progress: Progress::default(),
        outcome: None,
        failure: None,
        started_at: now(),
        took_ms: 0,
    };
    held(&databases(&app).jobs).push(Job { view, stop });
    let work = Work {
        lane: format!("job-{id}"),
        from,
        to,
        database,
        stopped,
    };
    tauri::async_runtime::spawn(work.run(app, id.clone(), task));
    Ok(id)
}

/// The jobs of this run of the app, newest last.
#[tauri::command]
pub fn db_jobs(app: AppHandle) -> Vec<View> {
    let state = databases(&app);
    let jobs = held(&state.jobs);
    jobs.iter().map(|j| j.view.clone()).collect()
}

/// Stops a job.
#[tauri::command]
pub fn db_stop_job(app: AppHandle, id: &str) {
    let state = databases(&app);
    let jobs = held(&state.jobs);
    if let Some(job) = jobs.iter().find(|j| j.view.id == id) {
        job.stop.send_replace(true);
    }
}

/// Forgets a job that ended.
#[tauri::command]
pub fn db_forget_job(app: AppHandle, id: &str) {
    held(&databases(&app).jobs).retain(|j| j.view.id != id || j.view.state == State::Running);
}

/// What an SQL file holds, from its start.
#[tauri::command]
pub async fn db_inspect(
    app: AppHandle,
    connection: Connection,
    path: String,
) -> Result<Inspected, GuiError> {
    let session = session(&app, &connection).await?;
    let dialect = session.sql()?.dialect();
    Ok(transfer::inspect(dialect, &expand_home(&path)).await?)
}

/// The first lines of a CSV file.
#[tauri::command]
pub async fn db_preview_csv(path: String, delimiter: Option<char>) -> Result<CsvPreview, GuiError> {
    Ok(transfer::preview_csv(&expand_home(&path), delimiter).await?)
}

struct Work {
    lane: String,
    from: Arc<Session>,
    to: Option<Arc<Session>>,
    database: String,
    stopped: watch::Receiver<bool>,
}

impl Work {
    async fn run(self, app: AppHandle, id: String, task: Task) {
        let started = Instant::now();
        let took = move || u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        let reporter = {
            let (app, id) = (app.clone(), id.clone());
            Reporter::new(move |progress| {
                update(&app, &id, |view| {
                    view.progress = progress;
                    view.took_ms = took();
                });
            })
        };
        let mut stopped = self.stopped.clone();
        let result = {
            let work = self.perform(task, reporter);
            tokio::pin!(work);
            tokio::select! {
                result = &mut work => result,
                () = asked(&mut stopped) => {
                    self.cancel().await;
                    tokio::time::timeout(GRACE, work)
                        .await
                        .unwrap_or(Err(DbError::Cancelled))
                }
            }
        };
        self.close().await;
        update(&app, &id, |view| {
            view.took_ms = took();
            match result {
                Ok(outcome) => {
                    view.state = State::Done;
                    view.outcome = Some(outcome);
                }
                Err(error) if is_stop(&error) => view.state = State::Stopped,
                Err(error) => {
                    view.state = State::Failed;
                    view.failure = Some(self.failure(&error));
                }
            }
        });
    }

    fn failure(&self, error: &DbError) -> Failure {
        let (line, statement) = match error {
            DbError::Import {
                line, statement, ..
            } => (Some(*line), Some(statement.clone())),
            _ => (None, None),
        };
        let cause = match error {
            DbError::Import { cause, .. } => cause,
            error => error,
        };
        Failure {
            message: explained(cause, self.from.data.ssh_id.is_some()).message,
            line,
            statement,
        }
    }

    async fn cancel(&self) {
        for session in std::iter::once(&self.from).chain(&self.to) {
            if let Ok(client) = session.sql() {
                let _ = client.cancel(&self.lane).await;
            }
        }
    }

    async fn close(&self) {
        for session in std::iter::once(&self.from).chain(&self.to) {
            if let Ok(client) = session.sql() {
                client.close(&self.lane).await;
            }
        }
    }

    async fn perform(&self, task: Task, mut reporter: Reporter) -> Result<Outcome, DbError> {
        let reporter = &mut reporter;
        let counted = |unit| {
            move |count| Outcome {
                count,
                unit,
                ..Outcome::default()
            }
        };
        if let Kind::Redis(client) = &self.from.engine {
            let database = self.database.parse().unwrap_or_default();
            let stop = &self.stopped;
            return match task {
                Task::ExportKeys { pattern, path } => {
                    let path = expand_home(&path);
                    redis::export(client, database, &pattern, &path, reporter, stop)
                        .await
                        .map(counted("key"))
                }
                Task::ImportKeys { path, replace } => {
                    let path = expand_home(&path);
                    let done = redis::import(client, database, &path, replace, reporter, stop);
                    let done = done.await?;
                    Ok(Outcome {
                        count: done.keys,
                        unit: "key",
                        skipped: kept(done.kept),
                        ..Outcome::default()
                    })
                }
                _ => Err(wrong_engine()),
            };
        }
        let Kind::Sql(client) = &self.from.engine else {
            return Err(wrong_engine());
        };
        let mut lane = client.lane(&self.lane, &self.database).await?;
        let (lane, dialect) = (&mut lane, client.dialect());
        match task {
            Task::ExportTable {
                schema,
                table,
                query,
                format,
                path,
            } => {
                let table = cipi_dbclient::schema::table(lane, dialect, &schema, &table).await?;
                let (sql, params) = all_rows(dialect, &table, &query)?.bound(dialect);
                let path = expand_home(&path);
                transfer::export(lane, dialect, &sql, &params, &format, &path, reporter)
                    .await
                    .map(counted("row"))
            }
            Task::ExportResult { sql, format, path } => {
                if classify(dialect, &sql).writes() {
                    return Err(DbError::Unsupported(
                        "An export runs the statement again, and this one changes something. Copy the rows from the result instead.".to_owned(),
                    ));
                }
                let path = expand_home(&path);
                transfer::export(lane, dialect, &sql, &[], &format, &path, reporter)
                    .await
                    .map(counted("row"))
            }
            Task::Dump { options, path } => {
                transfer::dump(lane, dialect, &options, &expand_home(&path), reporter)
                    .await
                    .map(Outcome::from)
            }
            Task::Copy {
                options,
                to_database,
                ..
            } => {
                let Some(Kind::Sql(target)) = self.to.as_ref().map(|to| &to.engine) else {
                    return Err(wrong_engine());
                };
                if target.dialect() != dialect {
                    return Err(DbError::Unsupported(
                        "A database can only be copied to a server of the same family.".to_owned(),
                    ));
                }
                let same = client.options().link(false) == target.options().link(false);
                if same && to_database == self.database {
                    return Err(DbError::Unsupported(
                        "This is the database itself. Choose another one to copy to.".to_owned(),
                    ));
                }
                let mut to = target.lane(&self.lane, &to_database).await?;
                transfer::copy(lane, &mut to, dialect, &options, reporter)
                    .await
                    .map(Outcome::from)
            }
            Task::Load { path, options } => {
                let path = expand_home(&path);
                let loaded = transfer::load(lane, dialect, &path, options, reporter).await?;
                Ok(Outcome {
                    count: loaded.statements,
                    unit: "statement",
                    skipped: loaded.skipped,
                    failed: loaded.failed,
                    problems: loaded.problems,
                    ..Outcome::default()
                })
            }
            Task::LoadCsv {
                schema,
                table,
                path,
                options,
            } => {
                let table = cipi_dbclient::schema::table(lane, dialect, &schema, &table).await?;
                let path = expand_home(&path);
                transfer::load_csv(lane, dialect, &table, &path, &options, reporter)
                    .await
                    .map(counted("row"))
            }
            Task::ExportKeys { .. } | Task::ImportKeys { .. } => Err(wrong_engine()),
        }
    }
}

fn wrong_engine() -> DbError {
    DbError::Unsupported("This connection cannot do that.".to_owned())
}

/// Waits until a job is asked to stop.
async fn asked(stopped: &mut watch::Receiver<bool>) {
    if stopped.wait_for(|stop| *stop).await.is_err() {
        std::future::pending::<()>().await;
    }
}

/// Whether a failure is the user's own doing. An import says at which line it
/// was when it was stopped.
fn is_stop(error: &DbError) -> bool {
    match error {
        DbError::Cancelled => true,
        DbError::Import { cause, .. } => is_stop(cause),
        _ => false,
    }
}

fn kept(keys: u64) -> Vec<String> {
    match keys {
        0 => Vec::new(),
        1 => vec!["1 key was already there and was left alone".to_owned()],
        n => vec![format!("{n} keys were already there and were left alone")],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cipi_dbclient::transfer::Mask;

    #[test]
    fn a_copy_says_what_to_make_anonymous() {
        let task = |options: serde_json::Value| {
            serde_json::from_value::<Task>(serde_json::json!({
                "type": "copy", "to": "local:mysql:3306", "to_database": "shop", "options": options,
            }))
        };
        let plain = serde_json::json!({
            "tables": [], "structure": true, "data": true, "drop": true,
        });
        let read = task(plain.clone());
        assert!(matches!(read, Ok(Task::Copy { options, .. }) if options.masks.is_empty()));

        let mut full = plain.clone();
        full["masks"] = serde_json::json!([
            { "table": "users", "column": "email", "mask": "email" },
            { "schema": "shop", "table": "usermeta", "column": "meta_value", "mask": "phone",
              "where_column": "meta_key", "in_values": ["billing_phone"] },
        ]);
        full["skip_data"] = serde_json::json!([{ "schema": "", "name": "sessions" }]);
        let read = task(full);
        assert!(matches!(read, Ok(Task::Copy { options, .. })
            if options.masks.len() == 2
                && options.masks.iter().any(|m| m.mask == Mask::Phone)
                && options.skip_data.len() == 1));

        // A misspelt word must not let everything through.
        let mut wrong = plain;
        wrong["mask"] = serde_json::json!([]);
        assert!(task(wrong).is_err());
    }

    #[test]
    fn an_outcome_counts_what_was_made_anonymous() {
        let outcome = Outcome::from(Written {
            rows: 3,
            masked: 2,
            notes: vec!["users.phone became NULL.".to_owned()],
        });
        assert_eq!(
            serde_json::to_value(outcome).unwrap_or_default(),
            serde_json::json!({
                "count": 3, "unit": "row", "skipped": [], "failed": 0, "problems": [],
                "masked": 2, "notes": ["users.phone became NULL."],
            })
        );
    }
}
