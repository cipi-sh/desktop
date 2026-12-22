//! SSH for the UI: connections that stay open while the user moves around the
//! app, and over each of them terminals ([`shells`]), files ([`files`]) and
//! transfers. What to connect to comes from the vault ([`book`]), read here:
//! a saved password or key never goes through the webview.

pub mod book;
pub mod files;
pub mod keys;
pub mod shells;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use cipi_ssh::{
    connect, Connection, Files, HostKey, HostKeys, KnownKey, Observer, Options, Question, Secret,
    SshError, Stage, Target,
};
use cipi_vault::{Id, SshConnection};
use futures_util::future::BoxFuture;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tokio::sync::{oneshot, OnceCell};
use tokio_util::sync::CancellationToken;

use super::{blocking, now, vault, Areas};
use crate::error::GuiError;

/// Things by id, for the commands that come back to them.
type Table<T> = Mutex<HashMap<String, T>>;

fn held<T>(table: &Table<T>) -> MutexGuard<'_, HashMap<String, T>> {
    table.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Everything open over SSH.
#[derive(Default)]
pub struct Ssh {
    sessions: Table<Arc<Session>>,
    attempts: Table<Arc<Attempt>>,
    shells: Table<Arc<shells::Open>>,
    transfers: Table<CancellationToken>,
}

/// One signed-in connection.
struct Session {
    connection: Connection,
    /// The vault's item it was made from, and where that led then.
    item: Option<Id>,
    address: Address,
    /// For looking around.
    browsing: OnceCell<Files>,
    /// For transfers, so a large one does not hold up the listings.
    moving: OnceCell<Files>,
    directory: String,
    startup_command: String,
}

/// A connection being made, which may ask the user something.
#[derive(Default)]
struct Attempt {
    cancel: CancellationToken,
    answer: Mutex<Option<oneshot::Sender<Option<Vec<String>>>>>,
}

/// Host, port and username.
type Address = (String, u16, String);

fn address(target: &Target) -> Address {
    (target.host.clone(), target.port, target.username.clone())
}

/// The connection the user has open to the SSH item `id`, for whoever wants
/// to go through that server too. None when the item leads elsewhere by now.
pub fn open_connection(app: &AppHandle, id: &Id, target: &Target) -> Option<Connection> {
    let wanted = address(target);
    held(&ssh(app).sessions)
        .values()
        .find(|s| s.item.as_ref() == Some(id) && s.address == wanted && !s.connection.is_closed())
        .map(|s| s.connection.clone())
}

/// The state, made on first use so it costs nothing to who has no servers.
fn ssh(app: &AppHandle) -> State<'_, Ssh> {
    if app.try_state::<Ssh>().is_none() {
        app.manage(Ssh::default());
    }
    app.state::<Ssh>()
}

fn gone(what: &str) -> GuiError {
    GuiError {
        code: "closed".to_owned(),
        message: format!("That {what} is closed."),
    }
}

impl From<SshError> for GuiError {
    fn from(error: SshError) -> Self {
        Self {
            code: error.code().to_owned(),
            message: error.to_string(),
        }
    }
}

impl Session {
    async fn browsing(&self) -> Result<&Files, SshError> {
        self.browsing
            .get_or_try_init(|| self.connection.files())
            .await
    }

    /// A server may allow few sessions per connection: then it is the same.
    async fn moving(&self) -> Result<&Files, SshError> {
        let browsing = self.browsing().await?;
        Ok(self
            .moving
            .get_or_try_init(|| self.connection.files())
            .await
            .unwrap_or(browsing))
    }
}

impl Ssh {
    fn session(&self, id: &str) -> Result<Arc<Session>, GuiError> {
        held(&self.sessions)
            .get(id)
            .cloned()
            .ok_or_else(|| gone("connection"))
    }
}

/// What to connect to.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Source {
    /// An SSH item of the vault.
    Item { id: Id },
    /// A form not saved yet, to test it.
    Draft { data: Box<SshConnection> },
    /// A server of another area, with the keys at hand.
    Adhoc {
        host: String,
        port: u16,
        username: String,
    },
}

/// What a connection tells the UI while it is made and until it ends.
#[derive(Clone, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    /// A step was taken.
    Stage {
        #[serde(flatten)]
        stage: Stage,
    },
    /// The user has to answer with `ssh_answer`.
    Question { question: Question },
    /// The host's key is not the one on record, or there is none. The command
    /// fails right after; the UI shows this and may try again.
    HostKey {
        key: HostKey,
        known: Option<KnownKey>,
        problem: &'static str,
    },
    /// The connection is over.
    Closed { reason: String },
}

/// Passes what happens to the UI, and its answers back.
struct Dialog {
    attempt: Arc<Attempt>,
    events: Channel<Event>,
}

impl Observer for Dialog {
    fn stage(&self, stage: Stage) {
        let _ = self.events.send(Event::Stage { stage });
    }

    fn ask(&self, question: Question) -> BoxFuture<'_, Result<Vec<Secret>, SshError>> {
        Box::pin(async move {
            let (send, answer) = oneshot::channel();
            *self
                .attempt
                .answer
                .lock()
                .unwrap_or_else(PoisonError::into_inner) = Some(send);
            let _ = self.events.send(Event::Question { question });
            match answer.await {
                Ok(Some(answers)) => Ok(answers.into_iter().map(Secret::from).collect()),
                _ => Err(SshError::Cancelled),
            }
        })
    }

    fn can_ask(&self) -> bool {
        true
    }
}

/// What the vault says about a [`Source`].
struct Plan {
    target: Target,
    keys: Arc<dyn HostKeys>,
    item: Option<Id>,
    directory: String,
    startup_command: String,
}

