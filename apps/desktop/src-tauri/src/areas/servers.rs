//! Remote Cipi servers for the UI: the list, and a way to call their API that
//! keeps the tokens on this side.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use cipi_remote::{
    Call, Cancel, Client, Contact, Credentials, Draft, Dump, Endpoint, ErrorKind, Importable,
    Method, Network, Profiles, RemoteError, Server, Servers, UploadProgress,
};
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt as _;

use super::{now, Areas};

/// Sent to every window when the list, or the state of a connection, changed.
const SERVERS_CHANGED: &str = "servers-changed";

/// How far an upload is: `{ upload, sent, total }`.
const UPLOAD_PROGRESS: &str = "servers-upload-progress";

type Answer<T> = Result<T, RemoteError>;

/// The servers, the way out to them, and the uploads in progress.
pub struct Remote {
    servers: Servers,
    network: Network,
    uploads: Mutex<HashMap<String, Cancel>>,
}

fn local_trouble(message: impl Into<String>) -> RemoteError {
    RemoteError::new(ErrorKind::Local, message)
}

impl Areas {
    fn remote(&self, app: &AppHandle) -> Answer<Arc<Remote>> {
        let mut slot = self.remote.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(remote) = slot.as_ref() {
            return Ok(Arc::clone(remote));
        }
        let home = app
            .path()
            .home_dir()
            .map_err(|e| local_trouble(e.to_string()))?;
        let dirs = crate::autostart::resolve_dirs()
            .ok_or_else(|| local_trouble("This user has no home folder."))?;
        let previous = cfg!(target_os = "macos")
            .then(|| home.join("Library/Application Support/Cipi/cipi-desktop.json"));
        let vault_side = app.clone();
        let servers = Servers::open(
            self.dir.join("servers.json"),
            Box::new(move || vault_side.state::<Areas>().secrets()),
            Profiles::new(home.join(".cipi/config.json"), cfg!(target_os = "macos")),
            previous.as_deref(),
        )?;
        let network = Network::new(
            dirs.config.join("cipi.toml"),
            dirs.data.join(cipi_core::network::ENV_FILE_NAME),
            Arc::new(cipi_platform::ActiveSystemProxySource::new()),
            |name| std::env::var(name).ok(),
        );
        let remote = Arc::new(Remote {
            servers,
            network,
            uploads: Mutex::default(),
        });
        *slot = Some(Arc::clone(&remote));
        Ok(remote)
    }
}

/// Runs `f` with the servers off the async runtime: files, the Keychain and the
/// system's proxy settings all block.
async fn with<T: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce(&Remote) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let remote = app.state::<Areas>().remote(&app)?;
        f(&remote)
    })
    .await
    .map_err(|e| local_trouble(e.to_string()))?
}

/// Like [`with`], then tells every window that the list changed.
async fn change<T: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce(&Remote) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    let out = with(app, f).await?;
    let _ = app.emit(SERVERS_CHANGED, ());
    Ok(out)
}

async fn client(app: &AppHandle, server: &str) -> Answer<(Client, Credentials)> {
    let id = server.to_owned();
    with(app, move |remote| {
        let credentials = remote.servers.credentials(&id)?;
        Ok((
            Client::new(remote.network.client()?, credentials.clone()),
            credentials,
        ))
    })
    .await
}

/// Notes what a call said about the server, and what `GET /status` told of it.
async fn note(app: &AppHandle, server: &str, contact: Option<Contact>, status: Option<Value>) {
    let id = server.to_owned();
    let changed = with(app, move |remote| {
        let learned = status.is_some_and(|status| remote.servers.learn(&id, &status));
        let turned = contact.is_some_and(|c| remote.servers.record(&id, &c, now()));
        Ok(learned || turned)
    })
    .await;
    if changed.unwrap_or(false) {
        let _ = app.emit(SERVERS_CHANGED, ());
    }
}

#[tauri::command]
pub async fn servers_list(app: AppHandle) -> Answer<Vec<Server>> {
    with(&app, |remote| Ok(remote.servers.list())).await
}

