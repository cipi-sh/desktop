//! The MCP servers the assistants work with: those of every project, those of
//! one, and those a project brings in its own files.
//!
//! Cipi keeps them once and gives them to Claude Code, Codex and Cursor each
//! in its own way ([`give`]). What a project brings is not started before the
//! user says yes to it as it is written: a cloned repository is somebody
//! else's word. Secrets are in the secret store of the computer, and never go
//! back to the UI.

mod book;
mod give;
mod others;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use cipi_ipc::{Request, Response};
use cipi_mcp_client::sign::{self, Pass};
use cipi_mcp_client::{expand, try_out, Draft, Invalid, Offer, Reach, Trouble, Way};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tokio::process::Command;
use tokio_util::sync::CancellationToken;

use self::book::{file_id, Book, Kept, List, Origin, Shown, State, FILE_ID};
pub use self::give::{to_claude, to_codex, to_cursor, Kit, Left, Ready};
use super::{blocking, local_shell, security, site_env, toolbox, Areas};
use crate::error::GuiError;
use crate::ipc::exchange;

const SECRETS: &str = "sh.cipi.desktop.mcp";

/// The first start of an `npx` or `uvx` brings its package first.
const FIRST: Duration = Duration::from_secs(120);
/// How long an address may take.
const FAR: Duration = Duration::from_secs(30);
/// How long the user may take in the browser.
const BROWSER: Duration = Duration::from_secs(600);
/// A pass that ends sooner than this is made anew before a turn.
const SHORT: Duration = Duration::from_secs(30 * 60);

fn err(code: &str, message: impl Into<String>) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.into(),
    }
}

impl From<Invalid> for GuiError {
    fn from(e: Invalid) -> Self {
        err("invalid", e.0)
    }
}

impl From<Trouble> for GuiError {
    fn from(e: Trouble) -> Self {
        let code = match e {
            Trouble::SignIn(_) => "sign_in",
            Trouble::Refused(_) => "refused",
            Trouble::Failed(_) => "failed",
        };
        err(code, e.to_string())
    }
}

/// What is going on, managed by Tauri.
#[derive(Default)]
struct Going {
    /// The list is read, changed and written by one at a time.
    book: Mutex<()>,
    /// The sign-in that waits for the browser.
    visit: Mutex<Option<CancellationToken>>,
    /// Passes are made anew one at a time: most can be used once to do so.
    passes: tokio::sync::Mutex<()>,
}

fn going(app: &AppHandle) -> tauri::State<'_, Going> {
    if app.try_state::<Going>().is_none() {
        app.manage(Going::default());
    }
    app.state::<Going>()
}

fn folder(app: &AppHandle) -> PathBuf {
    app.state::<Areas>().folder().join("assistants")
}

fn bundles(app: &AppHandle) -> PathBuf {
    folder(app).join("mcp")
}

/// Changes the list. May block.
fn change<T>(
    app: &AppHandle,
    f: impl FnOnce(&mut Book) -> Result<T, GuiError>,
) -> Result<T, GuiError> {
    let going = going(app);
    let _one = going.book.lock().unwrap_or_else(PoisonError::into_inner);
    let path = folder(app).join("mcp.json");
    let mut book = Book::read(&path)?;
    let out = f(&mut book)?;
    book.write(&path)?;
    Ok(out)
}

fn gone() -> GuiError {
    err("not_found", "This server is not here any more.")
}

// ── what is secret ──

/// The secrets of a server, kept together.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Secret {
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    values: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pass: Option<Pass>,
}

/// Where the secrets of `id` are. The name of a server of a file says nothing
/// without its site.
fn place(site: Option<&str>, id: &str) -> String {
    match id.strip_prefix(FILE_ID) {
        Some(name) => format!("{FILE_ID}{}:{name}", site.unwrap_or_default()),
        None => id.to_owned(),
    }
}

fn secret_of(app: &AppHandle, place: &str) -> Result<Secret, GuiError> {
    let text = app
        .state::<Areas>()
        .secrets()
        .get(SECRETS, place)
        .map_err(|e| GuiError::internal(e.to_string()))?;
    Ok(text
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default())
}

fn keep_secret(app: &AppHandle, place: &str, secret: &Secret) -> Result<(), GuiError> {
    let store = app.state::<Areas>().secrets();
    if secret.values.is_empty() && secret.pass.is_none() {
        store.delete(SECRETS, place)
    } else {
        let text = serde_json::to_string(secret).map_err(|e| GuiError::internal(e.to_string()))?;
        store.set(SECRETS, place, &text)
    }
    .map_err(|e| GuiError::internal(e.to_string()))
}

