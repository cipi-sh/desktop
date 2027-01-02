//! The browsers that fill in the passwords of the vault. The extension talks to
//! [`host`], which the browser starts, and that one to this, over a socket only
//! this user opens. `cipi-browser` decides what may be told.

use std::collections::HashMap;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use cipi_browser::ask::{self, Typed};
use cipi_browser::browsers::{self, Browser, Computer, Family};
use cipi_browser::pair::{self, Kept};
use cipi_browser::place::Place;
use cipi_browser::{host, wire};
use cipi_platform::{ActivePaths, Paths, PlatformDirs};
use cipi_vault::{Id, VaultStatus};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Listener, Manager};

use super::guard::Guard;
use crate::areas::{blocking, now, Areas};
use crate::error::GuiError;

/// Sent to every window when a browser asks to be let in, was, or was not.
const CHANGED: &str = "browsers-changed";

/// The folder of the extension, as the user sees it when they choose it.
const FOLDER: &str = "Cipi Passwords";

/// A file of the extension.
macro_rules! file {
    ($name:literal) => {
        (
            $name,
            include_bytes!(concat!("../../../../../browser/", $name)) as &[u8],
        )
    };
}
/// The extension, as it is in the app. A browser takes it from a folder.
const EXTENSION: &[(&str, &[u8])] = &[
    ("LICENSE", include_bytes!("../../../../../../LICENSE")),
    file!("manifest.json"),
    file!("background.js"),
    file!("content.js"),
    file!("popup.css"),
    file!("popup.html"),
    file!("popup.js"),
    file!("icons/off-16.png"),
    file!("icons/off-32.png"),
    file!("icons/on-16.png"),
    file!("icons/on-32.png"),
    file!("icons/on-48.png"),
    file!("icons/on-128.png"),
];

fn dirs() -> Result<PlatformDirs, GuiError> {
    ActivePaths::new()
        .resolve()
        .map_err(|e| GuiError::internal(e.to_string()))
}

fn socket_in(dirs: &PlatformDirs) -> PathBuf {
    dirs.runtime.join("browser.sock")
}

/// Runs as the program a browser starts, if it did. `true` when this process is
/// done. Nothing of the app is up at this point: no window, no icon.
pub fn ran_as_host() -> bool {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if !host::asked_for(&args) {
        return false;
    }
    if let Ok(dirs) = dirs() {
        let _ = host::run(io::stdin(), io::stdout(), &socket_in(&dirs), open_app);
    }
    true
}

/// Opens Cipi as the user would: on a Mac, the app around this program.
fn open_app() {
    let Ok(program) = app_program() else { return };
    let bundle = program
        .ancestors()
        .find(|p| p.extension().is_some_and(|e| e == "app"));
    let mut open = match bundle {
        Some(bundle) => {
            let mut open = std::process::Command::new("/usr/bin/open");
            open.arg(bundle);
            open
        }
        None => std::process::Command::new(&program),
    };
    // What this one reads and writes is of the browser.
    let _ = open
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}

/// An `AppImage` is somewhere else at every start: its own file stays.
fn app_program() -> io::Result<PathBuf> {
    match std::env::var_os("APPIMAGE") {
        Some(path) => Ok(path.into()),
        None => std::env::current_exe(),
    }
}

/// A browser that waits for the user to decide.
struct Waiting {
    name: String,
    number: String,
    line: u64,
}

/// The browsers and what goes on with them, managed by Tauri.
pub struct Link {
    file: PathBuf,
    kept: Mutex<Kept>,
    waiting: Mutex<Option<Waiting>>,
    /// Those connected now: to tell them that something changed.
    lines: Mutex<HashMap<u64, Arc<Mutex<UnixStream>>>>,
    next: AtomicU64,
    listening: Mutex<bool>,
}

fn held<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Link {
    fn say(&self, line: u64, what: &Value) {
        let to = held(&self.lines).get(&line).map(Arc::clone);
        if let Some(to) = to {
            if wire::write(&mut *held(&to), what.to_string().as_bytes()).is_err() {
                held(&self.lines).remove(&line);
            }
        }
    }

    fn say_all(&self, what: &Value) {
        let lines: Vec<u64> = held(&self.lines).keys().copied().collect();
        for line in lines {
            self.say(line, what);
        }
    }

    fn hang_up(&self) {
        for (_, line) in held(&self.lines).drain() {
            let _ = held(&line).shutdown(std::net::Shutdown::Both);
        }
    }

    fn write(&self) -> Result<(), GuiError> {
        held(&self.kept)
            .write(&self.file)
            .map_err(|e| GuiError::internal(format!("The browsers could not be saved: {e}")))
    }
}

