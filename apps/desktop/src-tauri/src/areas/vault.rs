//! The vault for the UI: its lock, its lists and its items.

use cipi_secrets::StoreKind;
use cipi_vault::{
    Engine, Environment, Id, Item, ItemData, ItemDraft, Project, VaultData, VaultError, VaultStatus,
};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::{blocking, now, Areas};
use crate::error::GuiError;

/// The vault's lock and where its key is.
#[derive(Debug, Serialize)]
pub struct Status {
    #[serde(flatten)]
    vault: VaultStatus,
    /// `keychain`, `secret_service`, `file` or `memory`.
    key_store: &'static str,
}

fn status(areas: &Areas) -> Result<Status, GuiError> {
    let vault = areas.with_vault(|v| Ok(v.status()))?;
    let key_store = match areas.secrets().kind() {
        StoreKind::Keychain => "keychain",
        StoreKind::SecretService => "secret_service",
        StoreKind::File => "file",
        StoreKind::Memory => "memory",
    };
    Ok(Status { vault, key_store })
}

#[tauri::command]
pub async fn vault_status(app: AppHandle) -> Result<Status, GuiError> {
    blocking(move || status(&app.state::<Areas>())).await
}

#[tauri::command]
pub async fn vault_unlock(app: AppHandle, password: String) -> Result<Status, GuiError> {
    blocking(move || {
        let areas = app.state::<Areas>();
        areas.change_vault(&app, |v| v.unlock(&password))?;
        status(&areas)
    })
    .await
}

#[tauri::command]
pub async fn vault_lock(app: AppHandle) -> Result<Status, GuiError> {
    blocking(move || {
        let areas = app.state::<Areas>();
        areas.change_vault(&app, cipi_vault::Vault::lock)?;
        status(&areas)
    })
    .await
}

/// Sets, changes or (with `password: null`) removes the master password. The
/// current one is asked for again, so an unattended open app cannot have its
/// password changed by a passer-by.
#[tauri::command]
pub async fn vault_set_password(
    app: AppHandle,
    current: Option<String>,
    password: Option<String>,
) -> Result<Status, GuiError> {
    blocking(move || {
        let areas = app.state::<Areas>();
        areas.change_vault(&app, |v| {
            v.check_password(current.as_deref().unwrap_or_default())?;
            v.set_password(password.as_deref())
        })?;
        status(&areas)
    })
    .await
}

/// Replaces a vault nobody can open with an empty one. Returns where the old
/// file was kept.
#[tauri::command]
pub async fn vault_start_over(app: AppHandle) -> Result<Option<String>, GuiError> {
    blocking(move || {
        let kept = app
            .state::<Areas>()
            .change_vault(&app, |v| v.start_over(now()))?;
        Ok(kept.map(|p| p.display().to_string()))
    })
    .await
}

/// An item as lists show it: nothing in it is secret.
#[derive(Debug, Serialize)]
pub struct Summary {
    id: Id,
    kind: &'static str,
    name: String,
    /// The second line: a username, a host, a database.
    detail: String,
    project_id: Option<Id>,
    folder: String,
    favorite: bool,
    tags: Vec<String>,
    environment: Environment,
    created_at: u64,
    updated_at: u64,
    last_used_at: Option<u64>,
    trashed_at: Option<u64>,
    /// The first address of a login, for its icon and "open".
    url: Option<String>,
    has_totp: bool,
    /// The engine of a database.
    engine: Option<Engine>,
}

/// `user@host:port`, leaving out what is empty or the default.
fn address(username: &str, host: &str, port: u16, default_port: Option<u16>) -> String {
    let user = if username.is_empty() {
        String::new()
    } else {
        format!("{username}@")
    };
    if port == 0 || Some(port) == default_port {
        format!("{user}{host}")
    } else {
        format!("{user}{host}:{port}")
    }
}