/// Takes the secret values out of `draft`, into `secret`. One that is empty
/// stays as it was; one that is no longer there is forgotten. Returns the
/// names of those that are given.
fn hide(draft: &mut Draft, secret: &mut Secret) -> Vec<String> {
    let mut given = Vec::new();
    for field in draft.reach.fields_mut().iter_mut().filter(|f| f.secret) {
        let value = std::mem::take(&mut field.value);
        let value = value.trim();
        if !value.is_empty() {
            // A token is what its site shows. What goes before it is known.
            let bare = field.name.eq_ignore_ascii_case("authorization") && !value.contains(' ');
            let whole = if bare {
                format!("Bearer {value}")
            } else {
                value.to_owned()
            };
            secret.values.insert(field.name.clone(), whole);
        }
        if secret.values.contains_key(&field.name) {
            given.push(field.name.clone());
        }
    }
    secret.values.retain(|name, _| given.contains(name));
    given
}

// ── the project ──

/// The project a server is for. Work that is in no site has only the servers
/// of every project.
struct Where {
    site: Option<String>,
    root: Option<PathBuf>,
    shims: PathBuf,
}

impl Where {
    async fn find(site: Option<String>) -> Result<Self, GuiError> {
        match site.filter(|s| s != site_env::EVERYWHERE && !s.starts_with(site_env::LOOSE)) {
            Some(name) => {
                let env = site_env::find(&name).await?;
                Ok(Self {
                    site: Some(name),
                    root: Some(env.root().to_path_buf()),
                    shims: env.shims(),
                })
            }
            None => Ok(Self {
                site: None,
                root: None,
                shims: site_env::shims()?,
            }),
        }
    }

    fn name(&self) -> Option<&str> {
        self.site.as_deref()
    }

    fn here(&self) -> Result<(&str, &Path), GuiError> {
        self.site
            .as_deref()
            .zip(self.root.as_deref())
            .ok_or_else(|| err("invalid", "Open a project first."))
    }

    fn list(&self, app: &AppHandle) -> Result<List, GuiError> {
        let book = Book::read(&folder(app).join("mcp.json"))?;
        Ok(book.list(self.name().map(|s| (s, self.root.as_deref()))))
    }

    fn shown(&self, app: &AppHandle, id: &str) -> Result<Shown, GuiError> {
        self.list(app)?
            .servers
            .into_iter()
            .find(|s| s.state.id == id)
            .ok_or_else(gone)
    }
}

/// `text` with the home of the user where it starts with `~/`.
fn at_home(text: &str) -> String {
    match text.strip_prefix("~/").zip(crate::daemon::home_dir()) {
        Some((rest, home)) => home.join(rest).to_string_lossy().into_owned(),
        None => text.to_owned(),
    }
}

/// How `shown` is reached, with its secrets in it.
fn ready(shown: &Shown, secret: &Secret) -> Reach {
    let mut known = secret.values.clone();
    let mut reach = shown.draft.reach.clone();
    let from_file = shown.from == Origin::File;
    if !from_file {
        for field in reach.fields_mut() {
            if let Some(value) = secret.values.get(&field.name).filter(|_| field.secret) {
                field.value.clone_from(value);
            }
            if !field.value.is_empty() {
                known.insert(field.name.clone(), field.value.clone());
            }
        }
    }
    if let Some(home) = crate::daemon::home_dir() {
        known
            .entry("HOME".to_owned())
            .or_insert_with(|| home.to_string_lossy().into_owned());
    }
    for field in reach.fields_mut() {
        let whole = expand(&field.value, &known);
        // What was put in may be a secret, whatever it is called.
        field.secret = field.secret || whole != field.value;
        field.value = whole;
    }
    reach.fields_mut().retain(|f| !f.value.is_empty());
    match &mut reach {
        Reach::Command { command, args, .. } => {
            for part in std::iter::once(command).chain(args) {
                *part = at_home(&expand(part, &known));
            }
        }
        Reach::Address { url, headers } => {
            *url = expand(url, &known);
            let signed = headers
                .iter()
                .any(|h| h.name.eq_ignore_ascii_case("authorization"));
            if let Some(pass) = secret.pass.as_ref().filter(|_| !signed) {
                headers.push(cipi_mcp_client::Field {
                    name: "Authorization".to_owned(),
                    value: pass.header(),
                    secret: true,
                    ..cipi_mcp_client::Field::default()
                });
            }
        }
    }
    reach
}