/// Starts listening if the user wants it.
pub fn start(app: &AppHandle) {
    let file = app.state::<Areas>().folder().join("browsers.json");
    let kept = Kept::read(&file);
    let on = kept.on;
    app.manage(Link {
        file,
        kept: Mutex::new(kept),
        waiting: Mutex::new(None),
        lines: Mutex::default(),
        next: AtomicU64::new(1),
        listening: Mutex::new(false),
    });
    let handle = app.clone();
    app.listen_any(crate::areas::VAULT_CHANGED, move |_| {
        let app = handle.clone();
        std::thread::spawn(move || app.state::<Link>().say_all(&json!({ "event": "changed" })));
    });
    if on {
        let app = app.clone();
        std::thread::spawn(move || {
            if let Err(e) = prepare().and_then(|()| listen(&app)) {
                tracing::warn!("the browsers cannot reach the passwords: {}", e.message);
            }
        });
    }
}

/// Takes the socket away: what connects to it finds nobody.
pub fn stop() {
    if let Ok(dirs) = dirs() {
        let _ = std::fs::remove_file(socket_in(&dirs));
    }
}

fn home() -> Result<PathBuf, GuiError> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or_else(|| GuiError::internal("the home folder is not known"))
}

fn folder_of(dirs: &PlatformDirs) -> PathBuf {
    dirs.data.join("browser")
}

/// Writes the extension and what the browsers start, and tells them about it.
fn prepare() -> Result<(), GuiError> {
    let failed = |e: io::Error| GuiError::internal(format!("The browsers were not told: {e}"));
    let dirs = dirs()?;
    let folder = folder_of(&dirs);
    let extension = folder.join(FOLDER);
    for (name, text) in EXTENSION {
        let path = extension.join(name);
        if std::fs::read(&path).is_ok_and(|old| old == *text) {
            continue;
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(failed)?;
        }
        std::fs::write(&path, text).map_err(failed)?;
    }
    let starter = folder.join("cipi");
    browsers::write_starter(&starter, &app_program().map_err(failed)?).map_err(failed)?;
    for (browser, done) in Computer::this(home()?).tell(Some(&starter)) {
        if let Err(e) = done {
            tracing::warn!("{} was not told about the passwords: {e}", browser.name);
        }
    }
    Ok(())
}

fn listen(app: &AppHandle) -> Result<(), GuiError> {
    let link = app.state::<Link>();
    let mut listening = held(&link.listening);
    if *listening {
        return Ok(());
    }
    let failed = |e: io::Error| GuiError::internal(format!("The browsers cannot be heard: {e}"));
    let dirs = dirs()?;
    // The daemon has made this folder already, for this user alone.
    std::fs::create_dir_all(&dirs.runtime).map_err(failed)?;
    let socket = socket_in(&dirs);
    let _ = std::fs::remove_file(&socket);
    let listener = UnixListener::bind(&socket).map_err(failed)?;
    std::fs::set_permissions(&socket, std::fs::Permissions::from_mode(0o600)).map_err(failed)?;
    *listening = true;
    drop(listening);
    let app = app.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else { break };
            if !held(&app.state::<Link>().kept).on {
                continue;
            }
            let app = app.clone();
            std::thread::spawn(move || serve(&app, stream));
        }
        *held(&app.state::<Link>().listening) = false;
    });
    Ok(())
}

fn serve(app: &AppHandle, mut stream: UnixStream) {
    let link = app.state::<Link>();
    let Ok(out) = stream.try_clone() else { return };
    let line = link.next.fetch_add(1, Ordering::Relaxed);
    held(&link.lines).insert(line, Arc::new(Mutex::new(out)));
    while let Ok(Some(text)) = wire::read(&mut stream) {
        let Ok(asked) = serde_json::from_slice::<Value>(&text) else {
            break;
        };
        let id = asked.get("id").cloned().unwrap_or_default();
        let mut said = read(asked)
            .and_then(|a| answer(app, line, a))
            .unwrap_or_else(|e| json!({ "error": e.code, "message": e.message }));
        if let Some(said) = said.as_object_mut() {
            said.insert("id".to_owned(), id);
        }
        link.say(line, &said);
    }
    held(&link.lines).remove(&line);
    let mut waiting = held(&link.waiting);
    if waiting.as_ref().is_some_and(|w| w.line == line) {
        *waiting = None;
        let _ = app.emit(CHANGED, ());
    }
}