/// Asks a server that is not saved yet, or an edit of one, how it is.
#[tauri::command]
pub async fn servers_test(app: AppHandle, id: Option<String>, draft: Draft) -> Answer<Value> {
    let client = with(&app, move |remote| {
        let credentials = remote.servers.try_out(id.as_deref(), &draft)?;
        Ok(Client::new(remote.network.client()?, credentials))
    })
    .await?;
    client.test().await
}

#[tauri::command]
pub async fn servers_add(app: AppHandle, draft: Draft) -> Answer<Server> {
    change(&app, move |remote| remote.servers.add(&draft)).await
}

/// Connects the server of the Cipi link that is open, whose token never leaves
/// this side. One that is here already gets the new token. It is asked how it
/// is first, unless the user said to save it `unchecked`.
#[tauri::command]
pub async fn servers_add_linked(
    app: AppHandle,
    name: String,
    production: bool,
    unchecked: bool,
) -> Answer<Server> {
    let api = app
        .state::<super::vault::link::Links>()
        .api()
        .ok_or_else(|| local_trouble("The link was closed. Open it again."))?;
    let url = Endpoint::parse(&api.url)?;
    let here = with(&app, move |remote| {
        let servers = remote.servers.list();
        Ok(servers.into_iter().find(|s| s.url == url.as_str()))
    })
    .await?;
    let mut draft = Draft {
        name,
        url: api.url.clone(),
        token: api.token.expose().to_owned(),
        production,
        ..Draft::default()
    };
    if let Some(here) = &here {
        draft.name.clone_from(&here.name);
        draft.production = here.production;
        draft.access_client_id = here.access_client_id.clone().unwrap_or_default();
    }
    let id = here.map(|here| here.id);
    if !unchecked {
        servers_test(app.clone(), id.clone(), draft.clone()).await?;
    }
    match id {
        Some(id) => servers_edit(app, id, draft).await,
        None => servers_add(app, draft).await,
    }
}

#[tauri::command]
pub async fn servers_edit(app: AppHandle, id: String, draft: Draft) -> Answer<Server> {
    change(&app, move |remote| remote.servers.edit(&id, &draft)).await
}

#[tauri::command]
pub async fn servers_remove(app: AppHandle, id: String, keep_profile: bool) -> Answer<()> {
    change(&app, move |remote| remote.servers.remove(&id, keep_profile)).await
}

#[tauri::command]
pub async fn servers_reorder(app: AppHandle, ids: Vec<String>) -> Answer<()> {
    change(&app, move |remote| remote.servers.reorder(&ids)).await
}

#[tauri::command]
pub async fn servers_pause(app: AppHandle, id: String, paused: bool) -> Answer<()> {
    change(&app, move |remote| remote.servers.pause(&id, paused)).await
}

#[tauri::command]
pub async fn servers_importable(app: AppHandle) -> Answer<Vec<Importable>> {
    with(&app, |remote| remote.servers.importable()).await
}

#[tauri::command]
pub async fn servers_import(app: AppHandle, names: Vec<String>) -> Answer<Vec<Server>> {
    change(&app, move |remote| remote.servers.import(&names)).await
}

/// Calls the API of a server. `path` is under its `/api` and nowhere else; the
/// answer is the JSON as the server gave it.
#[tauri::command]
pub async fn servers_request(
    app: AppHandle,
    server: String,
    method: Method,
    path: String,
    query: Option<Map<String, Value>>,
    body: Option<Value>,
    timeout: Option<u64>,
) -> Answer<Value> {
    let is_status = method == Method::Get && path == "/status";
    let call = Call::new(
        method,
        &path,
        query.as_ref(),
        body,
        timeout.map(Duration::from_secs),
    )?;
    let (first, used) = client(&app, &server).await?;
    let mut outcome = first.send(call.clone()).await;
    if matches!(&outcome, Err(e) if e.kind == ErrorKind::Unauthorized) {
        if let Some(renewed) = renewed(&app, &server, &used).await {
            outcome = renewed.send(call).await;
        }
    }
    let status = outcome.as_ref().ok().filter(|_| is_status).cloned();
    note(&app, &server, Contact::of(&outcome), status).await;
    outcome
}