/// The secrets of a server, with a pass that lasts.
async fn fresh_secret(app: &AppHandle, place: String) -> Result<Secret, GuiError> {
    let read = || {
        let (app, place) = (app.clone(), place.clone());
        blocking(move || secret_of(&app, &place))
    };
    let stale = |s: &Secret| {
        s.pass
            .as_ref()
            .is_some_and(|p| p.ends_within(SHORT) && p.renews())
    };
    let secret = read().await?;
    if !stale(&secret) {
        return Ok(secret);
    }
    let going = going(app);
    let _one = going.passes.lock().await;
    let mut secret = read().await?;
    if let Some(pass) = secret.pass.as_ref().filter(|_| stale(&secret)) {
        match sign::renew(&client().await?, pass).await {
            Ok(new) => secret.pass = Some(new),
            // It may still be good for this turn.
            Err(_) if !pass.ends_within(Duration::from_secs(30)) => return Ok(secret),
            Err(e) => return Err(e.into()),
        }
        let (app, place) = (app.clone(), place.clone());
        secret = blocking(move || {
            keep_secret(&app, &place, &secret)?;
            Ok(secret)
        })
        .await?;
    }
    Ok(secret)
}

async fn client() -> Result<cipi_mcp_client::Client, GuiError> {
    let (proxy, local) = toolbox::surroundings().await?;
    Ok(cipi_mcp_client::client(&proxy, &local, FAR)?)
}

// ── for a turn ──

/// What the assistants work with in `site`.
pub async fn kit(app: &AppHandle, site: &str, root: &Path) -> Result<Kit, GuiError> {
    let at = Where::find(Some(site.to_owned())).await?;
    let (servers, in_file) = {
        let (app, root) = (app.clone(), root.to_path_buf());
        let (site, own) = (at.site.clone(), at.root.clone());
        blocking(move || {
            let at = Where {
                site,
                root: own,
                shims: PathBuf::new(),
            };
            Ok((at.list(&app)?.servers, book::names_in_files(&root)))
        })
        .await?
    };
    let mut kit = Kit {
        in_file,
        ..Kit::default()
    };
    for shown in servers.into_iter().filter(Shown::works) {
        let left = |why: String| Left {
            id: shown.state.id.clone(),
            name: shown.draft.name.clone(),
            why,
        };
        if !shown.missing.is_empty() {
            kit.left
                .push(left(format!("It needs {}.", shown.missing.join(", "))));
            continue;
        }
        let place = place(at.name(), &shown.state.id);
        let secret = match fresh_secret(app, place).await {
            Ok(secret) => secret,
            Err(e) => {
                kit.left.push(left(if e.code == "sign_in" {
                    "Your sign-in to it is over.".to_owned()
                } else {
                    e.message
                }));
                continue;
            }
        };
        kit.servers.push(Ready {
            reach: ready(&shown, &secret),
            name: shown.draft.name,
            free: shown.state.free,
            looks: shown
                .state
                .offer
                .into_iter()
                .flat_map(|o| o.tools)
                .filter(|t| t.looks)
                .map(|t| t.name)
                .collect(),
        });
    }
    Ok(kit)
}

// ── commands ──

#[tauri::command]
pub async fn mcp_list(app: AppHandle, site: Option<String>) -> Result<List, GuiError> {
    let at = Where::find(site).await?;
    blocking(move || at.list(&app)).await
}

/// The servers in what the user pasted.
#[tauri::command]
pub async fn mcp_read(text: String) -> Result<Vec<Draft>, GuiError> {
    Ok(cipi_mcp_client::read(&text)?)
}

/// What the user chose on this computer.
#[derive(Debug, Serialize)]
pub struct Opened {
    /// What was chosen.
    name: String,
    servers: Vec<Draft>,
    /// The folder a bundle was unpacked in.
    bundle: Option<String>,
}

