//! The lock that closes by itself.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use cipi_vault::{Protection, Settings, Vault, VaultStatus, Watch};
use tauri::{AppHandle, Manager};

use super::clipboard::Copier;
use super::link::Links;
use super::screen;
use super::transfer::Imports;
use crate::areas::{now, Areas};

const LOOK_EVERY: Duration = Duration::from_secs(10);

/// When the app was last used, managed by Tauri.
#[derive(Default)]
pub struct Guard(Mutex<Watch>);

impl Guard {
    fn watch(&self) -> MutexGuard<'_, Watch> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Notes that someone is using the app.
    pub fn used(&self) {
        self.watch().used(now());
    }
}

/// The settings of a vault that can lock and is open.
fn lockable(vault: &mut Vault) -> Option<Settings> {
    match vault.status() {
        VaultStatus::Open {
            protection: Protection::Password,
        } => vault.data().ok().map(|data| data.settings),
        _ => None,
    }
}

/// Forgets what was read and not saved yet: an import in progress holds what
/// was in its file, and an open link what is in it.
pub fn forget(app: &AppHandle) {
    app.state::<Imports>().drop_all();
    app.state::<Links>().close();
}

/// Locks an open vault.
pub fn lock(app: &AppHandle) {
    forget(app);
    if let Err(error) = app.state::<Areas>().change_vault(app, Vault::lock) {
        tracing::warn!("the vault did not lock: {}", error.message);
    }
}

/// Prepares what the vault needs beside its file, and starts watching over it.
pub fn start(app: &AppHandle) {
    app.manage(Copier::default());
    app.manage(Guard::default());
    app.manage(Imports::default());
    app.manage(Links::default());

    let on_screen_lock = app.clone();
    screen::watch(move || {
        let app = on_screen_lock.clone();
        std::thread::spawn(move || {
            let open = app.state::<Areas>().peek_vault(lockable).flatten();
            if open.is_some_and(|settings| settings.lock_on_sleep) {
                lock(&app);
            }
        });
    });

    let app = app.clone();
    std::thread::spawn(move || {
        let started = Instant::now();
        loop {
            std::thread::sleep(LOOK_EVERY);
            let Some(settings) = app.state::<Areas>().peek_vault(lockable).flatten() else {
                *app.state::<Guard>().watch() = Watch::default();
                continue;
            };
            let awake = started.elapsed().as_secs();
            let due = app
                .state::<Guard>()
                .watch()
                .should_lock(now(), awake, &settings);
            if due {
                lock(&app);
            }
        }
    });
}

/// Leaves no secret on the clipboard when the app closes.
pub fn stop(app: &AppHandle) {
    app.state::<Copier>().forget();
}