impl From<&Item> for Summary {
    fn from(item: &Item) -> Self {
        let (detail, environment) = match &item.data {
            ItemData::Login(login) => (login.username.clone(), Environment::None),
            ItemData::Token(token) => (token.url.clone(), Environment::None),
            ItemData::Note => (String::new(), Environment::None),
            ItemData::Ssh(ssh) => (
                address(&ssh.username, &ssh.host, ssh.port, Some(22)),
                ssh.environment,
            ),
            ItemData::SshKey(key) => (key.fingerprint.clone(), Environment::None),
            ItemData::Database(db) if db.engine == Engine::Sqlite => {
                (db.path.clone(), db.environment)
            }
            ItemData::Database(db) => (
                address(&db.username, &db.host, db.port, db.engine.default_port()),
                db.environment,
            ),
        };
        let login = match &item.data {
            ItemData::Login(login) => Some(login),
            _ => None,
        };
        Self {
            id: item.id.clone(),
            kind: item.data.kind(),
            name: item.name.clone(),
            detail,
            project_id: item.project_id.clone(),
            folder: item.folder.clone(),
            favorite: item.favorite,
            tags: item.tags.clone(),
            environment,
            created_at: item.created_at,
            updated_at: item.updated_at,
            last_used_at: item.last_used_at,
            trashed_at: item.trashed_at,
            url: login.and_then(|l| l.urls.first().cloned()),
            has_totp: login.is_some_and(|l| !l.totp.is_empty()),
            engine: match &item.data {
                ItemData::Database(db) => Some(db.engine),
                _ => None,
            },
        }
    }
}

/// The projects and every item, trashed ones included, without secrets.
#[derive(Debug, Serialize)]
pub struct Contents {
    projects: Vec<Project>,
    items: Vec<Summary>,
}

#[tauri::command]
pub async fn vault_contents(app: AppHandle) -> Result<Contents, GuiError> {
    blocking(move || {
        app.state::<Areas>().with_vault(|v| {
            let data = v.data()?;
            Ok(Contents {
                projects: data.projects.clone(),
                items: data.items.iter().map(Summary::from).collect(),
            })
        })
    })
    .await
}

/// One item with its secrets, for its editor.
#[tauri::command]
pub async fn vault_item(app: AppHandle, id: Id) -> Result<Item, GuiError> {
    blocking(move || {
        app.state::<Areas>()
            .with_vault(|v| v.data()?.item(&id).cloned())
    })
    .await
}

#[tauri::command]
pub async fn vault_save_item(app: AppHandle, draft: ItemDraft) -> Result<Id, GuiError> {
    change(app, move |data| data.save_item(draft, now())).await
}

#[tauri::command]
pub async fn vault_duplicate_item(app: AppHandle, id: Id) -> Result<Id, GuiError> {
    change(app, move |data| data.duplicate_item(&id, now())).await
}

#[tauri::command]
pub async fn vault_set_favorite(app: AppHandle, id: Id, favorite: bool) -> Result<(), GuiError> {
    change(app, move |data| data.set_favorite(&id, favorite)).await
}

#[tauri::command]
pub async fn vault_trash_items(app: AppHandle, ids: Vec<Id>) -> Result<(), GuiError> {
    change(app, move |data| data.trash_items(&ids, now())).await
}

#[tauri::command]
pub async fn vault_restore_items(app: AppHandle, ids: Vec<Id>) -> Result<(), GuiError> {
    change(app, move |data| data.restore_items(&ids)).await
}

/// Deletes trashed items for good; `ids: null` empties the trash.
#[tauri::command]
pub async fn vault_purge_items(app: AppHandle, ids: Option<Vec<Id>>) -> Result<usize, GuiError> {
    change(app, move |data| Ok(data.purge_items(ids.as_deref()))).await
}

/// Changes the contents, writes them and tells every window.
pub async fn change<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&mut VaultData) -> Result<T, VaultError> + Send + 'static,
) -> Result<T, GuiError> {
    blocking(move || app.state::<Areas>().change_vault(&app, |v| v.update(f))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_leave_out_what_goes_without_saying() {
        for (user, host, port, default, expected) in [
            (
                "deploy",
                "web.example.com",
                22,
                Some(22),
                "deploy@web.example.com",
            ),
            ("", "web", 2222, Some(22), "web:2222"),
            ("root", "db", 0, Some(3306), "root@db"),
            ("root", "db", 3307, Some(3306), "root@db:3307"),
        ] {
            assert_eq!(address(user, host, port, default), expected);
        }
    }
}