/// Lets the user choose a script, a bundle, a settings file or a folder, and
/// reads the servers in it. `None` when nothing was chosen.
#[tauri::command]
pub async fn mcp_choose(app: AppHandle, whole: bool) -> Result<Option<Opened>, GuiError> {
    blocking(move || {
        let dialog = app.dialog().file();
        let chosen = if whole {
            dialog
                .set_title("Choose the folder of a server")
                .blocking_pick_folder()
        } else {
            dialog.set_title("Choose a server").blocking_pick_file()
        };
        let Some(chosen) = chosen else {
            return Ok(None);
        };
        let path = chosen
            .into_path()
            .map_err(|e| GuiError::internal(e.to_string()))?;
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let kind = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or_default();
        if !matches!(kind.to_lowercase().as_str(), "mcpb" | "dxt") {
            return Ok(Some(Opened {
                name,
                servers: cipi_mcp_client::from_path(&path)?,
                bundle: None,
            }));
        }
        forget_bundles(&app)?;
        let id = cipi_vault::new_id();
        let into = bundles(&app).join(&id);
        let draft = cipi_mcp_client::unpack(&path, &into).inspect_err(|_| {
            let _ = std::fs::remove_dir_all(&into);
        })?;
        Ok(Some(Opened {
            name,
            servers: vec![draft],
            bundle: Some(id),
        }))
    })
    .await
}

/// Removes the bundles that were opened and not added.
fn forget_bundles(app: &AppHandle) -> Result<(), GuiError> {
    let book = Book::read(&folder(app).join("mcp.json"))?;
    let used: Vec<&str> = book
        .everywhere
        .iter()
        .chain(book.projects.values().flat_map(|p| &p.servers))
        .filter(|k| k.state.bundle)
        .map(|k| k.state.id.as_str())
        .collect();
    for folder in std::fs::read_dir(bundles(app))
        .into_iter()
        .flatten()
        .flatten()
    {
        if !folder
            .file_name()
            .to_str()
            .is_some_and(|n| used.contains(&n))
        {
            let _ = std::fs::remove_dir_all(folder.path());
        }
    }
    Ok(())
}

/// A server as the user leaves it.
#[derive(Debug, Deserialize)]
pub struct Saved {
    /// The one that is changed. Without, it is a new one.
    id: Option<String>,
    #[serde(flatten)]
    draft: Draft,
    #[serde(default)]
    free: bool,
    /// The folder its bundle was unpacked in.
    bundle: Option<String>,
}

/// Keeps a server, and returns its id.
#[tauri::command]
pub async fn mcp_save(
    app: AppHandle,
    site: Option<String>,
    server: Saved,
) -> Result<String, GuiError> {
    blocking(move || save(&app, site.as_deref(), server)).await
}

fn save(app: &AppHandle, site: Option<&str>, server: Saved) -> Result<String, GuiError> {
    let mut draft = server.draft.checked()?;
    change(app, |book| {
        let id = server
            .id
            .clone()
            .or_else(|| server.bundle.clone())
            .unwrap_or_else(cipi_vault::new_id);
        let before = book.kept_mut(site, &id).cloned();
        if server.id.is_some() && before.is_none() {
            return Err(gone());
        }
        let everywhere = book.everywhere.iter().any(|k| k.state.id == id);
        let shelf = book.shelf(site.filter(|_| !everywhere));
        if shelf
            .iter()
            .any(|k| k.state.id != id && k.draft.name == draft.name)
        {
            return Err(err(
                "taken",
                format!(
                    "There is another server called {}. Choose another name.",
                    draft.name
                ),
            ));
        }
        let mut secret = secret_of(app, &id)?;
        let mut state = before
            .as_ref()
            .map_or_else(|| State::new(id.clone()), |k| k.state.clone());
        state.free = server.free;
        state.bundle = state.bundle || server.bundle.is_some();
        // A pass is for one address.
        let address = |d: &Draft| match &d.reach {
            Reach::Address { url, .. } => Some(url.clone()),
            Reach::Command { .. } => None,
        };
        if before.as_ref().and_then(|k| address(&k.draft)) != address(&draft) {
            secret.pass = None;
            state.signed = false;
        }
        state.given = hide(&mut draft, &mut secret);
        if before.as_ref().is_none_or(|k| k.draft.reach != draft.reach) {
            state.untried();
        }
        keep_secret(app, &id, &secret)?;
        let kept = Kept { state, draft };
        match shelf.iter_mut().find(|k| k.state.id == id) {
            Some(old) => *old = kept,
            None => shelf.push(kept),
        }
        Ok(id)
    })
}

