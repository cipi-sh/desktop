//! The API client: requests the user writes, the collections they are kept in
//! and what is secret in them.
//!
//! The collections are a file of the interface's own making, which this side
//! does not look into. The secrets come apart from it and go to the secret
//! store of the computer, all in one entry: each would be a prompt of its own.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};

use base64::Engine as _;
use cipi_checks::{Ask, Exchange};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};
use tokio::sync::oneshot;

use super::{assistants, blocking, toolbox, Areas};
use crate::error::GuiError;

const FILE: &str = "api.json";
const SERVICE: &str = "sh.cipi.desktop.api";
const ACCOUNT: &str = "secrets";
/// The most of a file that is read as text.
const MAX_TEXT: u64 = 32 * 1024 * 1024;

static WAITING: LazyLock<Mutex<HashMap<String, oneshot::Sender<()>>>> =
    LazyLock::new(Mutex::default);

fn waiting() -> MutexGuard<'static, HashMap<String, oneshot::Sender<()>>> {
    WAITING.lock().unwrap_or_else(PoisonError::into_inner)
}

fn err(code: &str, message: &str) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.to_owned(),
    }
}

/// Makes a request. `id` names it for [`api_stop`].
#[tauri::command]
pub async fn api_send(id: String, ask: Ask) -> Result<Exchange, GuiError> {
    let (stop, stopped) = oneshot::channel();
    waiting().insert(id.clone(), stop);
    let answer = async {
        let (proxy, local) = toolbox::surroundings().await?;
        Ok(cipi_checks::ask(&ask, &proxy, Some(&local)).await?)
    };
    let out = tokio::select! {
        out = answer => out,
        _ = stopped => Err(err("stopped", "Stopped.")),
    };
    waiting().remove(&id);
    out
}

/// Stops waiting for an answer. What was sent is sent.
#[tauri::command]
pub fn api_stop(id: String) {
    if let Some(stop) = waiting().remove(&id) {
        let _ = stop.send(());
    }
}

/// What was kept the last time.
#[derive(Debug, Default, Serialize)]
pub struct Kept {
    /// The collections. Null the first time.
    workspace: Value,
    /// Their secrets, by the name the interface gave them.
    secrets: HashMap<String, String>,
    /// The secrets could not be read, and why.
    locked: Option<String>,
}

fn read(folder: &Path) -> Result<Value, GuiError> {
    match std::fs::read(folder.join(FILE)) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| {
            err(
                "damaged",
                "The file of the collections cannot be read. It is api.json, in the folder of the app.",
            )
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Value::Null),
        Err(e) => Err(GuiError::internal(e.to_string())),
    }
}

/// Reads the collections, and their secrets when there are any: with none, the
/// system is not asked for anything.
#[tauri::command]
pub async fn api_load(app: AppHandle) -> Result<Kept, GuiError> {
    blocking(move || {
        let areas = app.state::<Areas>();
        let workspace = read(areas.folder())?;
        if workspace.get("has_secrets").and_then(Value::as_bool) != Some(true) {
            return Ok(Kept {
                workspace,
                ..Kept::default()
            });
        }
        let (secrets, locked) = match areas.secrets().get(SERVICE, ACCOUNT) {
            Ok(Some(text)) => (serde_json::from_str(&text).unwrap_or_default(), None),
            Ok(None) => (HashMap::new(), None),
            Err(e) => (HashMap::new(), Some(e.to_string())),
        };
        Ok(Kept {
            workspace,
            secrets,
            locked,
        })
    })
    .await
}

/// Keeps the collections. `secrets` is null when they are as they were.
#[tauri::command]
pub async fn api_save(
    app: AppHandle,
    workspace: Value,
    secrets: Option<HashMap<String, String>>,
) -> Result<(), GuiError> {
    blocking(move || {
        let areas = app.state::<Areas>();
        if let Some(secrets) = secrets {
            let store = areas.secrets();
            let done = if secrets.is_empty() {
                store.delete(SERVICE, ACCOUNT)
            } else {
                let text = serde_json::to_string(&secrets)
                    .map_err(|e| GuiError::internal(e.to_string()))?;
                store.set(SERVICE, ACCOUNT, &text)
            };
            done.map_err(|e| GuiError::internal(e.to_string()))?;
        }
        let json = serde_json::to_vec(&workspace).map_err(|e| GuiError::internal(e.to_string()))?;
        assistants::put(&areas.folder().join(FILE), &json)
    })
    .await
}

/// A file the user chose, as text.
#[tauri::command]
pub async fn api_read_file(path: PathBuf) -> Result<String, GuiError> {
    blocking(move || {
        let trouble = |e: std::io::Error| err("unreadable", &format!("It cannot be read: {e}"));
        if std::fs::metadata(&path).map_err(trouble)?.len() > MAX_TEXT {
            return Err(err("too_large", "It is over 32 MB."));
        }
        let bytes = std::fs::read(&path).map_err(trouble)?;
        String::from_utf8(bytes).map_err(|_| err("unreadable", "It is not a text file."))
    })
    .await
}

/// Writes a file where the user chose: its text, or what `base64` holds.
#[tauri::command]
pub async fn api_write_file(path: PathBuf, text: String, base64: bool) -> Result<(), GuiError> {
    blocking(move || {
        let bytes = if base64 {
            base64::engine::general_purpose::STANDARD
                .decode(text)
                .map_err(|e| GuiError::internal(e.to_string()))?
        } else {
            text.into_bytes()
        };
        std::fs::write(&path, bytes)
            .map_err(|e| err("unwritable", &format!("It cannot be written: {e}")))
    })
    .await
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stops_waiting_for_an_answer() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let asked = tokio::spawn(api_send(
            "one".to_owned(),
            Ask {
                url,
                ..Ask::default()
            },
        ));
        let (_socket, _) = listener.accept().await.unwrap();
        api_stop("one".to_owned());
        assert_eq!(asked.await.unwrap().unwrap_err().code, "stopped");
        assert!(waiting().is_empty());
    }

    #[test]
    fn a_damaged_file_is_not_taken_for_an_empty_one() {
        let folder = tempfile::tempdir().unwrap();
        assert_eq!(read(folder.path()).unwrap(), Value::Null);
        std::fs::write(folder.path().join(FILE), "{").unwrap();
        assert_eq!(read(folder.path()).unwrap_err().code, "damaged");
    }

    #[tokio::test]
    async fn a_file_is_written_from_base64() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("a.bin");
        api_write_file(path.clone(), "AAEC".to_owned(), true)
            .await
            .unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), [0, 1, 2]);
        assert_eq!(api_read_file(path).await.unwrap(), "\u{0}\u{1}\u{2}");
    }
}
