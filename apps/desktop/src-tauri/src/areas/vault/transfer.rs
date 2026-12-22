//! Import and export: the files and the dialogs' answers. What is in the files
//! is `cipi_vault::transfer`'s business.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use cipi_vault::transfer::{
    seal_backup, to_csv, to_json, Column, ImportSession, ImportState, Mode, Outcome, Placement,
    Selection, MAX_BYTES,
};
use cipi_vault::{save_private, Id, KdfParams, VaultError};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::areas::{blocking, now, Areas};
use crate::error::GuiError;

struct Pending {
    session: ImportSession,
    file: PathBuf,
}

/// The import in progress, and the file the last one leaves behind.
#[derive(Default)]
pub struct Imports {
    pending: Mutex<Option<Pending>>,
    done: Mutex<Option<PathBuf>>,
}

impl Imports {
    fn pending(&self) -> MutexGuard<'_, Option<Pending>> {
        self.pending.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn done(&self) -> MutexGuard<'_, Option<PathBuf>> {
        self.done.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Forgets what was read.
    pub fn drop_all(&self) {
        *self.pending() = None;
        *self.done() = None;
    }
}

/// An import and the file it reads.
#[derive(Debug, Serialize)]
pub struct Import {
    /// The file's name.
    file: String,
    #[serde(flatten)]
    state: ImportState,
}

fn invalid(message: impl Into<String>) -> GuiError {
    VaultError::Invalid(message.into()).into()
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// Reads at most `limit` bytes of a file; a bigger one is refused.
pub fn read_bounded(path: &Path, limit: usize) -> Result<Vec<u8>, GuiError> {
    let cannot = |e: std::io::Error| invalid(format!("Cannot read {}: {e}.", path.display()));
    let file = std::fs::File::open(path).map_err(cannot)?;
    if !file.metadata().map_err(cannot)?.is_file() {
        return Err(invalid(format!("{} is not a file.", path.display())));
    }
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(cannot)?;
    if bytes.len() > limit {
        return Err(invalid(format!("{} is too big.", file_name(path))));
    }
    Ok(bytes)
}

/// The contents of the files an `Include` line of an SSH configuration names:
/// relative to `~/.ssh`, with `*` in the file name.
fn included(pattern: &str) -> Vec<String> {
    const FILES: usize = 200;
    let Some(home) = home() else {
        return Vec::new();
    };
    let path = match pattern.strip_prefix("~/") {
        Some(rest) => home.join(rest),
        None => home.join(".ssh").join(pattern),
    };
    let read = |path: &Path| {
        let bytes = read_bounded(path, 1024 * 1024).ok()?;
        String::from_utf8(bytes).ok()
    };
    let name = file_name(&path);
    let Some((before, after)) = name.split_once('*') else {
        return read(&path).into_iter().collect();
    };
    let Some(entries) = path.parent().and_then(|dir| std::fs::read_dir(dir).ok()) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            let name = file_name(path);
            name.len() >= before.len() + after.len()
                && name.starts_with(before)
                && name.ends_with(after)
                && !name.starts_with('.')
        })
        .take(FILES)
        .collect();
    files.sort();
    files.iter().filter_map(|path| read(path)).collect()
}

/// The import as it stands, compared with the vault as it is now.
fn shown(areas: &Areas, pending: &Pending) -> Result<Import, GuiError> {
    Ok(Import {
        file: file_name(&pending.file),
        state: areas.with_vault(|v| Ok(pending.session.state(v.data()?, now())))?,
    })
}

async fn step(
    app: AppHandle,
    f: impl FnOnce(&mut ImportSession) -> Result<(), VaultError> + Send + 'static,
) -> Result<Import, GuiError> {
    blocking(move || {
        let imports = app.state::<Imports>();
        let mut slot = imports.pending();
        let pending = slot
            .as_mut()
            .ok_or_else(|| invalid("The import was closed. Choose the file again."))?;
        f(&mut pending.session)?;
        shown(&app.state::<Areas>(), pending)
    })
    .await
}

/// Reads a file to import. Nothing changes until `vault_import_apply`.
#[tauri::command]
pub async fn vault_import_open(app: AppHandle, path: String) -> Result<Import, GuiError> {
    blocking(move || {
        let file = match (path.strip_prefix("~/"), home()) {
            (Some(rest), Some(home)) => home.join(rest),
            _ => PathBuf::from(path),
        };
        app.state::<Areas>().with_vault(|v| v.data().map(|_| ()))?;
        let bytes = read_bounded(&file, MAX_BYTES)?;
        let session = ImportSession::read(&bytes, &included, now())?;
        let pending = Pending { session, file };
        let import = shown(&app.state::<Areas>(), &pending)?;
        let imports = app.state::<Imports>();
        *imports.pending() = Some(pending);
        *imports.done() = None;
        Ok(import)
    })
    .await
}