/// Takes a server away, with its secrets. One of a file is taken out of it.
#[tauri::command]
pub async fn mcp_remove(app: AppHandle, site: Option<String>, id: String) -> Result<(), GuiError> {
    let at = Where::find(site).await?;
    blocking(move || {
        if id.starts_with(FILE_ID) {
            let shown = at.shown(&app, &id)?;
            let (_, root) = at.here()?;
            if shown.file != book::FILES.first().copied() {
                return Err(err(
                    "invalid",
                    "It is in the settings of Cursor. Take it out there.",
                ));
            }
            book::change_shared(root, |file| file.set(&shown.draft.name, None))?;
            forget_file(&app, &at, &shown.draft.name)?;
        } else {
            let kept = change(&app, |book| book.take(at.name(), &id).ok_or_else(gone))?;
            if kept.state.bundle {
                let _ = std::fs::remove_dir_all(bundles(&app).join(&id));
            }
        }
        keep_secret(&app, &place(at.name(), &id), &Secret::default())
    })
    .await
}

fn forget_file(app: &AppHandle, at: &Where, name: &str) -> Result<(), GuiError> {
    let (site, _) = at.here()?;
    change(app, |book| {
        if let Some(project) = book.projects.get_mut(site) {
            project.file.remove(name);
        }
        Ok(())
    })
}

/// Turns a server on or off. One of every project is turned off for `site`
/// only, when there is one.
#[tauri::command]
pub async fn mcp_turn(
    app: AppHandle,
    site: Option<String>,
    id: String,
    on: bool,
) -> Result<(), GuiError> {
    blocking(move || {
        change(&app, |book| {
            let everywhere = book.everywhere.iter().any(|k| k.state.id == id);
            if let Some(site) = site.as_ref().filter(|_| everywhere) {
                let off = &mut book.projects.entry(site.clone()).or_default().off;
                off.retain(|o| *o != id);
                if !on {
                    off.push(id);
                }
                return Ok(());
            }
            book.state_mut(site.as_deref(), &id).ok_or_else(gone)?.on = on;
            Ok(())
        })
    })
    .await
}

/// Lets the assistants use a server without asking, or not.
#[tauri::command]
pub async fn mcp_free(
    app: AppHandle,
    site: Option<String>,
    id: String,
    free: bool,
) -> Result<(), GuiError> {
    blocking(move || {
        change(&app, |book| {
            book.state_mut(site.as_deref(), &id).ok_or_else(gone)?.free = free;
            Ok(())
        })
    })
    .await
}

/// Says yes to a server of a file as it was `written` when the user saw it,
/// and gives it the values it needs. An empty one stays as it was.
#[tauri::command]
pub async fn mcp_allow(
    app: AppHandle,
    site: String,
    id: String,
    written: String,
    values: BTreeMap<String, String>,
) -> Result<(), GuiError> {
    let at = Where::find(Some(site)).await?;
    blocking(move || {
        let shown = at.shown(&app, &id)?;
        if shown.written.as_ref() != Some(&written) {
            return Err(err(
                "changed",
                "The file changed in the meantime. Look at it again.",
            ));
        }
        let place = place(at.name(), &id);
        // What the old one was given is not for the new one: it may go to
        // another address.
        let mut secret = if shown.allowed {
            secret_of(&app, &place)?
        } else {
            Secret::default()
        };
        for (name, value) in values {
            let value = value.trim();
            if !value.is_empty() && shown.fields.iter().any(|f| f.name == name) {
                secret.values.insert(name, value.to_owned());
            }
        }
        secret
            .values
            .retain(|name, _| shown.fields.iter().any(|f| f.name == *name));
        keep_secret(&app, &place, &secret)?;
        change(&app, |book| {
            let state = book.state_mut(at.name(), &id).ok_or_else(gone)?;
            if state.print.as_ref() != Some(&written) {
                state.renounce();
            }
            state.print = Some(written);
            state.on = true;
            state.given = secret.values.keys().cloned().collect();
            Ok(())
        })
    })
    .await
}