/// What an extension asks.
#[derive(Deserialize)]
struct Asked {
    /// What the user gave this browser when they let it in.
    #[serde(default)]
    key: String,
    #[serde(flatten)]
    what: What,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum What {
    /// May I?
    Hello {
        name: String,
    },
    /// Is the vault open?
    State,
    Find {
        page: String,
    },
    Search {
        text: String,
        page: String,
    },
    Fill {
        item: Id,
        page: String,
    },
    Also {
        item: Id,
        page: String,
    },
    Copy {
        item: Id,
        field: Copied,
    },
    Weigh {
        page: String,
        typed: Typed,
    },
    Save {
        page: String,
        typed: Typed,
    },
    Make,
    /// Shows Cipi: to unlock the vault, or on an item.
    Show {
        item: Option<Id>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Copied {
    Username,
    Password,
    Code,
}

/// An extension newer than Cipi can ask what this one does not know.
fn read(asked: Value) -> Result<Asked, GuiError> {
    serde_json::from_value(asked)
        .map_err(|_| refused("unknown", "This version of Cipi cannot do that."))
}

fn refused(code: &str, message: &str) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.to_owned(),
    }
}

fn place(page: &str) -> Result<Place, GuiError> {
    Place::read(page)
        .filter(|place| place.secure.is_some())
        .ok_or_else(|| refused("invalid", "This page has no passwords."))
}

/// `https://shop.test`, of a page of it.
fn origin(page: &str) -> String {
    page.splitn(4, '/').take(3).collect::<Vec<_>>().join("/")
}

/// A browser that is not known asks to be let in. The user sees the same number
/// on both sides, and decides in Cipi.
fn hello(app: &AppHandle, line: u64, name: &str) -> Value {
    let link = app.state::<Link>();
    let number = pair::number();
    let before = held(&link.waiting).replace(Waiting {
        name: name.chars().filter(|c| !c.is_control()).take(40).collect(),
        number: number.clone(),
        line,
    });
    if let Some(before) = before.filter(|b| b.line != line) {
        link.say(before.line, &json!({ "event": "refused" }));
    }
    let _ = app.emit(CHANGED, ());
    show(app, None);
    json!({ "number": number })
}

fn answer(app: &AppHandle, line: u64, asked: Asked) -> Result<Value, GuiError> {
    let link = app.state::<Link>();
    if !matches!(asked.what, What::Hello { .. }) {
        let mut kept = held(&link.kept);
        let Some(id) = kept.holder(&asked.key).map(|pair| pair.id.clone()) else {
            return Err(refused("stranger", "Cipi does not know this browser."));
        };
        if kept.used(&id, now()) {
            let _ = kept.write(&link.file);
        }
    }
    let areas = app.state::<Areas>();
    let used = || app.state::<Guard>().used();
    match asked.what {
        What::Hello { name } => Ok(hello(app, line, &name)),
        What::State => {
            let open = areas.with_vault(|v| Ok(matches!(v.status(), VaultStatus::Open { .. })))?;
            Ok(json!({ "open": open }))
        }
        What::Find { page } => {
            let page = place(&page)?;
            let found = areas.with_vault(|v| Ok(ask::find(v.data()?, &page)))?;
            Ok(json!({ "items": found }))
        }
        What::Search { text, page } => {
            let page = place(&page).ok();
            used();
            let found = areas.with_vault(|v| Ok(ask::search(v.data()?, &text, page.as_ref())))?;
            Ok(json!({ "items": found }))
        }
        What::Fill { item, page } => {
            let page = place(&page)?;
            let filling = areas.with_vault(|v| ask::fill(v.data()?, &item, &page, now()))?;
            used();
            super::note_use(app, &item);
            to_json(&filling)
        }
        What::Also { item, page } => {
            place(&page)?;
            let url = origin(&page);
            areas.change_vault(app, |v| {
                v.update(|data| ask::also(data, &item, &url, now()))
            })?;
            used();
            Ok(json!({}))
        }
        What::Copy { item, field } => {
            let text = areas.with_vault(|v| {
                let item = v.data()?.item(&item)?;
                let key = match field {
                    Copied::Username => "username",
                    Copied::Password => "password",
                    Copied::Code => return Ok(Ok(item.code(0)?.at(now()))),
                };
                Ok(Err(item.field(key)))
            })?;
            let seconds = super::clear_after(app)?;
            match text {
                Ok(code) => super::clipboard::copy_secret(app, &code.code, seconds)?,
                Err(Some(value)) if value.secret => {
                    super::clipboard::copy_secret(app, value.text.expose(), seconds)?;
                }
                Err(Some(value)) => app
                    .state::<super::clipboard::Copier>()
                    .copy(value.text.expose())?,
                Err(None) => return Err(refused("not_found", "There is nothing to copy.")),
            }
            used();
            super::note_use(app, &item);
            Ok(json!({ "seconds": seconds }))
        }
        What::Weigh { page, typed } => {
            let page = place(&page)?;
            let weighed = areas.with_vault(|v| Ok(ask::weigh(v.data()?, &page, &typed)))?;
            to_json(&weighed)
        }
        What::Save { page, typed } => {
            let (at, url) = (place(&page)?, origin(&page));
            let item = areas.change_vault(app, |v| {
                v.update(|data| ask::save(data, &at, &url, typed, now()))
            })?;
            used();
            Ok(json!({ "item": item }))
        }
        What::Make => Ok(json!({ "password": ask::make()? })),
        What::Show { item } => {
            show(app, Some(item.as_deref()));
            Ok(json!({}))
        }
    }
}

fn to_json(what: &impl Serialize) -> Result<Value, GuiError> {
    serde_json::to_value(what).map_err(|e| GuiError::internal(e.to_string()))
}

/// Brings Cipi in front, on Passwords when asked to.
fn show(app: &AppHandle, passwords: Option<Option<&str>>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || crate::show_main(&handle));
    if let Some(item) = passwords {
        let path = match item {
            Some(id) if id.chars().all(|c| c.is_ascii_hexdigit()) => {
                format!("/vault/passwords?item={id}")
            }
            _ => "/vault/passwords".to_owned(),
        };
        let _ = app.emit("navigate", path);
    }
}