/// A client with another token than `refused`, when `cipi-cli` renewed it
/// since the app read it.
async fn renewed(app: &AppHandle, server: &str, refused: &Credentials) -> Option<Client> {
    let id = server.to_owned();
    with(app, move |remote| {
        remote.servers.forget_token(&id);
        Ok(())
    })
    .await
    .ok()?;
    let (client, now) = client(app, server).await.ok()?;
    (now.token != refused.token).then_some(client)
}

/// Checks a file the user picked or dropped before it is sent as a dump.
#[tauri::command]
pub async fn servers_dump_info(path: PathBuf) -> Answer<Dump> {
    tauri::async_runtime::spawn_blocking(move || Dump::open(&path))
        .await
        .map_err(|e| local_trouble(e.to_string()))?
}

#[derive(Clone, Serialize)]
struct Progress<'a> {
    upload: &'a str,
    #[serde(flatten)]
    progress: UploadProgress,
}

/// Sends a dump to a server and returns the upload id to restore from. `upload`
/// names it in the progress events and to [`servers_cancel_upload`].
#[tauri::command]
pub async fn servers_upload_dump(
    app: AppHandle,
    server: String,
    path: PathBuf,
    upload: String,
) -> Answer<String> {
    let dump = servers_dump_info(path).await?;
    let (client, _) = client(&app, &server).await?;
    let cancel = Cancel::default();
    let (key, stop) = (upload.clone(), cancel.clone());
    with(&app, move |remote| {
        let mut uploads = remote
            .uploads
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        uploads.insert(key, stop);
        Ok(())
    })
    .await?;
    let window = app.clone();
    let name = upload.clone();
    let outcome = client
        .upload_dump(&dump, &cancel, move |progress| {
            let _ = window.emit(
                UPLOAD_PROGRESS,
                Progress {
                    upload: &name,
                    progress,
                },
            );
        })
        .await;
    note(&app, &server, Contact::of(&outcome), None).await;
    let _ = with(&app, move |remote| {
        let mut uploads = remote
            .uploads
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        uploads.remove(&upload);
        Ok(())
    })
    .await;
    outcome
}

#[tauri::command]
pub async fn servers_cancel_upload(app: AppHandle, upload: String) -> Answer<()> {
    with(&app, move |remote| {
        let uploads = remote
            .uploads
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Some(cancel) = uploads.get(&upload) {
            cancel.cancel();
        }
        Ok(())
    })
    .await
}

/// Asks where to save a file called `name`. `None` when the user gave up.
async fn ask_where(app: &AppHandle, name: String) -> Answer<Option<PathBuf>> {
    let dialog = app.dialog().file().set_file_name(name);
    let chosen = tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|e| local_trouble(e.to_string()))?;
    chosen
        .map(|file| file.into_path().map_err(|e| local_trouble(e.to_string())))
        .transpose()
}

/// Saves what `GET path` answers in a file the user chooses, and returns where.
#[tauri::command]
pub async fn servers_download(
    app: AppHandle,
    server: String,
    path: String,
    query: Option<Map<String, Value>>,
    name: String,
) -> Answer<Option<PathBuf>> {
    let call = Call::new(Method::Get, &path, query.as_ref(), None, None)?;
    let Some(file) = ask_where(&app, name).await? else {
        return Ok(None);
    };
    let (client, _) = client(&app, &server).await?;
    let outcome = client.download(call, &file).await;
    note(&app, &server, Contact::of(&outcome), None).await;
    outcome.map(|_| Some(file))
}

/// Saves `text` (a log, a report) in a file the user chooses, and returns
/// where.
#[tauri::command]
pub async fn servers_save_text(
    app: AppHandle,
    name: String,
    text: String,
) -> Answer<Option<PathBuf>> {
    let Some(file) = ask_where(&app, name).await? else {
        return Ok(None);
    };
    let to = file.clone();
    tauri::async_runtime::spawn_blocking(move || std::fs::write(to, text))
        .await
        .map_err(|e| local_trouble(e.to_string()))?
        .map_err(|e| local_trouble(format!("{}: {e}", file.display())))?;
    Ok(Some(file))
}
