//! Copying from the vault. A secret goes from here to the clipboard without
//! passing through the webview, and is taken off again.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use cipi_vault::{Clipboard, Copies};
use tauri::{AppHandle, Manager};

use crate::areas::now;
use crate::error::GuiError;

/// The computer's clipboard. It opens when first used and stays open: on Linux
/// a copied text lasts as long as the program that offers it.
#[derive(Default)]
struct System(Option<arboard::Clipboard>);

impl System {
    fn open(&mut self) -> Result<&mut arboard::Clipboard, arboard::Error> {
        if self.0.is_none() {
            self.0 = Some(arboard::Clipboard::new()?);
        }
        self.0.as_mut().ok_or(arboard::Error::ContentNotAvailable)
    }
}

impl Clipboard for System {
    type Error = arboard::Error;

    fn put(&mut self, text: &str, secret: bool) -> Result<(), arboard::Error> {
        #[cfg(target_os = "macos")]
        use arboard::SetExtApple as _;
        #[cfg(target_os = "linux")]
        use arboard::SetExtLinux as _;
        #[cfg(windows)]
        use arboard::SetExtWindows as _;

        let set = self.open()?.set();
        if secret {
            set.exclude_from_history().text(text)
        } else {
            set.text(text)
        }
    }

    fn text(&mut self) -> Option<String> {
        self.open().ok()?.get_text().ok()
    }

    fn clear(&mut self) -> Result<(), arboard::Error> {
        self.open()?.clear()
    }
}

/// The clipboard and the secret on it, managed by Tauri.
pub struct Copier(Mutex<Copies<System>>);

impl Default for Copier {
    fn default() -> Self {
        Self(Mutex::new(Copies::new(System::default())))
    }
}

fn failed(error: arboard::Error) -> GuiError {
    GuiError {
        code: "clipboard".to_owned(),
        message: format!("The clipboard did not take it: {error}."),
    }
}

impl Copier {
    fn copies(&self) -> MutexGuard<'_, Copies<System>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Copies text that may be seen.
    pub fn copy(&self, text: &str) -> Result<(), GuiError> {
        self.copies().copy(text).map_err(failed)
    }

    /// Whether what is on the clipboard is `this`.
    pub fn holds(&self, this: impl Fn(&str) -> bool) -> bool {
        self.copies().text().is_some_and(|text| this(&text))
    }

    /// Empties the clipboard if what is on it is `this`.
    pub fn clear_if(&self, this: impl Fn(&str) -> bool) -> Result<(), GuiError> {
        self.copies().clear_if(this).map_err(failed)
    }

    /// Takes a copied secret off now, because the app closes.
    pub fn forget(&self) {
        self.copies().forget();
    }
}

/// Copies a secret and takes it off after `seconds`; 0 leaves it.
pub fn copy_secret(app: &AppHandle, text: &str, seconds: u32) -> Result<(), GuiError> {
    let until = (seconds > 0).then(|| now() + u64::from(seconds));
    app.state::<Copier>()
        .copies()
        .copy_secret(text, until)
        .map_err(failed)?;
    if until.is_some() {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(u64::from(seconds)));
            app.state::<Copier>().copies().tidy(now());
        });
    }
    Ok(())
}