/// The import in progress, for a page that was left and opened again.
#[tauri::command]
pub async fn vault_import_state(app: AppHandle) -> Result<Option<Import>, GuiError> {
    blocking(move || {
        let imports = app.state::<Imports>();
        let slot = imports.pending();
        slot.as_ref()
            .map(|pending| shown(&app.state::<Areas>(), pending))
            .transpose()
    })
    .await
}

#[tauri::command]
pub async fn vault_import_passphrase(
    app: AppHandle,
    passphrase: String,
) -> Result<Import, GuiError> {
    step(app, move |session| session.open(&passphrase, now())).await
}

#[tauri::command]
pub async fn vault_import_columns(
    app: AppHandle,
    columns: Vec<Column>,
) -> Result<Import, GuiError> {
    step(app, move |session| session.set_columns(columns, now())).await
}

#[tauri::command]
pub async fn vault_import_arrange(
    app: AppHandle,
    placement: Placement,
    mode: Mode,
) -> Result<Import, GuiError> {
    step(app, move |session| {
        session.arrange(placement, mode);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn vault_import_choose(
    app: AppHandle,
    ids: Vec<Id>,
    taken: bool,
) -> Result<Import, GuiError> {
    step(app, move |session| {
        session.choose(&ids, taken);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn vault_import_apply(app: AppHandle) -> Result<Outcome, GuiError> {
    blocking(move || {
        let imports = app.state::<Imports>();
        let mut slot = imports.pending();
        let pending = slot
            .as_ref()
            .ok_or_else(|| invalid("The import was closed. Choose the file again."))?;
        let outcome = app.state::<Areas>().change_vault(&app, |v| {
            v.update(|data| pending.session.apply(data, now()))
        })?;
        *imports.done() = slot
            .take()
            .filter(|pending| pending.session.source().is_leftover())
            .map(|pending| pending.file);
        Ok(outcome)
    })
    .await
}

#[tauri::command]
pub async fn vault_import_cancel(app: AppHandle) -> Result<(), GuiError> {
    blocking(move || {
        app.state::<Imports>().drop_all();
        Ok(())
    })
    .await
}

/// Deletes the file that was just imported: an export of another password
/// manager has every password in the clear. Only that file can be deleted.
#[tauri::command]
pub async fn vault_import_delete_file(app: AppHandle) -> Result<(), GuiError> {
    blocking(move || {
        let imports = app.state::<Imports>();
        let mut done = imports.done();
        if let Some(path) = done.as_ref() {
            std::fs::remove_file(path)
                .map_err(|e| invalid(format!("Cannot delete {}: {e}.", path.display())))?;
        }
        *done = None;
        Ok(())
    })
    .await
}

fn write(path: &str, bytes: &[u8]) -> Result<(), GuiError> {
    save_private(Path::new(path), bytes).map_err(|e| invalid(format!("Cannot write {path}: {e}.")))
}

/// Writes an encrypted backup, and returns how many items are in it.
#[tauri::command]
pub async fn vault_export_backup(
    app: AppHandle,
    path: String,
    passphrase: String,
    selection: Selection,
) -> Result<usize, GuiError> {
    blocking(move || {
        let data = app
            .state::<Areas>()
            .with_vault(|v| Ok(v.data()?.select(&selection)))?;
        let bytes = seal_backup(&data, &passphrase, KdfParams::default(), now())?;
        write(&path, &bytes)?;
        Ok(data.items.len())
    })
    .await
}

/// How a plain export is written.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlainFormat {
    /// Everything, for Cipi or a script.
    Json,
    /// For another password manager, every value exact.
    Csv,
    /// For a spreadsheet, with nothing it would run as a formula.
    Spreadsheet,
}

/// Writes items as text anyone can read, after checking the master password
/// when there is one. Returns how many.
#[tauri::command]
pub async fn vault_export_plain(
    app: AppHandle,
    path: String,
    format: PlainFormat,
    selection: Selection,
    password: Option<String>,
) -> Result<usize, GuiError> {
    blocking(move || {
        let data = app.state::<Areas>().with_vault(|v| {
            v.check_password(password.as_deref().unwrap_or_default())?;
            Ok(v.data()?.select(&selection))
        })?;
        let bytes = match format {
            PlainFormat::Json => to_json(&data, now())?,
            PlainFormat::Csv => to_csv(&data, false)?,
            PlainFormat::Spreadsheet => to_csv(&data, true)?,
        };
        write(&path, &bytes)?;
        Ok(data.items.len())
    })
    .await
}