// ── for the UI ──

/// What the page of the browsers shows.
#[derive(Serialize)]
pub struct View {
    on: bool,
    browsers: Vec<Browser>,
    pairs: Vec<Shown>,
    waiting: Option<Asking>,
    /// The folder of the extension.
    folder: String,
}

#[derive(Serialize)]
struct Shown {
    id: String,
    name: String,
    since: u64,
    used: u64,
}

#[derive(Serialize)]
struct Asking {
    name: String,
    number: String,
}

fn view(app: &AppHandle) -> Result<View, GuiError> {
    let link = app.state::<Link>();
    let kept = held(&link.kept).clone();
    if kept.on {
        // A browser can have come after Cipi.
        if let Err(e) = prepare() {
            tracing::warn!("{}", e.message);
        }
    }
    let waiting = held(&link.waiting).as_ref().map(|w| Asking {
        name: w.name.clone(),
        number: w.number.clone(),
    });
    Ok(View {
        on: kept.on,
        browsers: Computer::this(home()?).browsers(),
        pairs: kept
            .pairs
            .iter()
            .map(|p| Shown {
                id: p.id.clone(),
                name: p.name.clone(),
                since: p.since,
                used: p.used,
            })
            .collect(),
        waiting,
        folder: folder_of(&dirs()?).join(FOLDER).display().to_string(),
    })
}

#[tauri::command]
pub async fn browsers_view(app: AppHandle) -> Result<View, GuiError> {
    blocking(move || view(&app)).await
}

/// Lets the browsers ask, or stops listening to all of them.
#[tauri::command]
pub async fn browsers_turn(app: AppHandle, on: bool) -> Result<View, GuiError> {
    blocking(move || {
        let link = app.state::<Link>();
        if on {
            prepare()?;
            listen(&app)?;
        }
        held(&link.kept).on = on;
        link.write()?;
        if !on {
            link.say_all(&json!({ "event": "closed" }));
            link.hang_up();
            Computer::this(home()?).tell(None);
        }
        let _ = app.emit(CHANGED, ());
        view(&app)
    })
    .await
}

/// Lets in the browser that waits, or does not. `number` is the one the user
/// saw: another may have asked in the meantime.
#[tauri::command]
pub async fn browsers_decide(
    app: AppHandle,
    number: String,
    allow: bool,
) -> Result<View, GuiError> {
    blocking(move || {
        let link = app.state::<Link>();
        let waiting = held(&link.waiting).take_if(|w| w.number == number);
        if let Some(waiting) = waiting {
            if allow {
                let key = held(&link.kept).admit(&waiting.name, now());
                link.write()?;
                link.say(waiting.line, &json!({ "event": "let_in", "key": key }));
            } else {
                link.say(waiting.line, &json!({ "event": "refused" }));
            }
        }
        let _ = app.emit(CHANGED, ());
        view(&app)
    })
    .await
}