/// Puts a server in another place: for every project, for this one, or in the
/// file of this one for everybody who works on it. Returns its new id.
#[tauri::command]
pub async fn mcp_move(
    app: AppHandle,
    site: String,
    id: String,
    to: Origin,
) -> Result<String, GuiError> {
    let at = Where::find(Some(site)).await?;
    blocking(move || {
        let shown = at.shown(&app, &id)?;
        if shown.from == to {
            return Ok(id);
        }
        let (site, root) = at.here()?;
        let from = place(at.name(), &id);
        let secret = secret_of(&app, &from)?;
        let name = shown.draft.name.clone();
        let taken = at
            .list(&app)?
            .servers
            .iter()
            .any(|s| s.from == to && s.draft.name == name);
        if taken {
            return Err(err(
                "taken",
                format!("There is a server called {name} there already."),
            ));
        }
        if to == Origin::File {
            let kept = Kept {
                state: shown.state.clone(),
                draft: shown.draft.clone(),
            };
            let (reach, values) = book::for_everybody(&kept, root, &secret.values)?;
            let entry = cipi_mcp_client::to_entry(&reach, |f| f.value.clone());
            book::change_shared(root, |file| file.set(&name, Some(&entry)))?;
            let new = file_id(&name);
            let own = Secret {
                values,
                pass: secret.pass,
            };
            keep_secret(&app, &place(at.name(), &new), &own)?;
            // Who shares it knows what it is.
            let written = book::read_shared(root, book::FILES[0])
                .and_then(Result::ok)
                .and_then(|f| f.servers().into_iter().find(|w| w.draft.name == name))
                .map(|w| w.print);
            change(&app, |book| {
                book.take(at.name(), &id);
                let state = State {
                    id: new.clone(),
                    print: written,
                    given: own.values.keys().cloned().collect(),
                    ..shown.state
                };
                let project = book.projects.entry(site.to_owned()).or_default();
                project.file.insert(name, state);
                Ok(())
            })?;
            keep_secret(&app, &from, &Secret::default())?;
            return Ok(new);
        }
        let shelf = Some(site).filter(|_| to == Origin::Project);
        if shown.from != Origin::File {
            return change(&app, |book| {
                let kept = book.take(at.name(), &id).ok_or_else(gone)?;
                book.shelf(shelf).push(kept);
                Ok(id.clone())
            });
        }
        // Out of the file: what it was given goes in its place.
        if !shown.allowed {
            return Err(err("not_allowed", "Say yes to it first."));
        }
        let mut draft = shown.draft.clone();
        for field in draft.reach.fields_mut() {
            let whole = expand(&field.value, &secret.values);
            field.secret = field.secret || whole != field.value;
            field.value = whole;
        }
        let new = save(
            &app,
            shelf,
            Saved {
                id: None,
                draft,
                free: shown.state.free,
                bundle: None,
            },
        )?;
        if secret.pass.is_some() {
            let mut own = secret_of(&app, &new)?;
            own.pass = secret.pass;
            keep_secret(&app, &new, &own)?;
            change(&app, |book| {
                book.state_mut(at.name(), &new).ok_or_else(gone)?.signed = true;
                Ok(())
            })?;
        }
        if shown.file == book::FILES.first().copied() {
            book::change_shared(root, |file| file.set(&name, None))?;
            forget_file(&app, &at, &name)?;
            keep_secret(&app, &from, &Secret::default())?;
        }
        Ok(new)
    })
    .await
}

/// Starts or reaches a server as the assistants will, and keeps what it
/// offers.
#[tauri::command]
pub async fn mcp_try(app: AppHandle, site: Option<String>, id: String) -> Result<Offer, GuiError> {
    let at = Where::find(site).await?;
    let (at, shown) = blocking({
        let (app, id) = (app.clone(), id.clone());
        move || {
            let shown = at.shown(&app, &id)?;
            Ok((at, shown))
        }
    })
    .await?;
    if !shown.allowed {
        return Err(err("not_allowed", "Say yes to it first."));
    }
    let secret = fresh_secret(&app, place(at.name(), &id)).await?;
    let offer = match ready(&shown, &secret) {
        Reach::Address { url, headers } => {
            let way = Way::Address {
                client: client().await?,
                url,
                headers: headers.into_iter().map(|f| (f.name, f.value)).collect(),
            };
            try_out(way, FAR).await
        }
        Reach::Command { command, args, env } => {
            let path = format!("{}:{}", at.shims.display(), local_shell::login_path().await);
            let mut start = Command::new(on_path(&command, &path));
            start
                .args(args)
                .env("PATH", path)
                .envs(env.into_iter().map(|f| (f.name, f.value)))
                .current_dir(
                    at.root
                        .clone()
                        .or_else(crate::daemon::home_dir)
                        .unwrap_or_else(|| PathBuf::from("/")),
                );
            try_out(Way::Command(Box::new(start)), FIRST).await
        }
    }?;
    blocking({
        let offer = offer.clone();
        move || {
            change(&app, |book| {
                if let Some(state) = book.state_mut(at.name(), &id) {
                    state.offer = Some(offer);
                    state.tried = Some(super::now() * 1000);
                }
                Ok(())
            })
        }
    })
    .await?;
    Ok(offer)
}

