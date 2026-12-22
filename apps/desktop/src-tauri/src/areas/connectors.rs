//! The provider integrations for the UI: `cipi_connectors` runs the package
//! `cipi/connectors` of cipi/gui with the PHP of the local environment. This
//! module finds the two and keeps one [`Connectors`] for the app.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use cipi_connectors::{
    installed, is_package, Account, Ask, Connectors, ConnectorsError, Draft, PhpLauncher, Pool,
    Registry,
};
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};

use super::{blocking, now, Areas};
use crate::error::GuiError;

/// How long PHP runs on without anything to do.
const IDLE: Duration = Duration::from_secs(300);

static CONNECTORS: OnceLock<Arc<Connectors>> = OnceLock::new();

/// Whether someone is looking after idle hosts.
static REAPING: AtomicBool = AtomicBool::new(false);

impl From<ConnectorsError> for GuiError {
    fn from(error: ConnectorsError) -> Self {
        Self {
            code: error.code().to_owned(),
            message: error.to_string(),
        }
    }
}

/// The package: beside the app in a release, where `scripts/connectors.mjs`
/// puts it in development, or where the variable says.
fn package(app: &AppHandle) -> PathBuf {
    if let Some(dir) = std::env::var_os("CIPI_CONNECTORS_DIR") {
        return PathBuf::from(dir);
    }
    let bundled = app
        .path()
        .resource_dir()
        .map(|dir| dir.join("connectors"))
        .unwrap_or_default();
    if cfg!(debug_assertions) && !is_package(&bundled) {
        return PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/connectors");
    }
    bundled
}

fn data_dir() -> Option<PathBuf> {
    crate::autostart::resolve_dirs().map(|dirs| dirs.data)
}

fn registry(app: &AppHandle) -> Registry {
    Registry::new(app.state::<Areas>().dir.join("connectors.json"))
}

/// The accounts, with those of version 2.0 taken over the first time.
fn accounts(app: &AppHandle) -> Result<Vec<Account>, GuiError> {
    let registry = registry(app);
    if let Some(old) = super::git::old_state_file() {
        registry.import(&old).map_err(ConnectorsError::Io)?;
    }
    Ok(registry.accounts().map_err(ConnectorsError::Io)?)
}

fn connectors(app: &AppHandle) -> Arc<Connectors> {
    let all = CONNECTORS.get_or_init(|| {
        let launcher = PhpLauncher {
            package: package(app),
            php: Box::new(|| installed(&data_dir()?.join("php"))),
            authorities: data_dir()
                .map(|dir| dir.join("cacert.pem"))
                .into_iter()
                .chain(cipi_platform::pure::system_roots::linux_root_candidates())
                .collect(),
        };
        Arc::new(Connectors::new(
            Pool::new(Box::new(launcher)),
            registry(app),
            app.state::<Areas>().secrets(),
        ))
    });
    Arc::clone(all)
}

/// Runs `f` with the connectors, off the async runtime.
async fn with<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&Connectors) -> Result<T, ConnectorsError> + Send + 'static,
) -> Result<T, GuiError> {
    blocking(move || {
        let all = connectors(&app);
        let out = f(&all);
        look_after(all);
        Ok(out?)
    })
    .await
}

/// Stops PHP when nobody asked anything for a while. The mark goes before the
/// last look, so that a host started meanwhile has someone.
fn look_after(all: Arc<Connectors>) {
    if REAPING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || loop {
        std::thread::sleep(IDLE / 5);
        REAPING.store(false, Ordering::SeqCst);
        if all.reap(IDLE) == 0 || REAPING.swap(true, Ordering::SeqCst) {
            return;
        }
    });
}

/// What the page can do on this computer.
#[derive(Debug, Serialize)]
pub struct Status {
    /// The package is in this build.
    bundled: bool,
    /// The PHP that runs it, `8.4`.
    php: Option<String>,
    accounts: Vec<Account>,
}

/// Starts nothing and asks for no secret, so that the page can always open.
#[tauri::command]
pub async fn connectors_state(app: AppHandle) -> Result<Status, GuiError> {
    blocking(move || {
        Ok(Status {
            bundled: is_package(&package(&app)),
            php: data_dir()
                .and_then(|dir| installed(&dir.join("php")))
                .map(|php| php.version),
            accounts: accounts(&app)?,
        })
    })
    .await
}

/// Every connector, as the package describes them.
#[tauri::command]
pub async fn connectors_catalog(app: AppHandle) -> Result<Vec<Value>, GuiError> {
    with(app, |c| Ok(c.catalog()?.to_vec())).await
}

/// The sections of a connector's page.
#[tauri::command]
pub async fn connectors_sections(app: AppHandle, connector: String) -> Result<Value, GuiError> {
    with(app, move |c| c.sections(&connector)).await
}

/// What of an account can be shown again, to edit it.
#[tauri::command]
pub async fn connectors_values(app: AppHandle, id: String) -> Result<Map<String, Value>, GuiError> {
    with(app, move |c| c.values(&id)).await
}

/// Adds or changes an account, once its provider accepts the credentials.
#[tauri::command]
pub async fn connectors_save(app: AppHandle, draft: Draft) -> Result<Account, GuiError> {
    with(app, move |c| c.save(draft, now())).await
}

/// Checks the credentials of an account again.
#[tauri::command]
pub async fn connectors_verify(app: AppHandle, id: String) -> Result<Account, GuiError> {
    with(app, move |c| c.verify(&id, now())).await
}

/// Forgets an account and its credentials.
#[tauri::command]
pub async fn connectors_remove(app: AppHandle, id: String) -> Result<(), GuiError> {
    with(app, move |c| c.remove(&id)).await
}

/// Lists, options, forms and actions of an account's page.
#[tauri::command]
pub async fn connectors_ask(app: AppHandle, id: String, ask: Ask) -> Result<Value, GuiError> {
    with(app, move |c| c.ask(&id, ask)).await
}

/// The servers a DNS record can point at by name, name and address.
#[tauri::command]
pub async fn connectors_servers(
    app: AppHandle,
    servers: BTreeMap<String, String>,
) -> Result<(), GuiError> {
    blocking(move || {
        connectors(&app).set_servers(servers);
        Ok(())
    })
    .await
}