/// Shuts a browser out: it has to ask again.
#[tauri::command]
pub async fn browsers_remove(app: AppHandle, id: String) -> Result<View, GuiError> {
    blocking(move || {
        let link = app.state::<Link>();
        held(&link.kept).remove(&id);
        link.write()?;
        link.say_all(&json!({ "event": "changed" }));
        let _ = app.emit(CHANGED, ());
        view(&app)
    })
    .await
}

/// Opens the page of a browser where extensions are added.
#[tauri::command]
pub async fn browsers_open(id: String) -> Result<(), GuiError> {
    blocking(move || {
        let browser = Computer::this(home()?)
            .browsers()
            .into_iter()
            .find(|b| b.id == id)
            .ok_or_else(|| refused("not_found", "This browser is not here any more."))?;
        open_page(&browser.program, browser.page, browser.family)
            .map_err(|e| GuiError::internal(format!("{} did not open: {e}", browser.name)))
    })
    .await
}

fn open_page(program: &Path, page: &str, family: Family) -> io::Result<()> {
    let mut open = if cfg!(target_os = "macos") {
        let mut open = std::process::Command::new("/usr/bin/open");
        open.arg("-a").arg(program);
        // Firefox takes no page of its own from outside.
        if family == Family::Chrome {
            open.arg(page);
        }
        open
    } else {
        let mut open = std::process::Command::new(program);
        if family == Family::Chrome {
            open.arg(page);
        }
        open
    };
    open.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map(|_| ())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn what_an_extension_asks_is_read() {
        for text in [
            r#"{"id":1,"op":"hello","key":"","name":"Chrome"}"#,
            r#"{"id":2,"op":"state","key":"k"}"#,
            r#"{"id":3,"op":"make","key":"k"}"#,
            r#"{"id":4,"op":"show","key":"k"}"#,
            r#"{"id":5,"op":"show","key":"k","item":null}"#,
            r#"{"id":6,"op":"copy","key":"k","item":"a","field":"code"}"#,
            r#"{"id":7,"op":"weigh","key":"k","page":"https://a.test","typed":{"username":"a","password":"b"}}"#,
            r#"{"id":8,"op":"save","key":"k","page":"https://a.test","typed":{"username":"a","password":"b","item":null}}"#,
            r#"{"id":9,"op":"save","key":"k","page":"https://a.test","typed":{"username":"a","password":"b","item":"c"}}"#,
        ] {
            assert!(read(text.parse().unwrap()).is_ok(), "{text}");
        }
        let newer = read(json!({ "id": 1, "op": "all", "key": "k" }));
        assert_eq!(newer.err().unwrap().code, "unknown");
    }

    /// A file that is missing leaves the browser without an extension, and with
    /// another key it is a stranger to the program it starts.
    #[test]
    fn the_extension_is_whole_and_known() {
        use base64::Engine as _;
        use sha2::{Digest as _, Sha256};

        let file = |name: &str| EXTENSION.iter().find(|(n, _)| *n == name).map(|(_, t)| *t);
        let manifest: Value = serde_json::from_slice(file("manifest.json").unwrap()).unwrap();
        let text = manifest.to_string();
        let named = text.split('"').filter(|word| {
            Path::new(word)
                .extension()
                .is_some_and(|e| ["js", "html", "png"].iter().any(|one| e == *one))
        });
        for name in named {
            assert!(file(name).is_some(), "{name} is not in the app");
        }
        let window = std::str::from_utf8(file("popup.html").unwrap()).unwrap();
        for name in ["popup.css", "popup.js"] {
            assert!(window.contains(name) && file(name).is_some());
        }

        let key = manifest.get("key").and_then(Value::as_str).unwrap();
        let key = base64::engine::general_purpose::STANDARD
            .decode(key)
            .unwrap();
        let id: String = Sha256::digest(key)
            .iter()
            .take(16)
            .flat_map(|byte| [byte >> 4, byte & 15])
            .map(|half| char::from(b'a' + half))
            .collect();
        assert!(browsers::CHROME_IDS.contains(&id.as_str()), "{id}");
        let firefox = manifest.pointer("/browser_specific_settings/gecko/id");
        assert_eq!(firefox.unwrap(), browsers::FIREFOX_ID);
    }
}
