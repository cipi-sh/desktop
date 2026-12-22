//! The vault for the UI: its lock, its lists and its items.

mod clipboard;
mod guard;
mod screen;
pub mod transfer;

use std::path::Path;

use cipi_secrets::StoreKind;
use cipi_vault::{
    generate, key_facts, strength, Code, Generated, Id, Item, ItemDraft, ItemView, KeyFacts,
    Project, ProjectDraft, ProjectRemoval, Recipe, Secret, Settings, Strength, Summary, Totp,
    VaultData, VaultError, VaultStatus,
};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::{blocking, now, Areas};
use crate::error::GuiError;

pub use guard::{start, stop};

/// A private key file is a few kilobytes at most.
const MAX_KEY_FILE: usize = 64 * 1024;

/// Being used twice in this many seconds is being used once.
const SAME_USE: u64 = 60;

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
        app.state::<guard::Guard>().used();
        status(&areas)
    })
    .await
}

#[tauri::command]
pub async fn vault_lock(app: AppHandle) -> Result<Status, GuiError> {
    blocking(move || {
        let areas = app.state::<Areas>();
        app.state::<transfer::Imports>().drop_all();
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

/// Whether there is a vault yet. Unlike the other commands it never opens it.
#[tauri::command]
pub async fn vault_exists(app: AppHandle) -> Result<bool, GuiError> {
    blocking(move || Ok(app.state::<Areas>().has_vault())).await
}

/// Someone is using the app: the vault does not lock for now.
#[tauri::command]
pub fn vault_active(app: AppHandle) {
    app.state::<guard::Guard>().used();
}

/// One item without its secrets.
#[tauri::command]
pub async fn vault_view(app: AppHandle, id: Id) -> Result<ItemView, GuiError> {
    blocking(move || {
        app.state::<Areas>().with_vault(|v| {
            let data = v.data()?;
            data.item(&id).map(|item| data.view(item))
        })
    })
    .await
}

/// Notes that an item was used. The use itself does not fail for it.
fn note_use(app: &AppHandle, id: &str) {
    let areas = app.state::<Areas>();
    let used = areas.with_vault(|v| Ok(v.data()?.item(id)?.last_used_at));
    let recently = |at: u64| now().saturating_sub(at) < SAME_USE;
    if used.is_ok_and(|at| !at.is_some_and(recently)) {
        let _ = areas.change_vault(app, |v| v.update(|data| data.touch_item(id, now())));
    }
}

/// A field of an item and whether it is secret.
fn field(app: &AppHandle, id: &str, key: &str) -> Result<cipi_vault::FieldValue, GuiError> {
    app.state::<Areas>().with_vault(|v| {
        v.data()?
            .item(id)?
            .field(key)
            .ok_or_else(|| VaultError::NotFound(format!("field {key}")))
    })
}

fn clear_after(app: &AppHandle) -> Result<u32, GuiError> {
    app.state::<Areas>()
        .with_vault(|v| Ok(v.data()?.settings.clear_clipboard_seconds))
}

/// Copies a field, without showing it to the webview. Returns after how many
/// seconds it leaves the clipboard; `null` when it stays.
#[tauri::command]
pub async fn vault_copy(app: AppHandle, id: Id, key: String) -> Result<Option<u32>, GuiError> {
    blocking(move || {
        let value = field(&app, &id, &key)?;
        let seconds = if value.secret { clear_after(&app)? } else { 0 };
        if value.secret {
            clipboard::copy_secret(&app, value.text.expose(), seconds)?;
        } else {
            app.state::<clipboard::Copier>().copy(value.text.expose())?;
        }
        note_use(&app, &id);
        Ok((seconds > 0).then_some(seconds))
    })
    .await
}

/// Copies a secret the webview already has: a password it just made.
#[tauri::command]
pub async fn vault_copy_secret(app: AppHandle, text: Secret) -> Result<Option<u32>, GuiError> {
    blocking(move || {
        let seconds = clear_after(&app)?;
        clipboard::copy_secret(&app, text.expose(), seconds)?;
        Ok((seconds > 0).then_some(seconds))
    })
    .await
}

/// A secret field, because the user asked to see it.
#[tauri::command]
pub async fn vault_reveal(app: AppHandle, id: Id, key: String) -> Result<Secret, GuiError> {
    blocking(move || {
        let value = field(&app, &id, &key)?;
        note_use(&app, &id);
        Ok(value.text)
    })
    .await
}

/// Notes that an item was used outside the vault: its site was opened.
#[tauri::command]
pub async fn vault_touch(app: AppHandle, id: Id) -> Result<(), GuiError> {
    blocking(move || {
        note_use(&app, &id);
        Ok(())
    })
    .await
}

fn code_of(app: &AppHandle, id: &str) -> Result<Code, GuiError> {
    app.state::<Areas>().with_vault(|v| {
        let item = v.data()?.item(id)?;
        match &item.data {
            cipi_vault::ItemData::Login(login) => Ok(Totp::parse(login.totp.expose())?.at(now())),
            _ => Err(VaultError::NotFound("two-factor code".to_owned())),
        }
    })
}

/// The one-time code of a login.
#[tauri::command]
pub async fn vault_code(app: AppHandle, id: Id) -> Result<Code, GuiError> {
    blocking(move || code_of(&app, &id)).await
}

/// Copies the one-time code of a login. It is worthless in half a minute, but
/// it is still taken off, so it is not pasted by mistake.
#[tauri::command]
pub async fn vault_copy_code(app: AppHandle, id: Id) -> Result<Option<u32>, GuiError> {
    blocking(move || {
        let code = code_of(&app, &id)?;
        let seconds = clear_after(&app)?;
        clipboard::copy_secret(&app, &code.code, seconds)?;
        note_use(&app, &id);
        Ok((seconds > 0).then_some(seconds))
    })
    .await
}

/// The code a two-factor secret being typed would give, or why it gives none.
#[tauri::command]
pub fn vault_check_totp(secret: Secret) -> Result<Code, GuiError> {
    Ok(Totp::parse(secret.expose())?.at(now()))
}

#[tauri::command]
pub fn vault_generate(recipe: Recipe) -> Result<Generated, GuiError> {
    Ok(generate(&recipe)?)
}

/// How strong a password being typed is. `about` is what a guesser knows: the
/// site and the username.
#[tauri::command]
pub async fn vault_strength(password: Secret, about: Vec<String>) -> Result<Strength, GuiError> {
    blocking(move || {
        let about: Vec<&str> = about.iter().map(String::as_str).collect();
        Ok(strength(password.expose(), &about))
    })
    .await
}

/// What a private key being pasted says about itself.
#[tauri::command]
pub fn vault_key_facts(text: Secret) -> Result<KeyFacts, GuiError> {
    Ok(key_facts(text.expose())?)
}

/// A private key read from a file, to put in the editor.
#[tauri::command]
pub async fn vault_read_key(path: String) -> Result<Secret, GuiError> {
    blocking(move || {
        let bytes = transfer::read_bounded(Path::new(&path), MAX_KEY_FILE)?;
        let text = String::from_utf8(bytes).map_err(|_| {
            VaultError::Invalid(
                "This file is not text. Choose a private key in OpenSSH or PEM form.".to_owned(),
            )
        })?;
        let text = Secret::from(text);
        key_facts(text.expose())?;
        Ok(text)
    })
    .await
}

#[tauri::command]
pub async fn vault_move_items(
    app: AppHandle,
    ids: Vec<Id>,
    project_id: Option<Id>,
    folder: String,
) -> Result<(), GuiError> {
    change(app, move |data| {
        data.move_items(&ids, project_id.as_ref(), &folder)
    })
    .await
}

#[tauri::command]
pub async fn vault_tag_items(app: AppHandle, ids: Vec<Id>, tag: String) -> Result<(), GuiError> {
    change(app, move |data| data.tag_items(&ids, &tag)).await
}

/// Renames a folder of a project, and returns how many items moved with it.
#[tauri::command]
pub async fn vault_rename_folder(
    app: AppHandle,
    project_id: Option<Id>,
    from: String,
    to: String,
) -> Result<usize, GuiError> {
    change(app, move |data| {
        Ok(data.rename_folder(project_id.as_ref(), &from, &to))
    })
    .await
}

#[tauri::command]
pub async fn vault_save_project(app: AppHandle, draft: ProjectDraft) -> Result<Id, GuiError> {
    change(app, move |data| data.save_project(draft, now())).await
}

#[tauri::command]
pub async fn vault_order_projects(app: AppHandle, ids: Vec<Id>) -> Result<(), GuiError> {
    change(app, move |data| {
        data.order_projects(&ids);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn vault_remove_project(
    app: AppHandle,
    id: Id,
    items: ProjectRemoval,
) -> Result<(), GuiError> {
    change(app, move |data| data.remove_project(&id, items, now())).await
}

#[tauri::command]
pub async fn vault_settings(app: AppHandle) -> Result<Settings, GuiError> {
    blocking(move || app.state::<Areas>().with_vault(|v| Ok(v.data()?.settings))).await
}

#[tauri::command]
pub async fn vault_save_settings(app: AppHandle, settings: Settings) -> Result<(), GuiError> {
    change(app, move |data| {
        data.settings = settings.within_reason();
        Ok(())
    })
    .await
}

/// Changes the contents, writes them and tells every window.
pub async fn change<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&mut VaultData) -> Result<T, VaultError> + Send + 'static,
) -> Result<T, GuiError> {
    blocking(move || app.state::<Areas>().change_vault(&app, |v| v.update(f))).await
}