/// The program a name stands for on `path`. The system would look for it on
/// the `PATH` of the app.
fn on_path(command: &str, path: &str) -> PathBuf {
    if command.contains('/') {
        return PathBuf::from(command);
    }
    std::env::split_paths(path)
        .map(|dir| dir.join(command))
        .find(|file| file.is_file())
        .unwrap_or_else(|| PathBuf::from(command))
}

/// Signs in to a server in the browser. The address of the page goes to
/// `page`, and the answer is waited for here.
#[tauri::command]
pub async fn mcp_sign(
    app: AppHandle,
    site: Option<String>,
    id: String,
    page: Channel<String>,
) -> Result<(), GuiError> {
    let at = Where::find(site).await?;
    let (at, shown) = blocking({
        let (app, id) = (app.clone(), id.clone());
        move || {
            let shown = at.shown(&app, &id)?;
            Ok((at, shown))
        }
    })
    .await?;
    let Reach::Address { url, .. } = ready(&shown, &Secret::default()) else {
        return Err(err("invalid", "A command has no sign-in."));
    };
    if !shown.allowed {
        return Err(err("not_allowed", "Say yes to it first."));
    }
    let stop = CancellationToken::new();
    if let Some(old) = going(&app)
        .visit
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .replace(stop.clone())
    {
        old.cancel();
    }
    let client = client().await?;
    let signed = async {
        // How it refuses says where to sign in.
        let asked = try_out(
            Way::Address {
                client: client.clone(),
                url: url.clone(),
                headers: Vec::new(),
            },
            FAR,
        )
        .await;
        let challenge = match asked {
            Err(Trouble::SignIn(how)) => how,
            Ok(_) => None,
            Err(e) => return Err(e),
        };
        let desk = sign::find(&client, &url, challenge.as_deref()).await?;
        let visit = sign::begin(&client, desk).await?;
        let _ = page.send(visit.page.clone());
        visit.finish(&client, BROWSER).await
    };
    let pass = tokio::select! {
        pass = signed => pass?,
        () = stop.cancelled() => return Err(err("stopped", "The sign-in was stopped.")),
    };
    blocking(move || {
        let place = place(at.name(), &id);
        let mut secret = secret_of(&app, &place)?;
        secret.pass = Some(pass);
        keep_secret(&app, &place, &secret)?;
        change(&app, |book| {
            book.state_mut(at.name(), &id).ok_or_else(gone)?.signed = true;
            Ok(())
        })
    })
    .await
}

/// Stops waiting for the browser.
#[tauri::command]
pub fn mcp_sign_stop(app: AppHandle) {
    let waiting = going(&app)
        .visit
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take();
    if let Some(stop) = waiting {
        stop.cancel();
    }
}

/// Forgets the sign-in to a server.
#[tauri::command]
pub async fn mcp_sign_out(
    app: AppHandle,
    site: Option<String>,
    id: String,
) -> Result<(), GuiError> {
    blocking(move || {
        let place = place(site.as_deref(), &id);
        let mut secret = secret_of(&app, &place)?;
        secret.pass = None;
        keep_secret(&app, &place, &secret)?;
        change(&app, |book| {
            let state = book.state_mut(site.as_deref(), &id).ok_or_else(gone)?;
            state.signed = false;
            state.untried();
            Ok(())
        })
    })
    .await
}

/// What is around already: in the other programs, and in the project.
#[derive(Debug, Serialize)]
pub struct Around {
    others: Vec<others::Found>,
    project: Vec<others::Own>,
}

#[tauri::command]
pub async fn mcp_around(app: AppHandle, site: Option<String>) -> Result<Around, GuiError> {
    let at = Where::find(site).await?;
    let url = match at.name() {
        Some(name) => address_of(name).await.unwrap_or_default(),
        None => String::new(),
    };
    blocking(move || {
        let here = at.list(&app)?.servers;
        let has = |draft: &Draft| {
            let what = others::what(&draft.reach);
            here.iter()
                .any(|s| s.draft.name == draft.name || others::what(&s.draft.reach) == what)
        };
        let home = crate::daemon::home_dir().unwrap_or_default();
        let others = others::shelves(&home, at.root.as_deref())
            .into_iter()
            .flat_map(|shelf| shelf.servers.into_iter().map(move |d| (shelf.program, d)))
            .map(|(program, draft)| others::Found {
                program,
                what: others::what(&draft.reach),
                here: has(&draft),
                name: draft.name,
            })
            .collect();
        let project = at
            .root
            .as_deref()
            .map(|root| others::in_laravel(root, &url))
            .unwrap_or_default()
            .into_iter()
            .filter(|own| !has(&own.draft))
            .collect();
        Ok(Around { others, project })
    })
    .await
}