fn plan(areas: &Areas, source: Source) -> Result<Plan, GuiError> {
    areas.with_vault(|v| {
        let data = v.data()?;
        let (item, connection) = match source {
            Source::Item { id } => {
                let connection = book::connection_of(data, &id)?.clone();
                (Some(id), connection)
            }
            Source::Draft { data } => (None, *data),
            Source::Adhoc {
                host,
                port,
                username,
            } => (
                None,
                SshConnection {
                    host,
                    port,
                    username,
                    ..SshConnection::default()
                },
            ),
        };
        Ok(Plan {
            target: book::target(data, &connection)?,
            keys: book::host_keys(data),
            item,
            directory: connection.directory,
            startup_command: connection.startup_command,
        })
    })
}

/// Connects, letting the UI follow, answer and cancel.
async fn dial(
    app: &AppHandle,
    source: Source,
    attempt_id: &str,
    events: &Channel<Event>,
) -> Result<(Connection, Plan), GuiError> {
    let plan = blocking({
        let app = app.clone();
        move || plan(&app.state::<Areas>(), source)
    })
    .await?;
    let attempt = Arc::new(Attempt::default());
    held(&ssh(app).attempts).insert(attempt_id.to_owned(), Arc::clone(&attempt));
    let observer = Arc::new(Dialog {
        attempt: Arc::clone(&attempt),
        events: events.clone(),
    });
    let options = Options::default();
    let connected = tokio::select! {
        biased;
        () = attempt.cancel.cancelled() => Err(SshError::Cancelled),
        connected = connect(&plan.target, Arc::clone(&plan.keys), observer, &options) => connected,
    };
    held(&ssh(app).attempts).remove(attempt_id);
    match connected {
        Ok(connection) => Ok((connection, plan)),
        Err(error) => {
            if let Some(event) = host_key_event(&error) {
                let _ = events.send(event);
            }
            Err(error.into())
        }
    }
}

fn host_key_event(error: &SshError) -> Option<Event> {
    let (key, known, problem) = match error {
        SshError::HostKeyUnknown(key) => (key, None, "unknown"),
        SshError::HostKeyChanged { presented, known } => {
            (presented, Some((**known).clone()), "changed")
        }
        SshError::HostKeyRevoked(key) => (key, None, "revoked"),
        _ => return None,
    };
    Some(Event::HostKey {
        key: (**key).clone(),
        known,
        problem,
    })
}

/// Connects and keeps the connection until `ssh_disconnect`. `events` tells
/// the way there, and later that the connection was lost.
#[tauri::command]
pub async fn ssh_connect(
    app: AppHandle,
    source: Source,
    attempt: String,
    events: Channel<Event>,
) -> Result<String, GuiError> {
    let (connection, plan) = dial(&app, source, &attempt, &events).await?;
    let id = cipi_vault::new_id();
    let session = Arc::new(Session {
        connection: connection.clone(),
        item: plan.item.clone(),
        address: address(&plan.target),
        browsing: OnceCell::new(),
        moving: OnceCell::new(),
        directory: plan.directory,
        startup_command: plan.startup_command,
    });
    held(&ssh(&app).sessions).insert(id.clone(), session);
    tauri::async_runtime::spawn({
        let (app, id) = (app.clone(), id.clone());
        async move {
            let reason = connection.closed().await;
            held(&ssh(&app).sessions).remove(&id);
            let _ = events.send(Event::Closed { reason });
        }
    });
    if let Some(item) = plan.item {
        let _ = vault::change(app, move |data| data.touch_item(&item, now())).await;
    }
    Ok(id)
}

/// Goes all the way to signing in, then leaves. The stages tell how far it got.
#[tauri::command]
pub async fn ssh_test(
    app: AppHandle,
    source: Source,
    attempt: String,
    events: Channel<Event>,
) -> Result<(), GuiError> {
    let (connection, _) = dial(&app, source, &attempt, &events).await?;
    connection.close().await;
    Ok(())
}

/// Answers the question of an attempt; `answers: null` gives up.
#[tauri::command]
pub async fn ssh_answer(
    app: AppHandle,
    attempt: String,
    answers: Option<Vec<String>>,
) -> Result<(), GuiError> {
    let waiting = held(&ssh(&app).attempts).get(&attempt).cloned();
    let waiting = waiting.ok_or_else(|| gone("attempt"))?;
    let send = waiting
        .answer
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take();
    if let Some(send) = send {
        let _ = send.send(answers);
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_cancel(app: AppHandle, attempt: String) -> Result<(), GuiError> {
    if let Some(attempt) = held(&ssh(&app).attempts).get(&attempt) {
        attempt.cancel.cancel();
    }
    Ok(())
}

/// Ends a connection with all that runs over it.
#[tauri::command]
pub async fn ssh_disconnect(app: AppHandle, session: String) -> Result<(), GuiError> {
    let session = held(&ssh(&app).sessions).remove(&session);
    if let Some(session) = session {
        session.connection.close().await;
    }
    Ok(())
}

/// Ends every connection. The UI asks for it when it starts: whatever is open
/// then belongs to a page that was reloaded, and nobody can get back to it.
#[tauri::command]
pub async fn ssh_disconnect_all(app: AppHandle) -> Result<(), GuiError> {
    let state = ssh(&app);
    for attempt in held(&state.attempts).values() {
        attempt.cancel.cancel();
    }
    let sessions: Vec<_> = held(&state.sessions).drain().map(|(_, s)| s).collect();
    for session in sessions {
        session.connection.close().await;
    }
    Ok(())
}
