//! Links of `cipi link`, pasted or clicked. What is in one is
//! `cipi_vault::transfer`'s business.
//!
//! Any web page can have a link to click, so one that arrives is only kept
//! for the dialog to show. It is opened with its code, and what is inside goes
//! nowhere before the user says so. The link, its code and its contents are
//! never logged.

use std::sync::{Mutex, MutexGuard, PoisonError};

use cipi_vault::transfer::{
    check_link, CipiLink, LinkApi, LinkChoices, LinkOutcome, LinkPreview, MAX_LINK,
};
use cipi_vault::{Secret, VaultError};
use tauri::{AppHandle, Emitter, Manager};

use super::clipboard::Copier;
use crate::areas::{blocking, now, Areas};
use crate::error::GuiError;

/// The scheme this app answers to, as registered by its packages.
const SCHEME: &str = "cipi://";

/// Told to the main window when a link waits for it. It carries no link.
const ARRIVED: &str = "cipi-link";

/// The link that was clicked and not shown yet. A click can start the app, so
/// it can be here before anything else is.
static WAITING: Mutex<Option<Secret>> = Mutex::new(None);

fn waiting() -> MutexGuard<'static, Option<Secret>> {
    WAITING.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The link among the arguments the app was started with, if there is one.
pub fn among(args: &[String]) -> Option<&str> {
    args.iter()
        .skip(1)
        .map(String::as_str)
        .find(|arg| arg.starts_with(SCHEME) && arg.len() <= MAX_LINK)
}

/// Keeps a link for the dialog, in place of one nobody looked at.
pub fn keep(link: &str) {
    if link.len() <= MAX_LINK {
        *waiting() = Some(Secret::from(link));
    }
}

/// Keeps a link and shows the app, which asks for its code.
pub fn arrive(app: &AppHandle, link: &str) {
    keep(link);
    crate::show_main(app);
    let _ = app.emit_to("main", ARRIVED, ());
}

/// The link that is open, managed by Tauri.
#[derive(Default)]
pub struct Links(Mutex<Option<CipiLink>>);

impl Links {
    fn open(&self) -> MutexGuard<'_, Option<CipiLink>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Forgets what was read.
    pub fn close(&self) {
        *self.open() = None;
    }

    /// The API of the open link, with its token.
    pub fn api(&self) -> Option<LinkApi> {
        self.open().as_ref().and_then(|link| link.api().cloned())
    }
}

fn closed() -> GuiError {
    VaultError::Invalid("The link was closed. Paste it again.".to_owned()).into()
}

/// The link that was clicked, once.
#[tauri::command]
pub fn vault_link_arrived() -> Option<String> {
    waiting().take().map(|link| link.expose().to_owned())
}

/// Says what is wrong with a pasted link, before its code is asked for.
#[tauri::command]
pub fn vault_link_check(link: Secret) -> Result<(), GuiError> {
    Ok(check_link(link.expose())?)
}

/// Opens a link with its code, and says what it would do. Nothing changes
/// until `vault_link_apply`.
#[tauri::command]
pub async fn vault_link_open(
    app: AppHandle,
    link: Secret,
    code: Secret,
) -> Result<LinkPreview, GuiError> {
    blocking(move || {
        // It is kept before the vault is asked: a locked one is opened next,
        // and the code is not typed again.
        let links = app.state::<Links>();
        let mut slot = links.open();
        let link = slot.insert(CipiLink::open(link.expose(), code.expose())?);
        app.state::<Areas>()
            .with_vault(|v| link.preview(v.data()?, &LinkChoices::default(), now()))
    })
    .await
}

/// What the open link would do, with the user's choices.
#[tauri::command]
pub async fn vault_link_preview(
    app: AppHandle,
    choices: LinkChoices,
) -> Result<LinkPreview, GuiError> {
    blocking(move || {
        let links = app.state::<Links>();
        let slot = links.open();
        let link = slot.as_ref().ok_or_else(closed)?;
        app.state::<Areas>()
            .with_vault(|v| link.preview(v.data()?, &choices, now()))
    })
    .await
}

/// Saves what the preview said. The link stays open for its API and for the
/// clipboard, until `vault_link_close`.
#[tauri::command]
pub async fn vault_link_apply(
    app: AppHandle,
    choices: LinkChoices,
) -> Result<LinkOutcome, GuiError> {
    blocking(move || {
        let links = app.state::<Links>();
        let slot = links.open();
        let link = slot.as_ref().ok_or_else(closed)?;
        app.state::<Areas>()
            .change_vault(&app, |v| v.update(|data| link.apply(data, &choices, now())))
    })
    .await
}

#[tauri::command]
pub async fn vault_link_close(app: AppHandle) -> Result<(), GuiError> {
    blocking(move || {
        app.state::<Links>().close();
        Ok(())
    })
    .await
}

/// Whether the clipboard has the open link, or its code.
#[tauri::command]
pub async fn vault_link_on_clipboard(app: AppHandle) -> Result<bool, GuiError> {
    blocking(move || {
        let links = app.state::<Links>();
        let slot = links.open();
        let Some(link) = slot.as_ref() else {
            return Ok(false);
        };
        Ok(app.state::<Copier>().holds(|text| link.is_in(text)))
    })
    .await
}

/// Empties the clipboard, if it still has the open link or its code.
#[tauri::command]
pub async fn vault_link_clear_clipboard(app: AppHandle) -> Result<(), GuiError> {
    blocking(move || {
        let links = app.state::<Links>();
        let slot = links.open();
        let link = slot.as_ref().ok_or_else(closed)?;
        app.state::<Copier>().clear_if(|text| link.is_in(text))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_link_among_the_arguments_counts() {
        let args = |all: &[&str]| all.iter().map(|a| (*a).to_owned()).collect::<Vec<_>>();
        for (given, found) in [
            (args(&["cipi-desktop"]), None),
            (args(&["cipi-desktop", "--autostarted"]), None),
            (args(&["cipi-desktop", "https://example.com"]), None),
            (args(&["cipi://link/1/program"]), None),
            (
                args(&["cipi-desktop", "--x", "cipi://link/1/abc"]),
                Some("cipi://link/1/abc"),
            ),
            (
                args(&["cipi-desktop", &format!("cipi://{}", "a".repeat(MAX_LINK))]),
                None,
            ),
        ] {
            assert_eq!(among(&given), found);
        }
    }

    #[test]
    fn a_clicked_link_is_shown_once_and_the_last_one_wins() {
        keep("cipi://link/1/a");
        keep("cipi://link/1/b");
        keep(&"c".repeat(MAX_LINK + 1));
        assert_eq!(vault_link_arrived().as_deref(), Some("cipi://link/1/b"));
        assert_eq!(vault_link_arrived(), None);
    }
}
