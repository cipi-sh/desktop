//! The areas beyond the local environment: remote servers, the vault with its
//! SSH and database connections, and Git.
//!
//! Unlike the Local area they are not behind the daemon. They run in the app,
//! so they work with the daemon stopped, and their secrets never cross its
//! socket. The behaviour is in library crates; this module holds what the
//! areas share (the secret store and the vault) and their Tauri commands.

pub mod api;
pub mod assistants;
pub mod briefs;
mod carried;
pub mod connectors;
pub mod db;
pub mod docs;
pub mod git;
pub mod images;
pub mod local_ai;
pub mod local_shell;
pub mod mcp;
pub mod observe;
pub mod security;
pub mod servers;
pub mod site_code;
pub mod site_env;
pub mod site_files;
pub mod site_format;
pub mod site_keep;
pub mod site_navigate;
pub mod site_run;
pub mod ssh;
pub mod toolbox;
pub mod vault;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

pub(crate) use carried::carried;
use cipi_secrets::{SecretStore, StoreKind};
use cipi_vault::{FileStorage, Vault, VaultError};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::GuiError;

/// Sent to every window when the vault changed, locked or unlocked, so each
/// one reads again what it shows.
const VAULT_CHANGED: &str = "vault-changed";

/// What the areas share, managed by Tauri. Everything opens on first use:
/// asking the system for secrets can show the user a prompt, which must not
/// greet someone who only uses the local environment.
pub struct Areas {
    dir: PathBuf,
    secrets: OnceLock<Arc<dyn SecretStore>>,
    vault: Mutex<Option<Vault>>,
    remote: Mutex<Option<Arc<servers::Remote>>>,
}

impl Areas {
    /// The areas with their files in `dir`.
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            secrets: OnceLock::new(),
            vault: Mutex::new(None),
            remote: Mutex::new(None),
        }
    }

    /// Where the areas keep their files.
    pub fn folder(&self) -> &Path {
        &self.dir
    }

    /// The secret store of this computer. May block: call it in [`blocking`].
    pub fn secrets(&self) -> Arc<dyn SecretStore> {
        Arc::clone(
            self.secrets
                .get_or_init(|| cipi_secrets::system(&self.dir.join("secrets.json"))),
        )
    }

    /// Where the secrets of this computer are: `keychain`, `secret_service`,
    /// `file` or `memory`. May block: call it in [`blocking`].
    pub fn key_store(&self) -> &'static str {
        match self.secrets().kind() {
            StoreKind::Keychain => "keychain",
            StoreKind::SecretService => "secret_service",
            StoreKind::File => "file",
            StoreKind::Memory => "memory",
        }
    }

    fn guard(&self) -> MutexGuard<'_, Option<Vault>> {
        self.vault.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Runs `f` with the vault, reading its file the first time. May block:
    /// call it in [`blocking`]. Use [`Areas::change_vault`] to change it.
    pub fn with_vault<T>(
        &self,
        f: impl FnOnce(&mut Vault) -> Result<T, VaultError>,
    ) -> Result<T, GuiError> {
        let mut slot = self.guard();
        if slot.is_none() {
            let storage = FileStorage::new(self.dir.join("vault.json"));
            *slot = Some(Vault::load(Box::new(storage), self.secrets())?);
        }
        match slot.as_mut() {
            Some(vault) => Ok(f(vault)?),
            None => Err(GuiError::internal("the vault did not open")),
        }
    }

    /// Runs `f` with the vault if it was opened already. It never reads the
    /// file or the secret store, so it can run on its own, in the background.
    pub fn peek_vault<T>(&self, f: impl FnOnce(&mut Vault) -> T) -> Option<T> {
        self.guard().as_mut().map(f)
    }

    /// Whether there is a vault to open. Asks nobody for anything.
    pub fn has_vault(&self) -> bool {
        self.guard().is_some() || self.dir.join("vault.json").exists()
    }

    /// Like [`Areas::with_vault`], then tells every window.
    pub fn change_vault<T>(
        &self,
        app: &AppHandle,
        f: impl FnOnce(&mut Vault) -> Result<T, VaultError>,
    ) -> Result<T, GuiError> {
        let out = self.with_vault(f)?;
        let _ = app.emit(VAULT_CHANGED, ());
        Ok(out)
    }
}

/// Where a token given to the app would be kept, for the forms that ask for
/// one to say so.
#[tauri::command]
pub async fn secret_store(app: AppHandle) -> Result<&'static str, GuiError> {
    blocking(move || Ok(app.state::<Areas>().key_store())).await
}

impl From<VaultError> for GuiError {
    fn from(error: VaultError) -> Self {
        let code = match &error {
            VaultError::Locked => "locked",
            VaultError::WrongPassword => "wrong_password",
            VaultError::NotFound(_) => "not_found",
            VaultError::Invalid(_) | VaultError::WeakPassword { .. } => "invalid",
            _ => "internal",
        };
        Self {
            code: code.to_owned(),
            message: error.to_string(),
        }
    }
}

/// Unix seconds, for the pure crates.
pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Runs blocking work (files, the Keychain, Argon2) off the async runtime.
pub async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, GuiError> + Send + 'static,
) -> Result<T, GuiError> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| GuiError::internal(e.to_string()))?
}