/// Where a site answers on this computer.
async fn address_of(name: &str) -> Option<String> {
    let site = site_env::find(name).await.ok()?;
    let Ok(Response::Status { report }) = exchange(&Request::Status).await else {
        return None;
    };
    let (_, local) = toolbox::surroundings().await.ok()?;
    Some(security::address(&site.entry, &local.tld, &report))
}

/// Brings here servers of other programs, with what they were given. Returns
/// how many.
#[tauri::command]
pub async fn mcp_import(
    app: AppHandle,
    site: Option<String>,
    chosen: Vec<others::Chosen>,
) -> Result<usize, GuiError> {
    let at = Where::find(site).await?;
    blocking(move || {
        let home = crate::daemon::home_dir().unwrap_or_default();
        let mut count = 0;
        for shelf in others::shelves(&home, at.root.as_deref()) {
            for draft in shelf.servers {
                let wanted = chosen
                    .iter()
                    .any(|c| c.program == shelf.program && c.name == draft.name);
                if !wanted {
                    continue;
                }
                let server = Saved {
                    id: None,
                    draft,
                    free: false,
                    bundle: None,
                };
                match save(&app, at.name(), server) {
                    Ok(_) => count += 1,
                    // Two programs have the same one.
                    Err(e) if e.code == "taken" => {}
                    Err(e) => return Err(e),
                }
            }
        }
        Ok(count)
    })
    .await
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    fn draft(json: &str) -> Draft {
        cipi_mcp_client::read(json).unwrap().remove(0)
    }

    #[test]
    fn secrets_are_taken_out_and_put_back() {
        let mut one = draft(
            r#"{"one":{"url":"https://o.dev/mcp","headers":{"Authorization":"abc","X-Org":"acme"}}}"#,
        );
        let mut secret = Secret::default();
        assert_eq!(hide(&mut one, &mut secret), ["Authorization"]);
        assert!(!serde_json::to_string(&one).unwrap().contains("abc"));
        // Saved again without being written again, it stays.
        assert_eq!(hide(&mut one, &mut secret), ["Authorization"]);
        assert_eq!(secret.values["Authorization"], "Bearer abc");

        let mut book = Book::default();
        book.everywhere.push(Kept {
            state: State::new("1".into()),
            draft: one.clone(),
        });
        let shown = book.list(None).servers.remove(0);
        let values: Vec<String> = ready(&shown, &secret)
            .fields()
            .iter()
            .map(|f| f.value.clone())
            .collect();
        assert!(values.contains(&"Bearer abc".to_owned()) && values.contains(&"acme".to_owned()));

        one.reach.fields_mut().retain(|f| f.name != "Authorization");
        assert!(hide(&mut one, &mut secret).is_empty() && secret.values.is_empty());
    }

    #[test]
    fn what_a_file_leaves_open_is_filled_in() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join(".mcp.json"),
            r#"{"mcpServers":{"db":{"command":"~/bin/db","args":["--url","${DB_URL}","${MODE:-read}"],"env":{"PLAIN":"${DB_URL}"}}}}"#,
        )
        .unwrap();
        let list = Book::default().list(Some(("shop", Some(dir.path()))));
        let secret = Secret {
            values: BTreeMap::from([("DB_URL".to_owned(), "mysql://x".to_owned())]),
            pass: None,
        };
        let Reach::Command { command, args, env } = ready(&list.servers[0], &secret) else {
            unreachable!()
        };
        assert!(command.ends_with("/bin/db") && !command.starts_with('~'));
        assert_eq!(args, ["--url", "mysql://x", "read"]);
        assert!(env[0].secret && env[0].value == "mysql://x");
    }

    #[test]
    fn secrets_of_a_file_are_of_one_site() {
        assert_eq!(place(Some("shop"), "file:db"), "file:shop:db");
        assert_eq!(place(Some("shop"), "x1"), "x1");
    }
}
