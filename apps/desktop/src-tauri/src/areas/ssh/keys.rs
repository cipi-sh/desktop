//! The user's own keys: made, read and installed here, so that the private
//! part goes from the library into the vault without passing by the webview.

use cipi_ssh::{
    agent_keys, generate_key, import_key, install_public_key, keys_of_user, read_key_file,
    AgentKey, Installed, KeyKind, KeyPair, LocalKey, Secret,
};
use cipi_vault::{Id, ItemData, ItemDraft, SshKey};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use super::super::{blocking, now, Areas};
use super::{dial, Event, Source};
use crate::error::GuiError;

/// What is asked about a key that is made or imported.
#[derive(Deserialize)]
pub struct KeyDraft {
    name: String,
    project_id: Option<Id>,
    passphrase: String,
}

fn save(app: &AppHandle, draft: KeyDraft, key: &KeyPair) -> Result<Id, GuiError> {
    let item = ItemDraft {
        id: None,
        project_id: draft.project_id,
        folder: String::new(),
        name: draft.name,
        favorite: false,
        tags: Vec::new(),
        notes: cipi_vault::Secret::default(),
        data: ItemData::SshKey(SshKey {
            private_key: key.private_key.expose().into(),
            passphrase: draft.passphrase.into(),
            public_key: key.public_key.clone(),
            fingerprint: key.fingerprint.clone(),
            algorithm: key.algorithm.clone(),
        }),
    };
    app.state::<Areas>()
        .change_vault(app, |v| v.update(|data| data.save_item(item, now())))
}

/// Makes a key and saves it in the vault. RSA takes a few seconds.
#[tauri::command]
pub async fn ssh_generate_key(
    app: AppHandle,
    kind: KeyKind,
    draft: KeyDraft,
) -> Result<Id, GuiError> {
    blocking(move || {
        let passphrase = Secret::from(draft.passphrase.as_str());
        let key = generate_key(kind, &draft.name, &passphrase)?;
        save(&app, draft, &key)
    })
    .await
}

/// Where a key to import is.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum KeyText {
    /// Pasted.
    Text { text: String },
    /// A file on this computer.
    File { path: String },
}

/// Reads a key and saves it in the vault. The code `key_passphrase` says that
/// it needs its passphrase, or got the wrong one.
#[tauri::command]
pub async fn ssh_import_key(
    app: AppHandle,
    source: KeyText,
    draft: KeyDraft,
) -> Result<Id, GuiError> {
    blocking(move || {
        let text = match source {
            KeyText::Text { text } => Secret::from(text),
            KeyText::File { path } => read_key_file(&path)?,
        };
        let key = import_key(text.expose(), &Secret::from(draft.passphrase.as_str()))?;
        save(&app, draft, &key)
    })
    .await
}

/// Lets a key of the vault sign in to a server, reached in its own way.
#[tauri::command]
pub async fn ssh_install_key(
    app: AppHandle,
    key_id: Id,
    source: Source,
    attempt: String,
    events: Channel<Event>,
) -> Result<Installed, GuiError> {
    let public_key = blocking({
        let app = app.clone();
        move || {
            let data = app
                .state::<Areas>()
                .with_vault(|v| Ok(v.data()?.item(&key_id)?.data.clone()))?;
            match data {
                ItemData::SshKey(key) => Ok(key.public_key),
                _ => Err(GuiError::internal("that item is not an SSH key")),
            }
        }
    })
    .await?;
    let (connection, _) = dial(&app, source, &attempt, &events).await?;
    let installed = install_public_key(&connection, &public_key).await;
    connection.close().await;
    Ok(installed?)
}

/// What this computer has to sign in with.
#[derive(Debug, Serialize)]
pub struct WaysIn {
    /// The keys of the running agent; `null` when there is none.
    agent: Option<Vec<AgentKey>>,
    /// The private keys in `~/.ssh`.
    files: Vec<LocalKey>,
}

#[tauri::command]
pub async fn ssh_ways_in() -> Result<WaysIn, GuiError> {
    let files = blocking(|| Ok(keys_of_user())).await?;
    Ok(WaysIn {
        agent: agent_keys().await.ok(),
        files,
    })
}
