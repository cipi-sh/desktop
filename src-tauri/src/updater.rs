//! Updates of Cipi for Mac — never without asking.
//!
//! A release build carries the public key of the update signatures (put in
//! by release.yml) and reads `latest.json` of the newest published GitHub
//! release. The interface asks at launch and every few hours (Settings →
//! Updates turns that off) and shows what is new; nothing is downloaded until
//! the person says so in a native dialog. Then the archive is downloaded,
//! its signature checked against the key, the app replaced and started
//! again — and cipid with it (agent.rs starts the new one when the version
//! it answers is not the app's).

use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The update the last check found, kept for the install that follows.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

/// Whether the updater configuration carries a public key: release builds
/// do, development and CI builds do not (and never look for updates).
pub fn has_pubkey(config: Option<&Value>) -> bool {
    config
        .and_then(|c| c.get("pubkey"))
        .and_then(Value::as_str)
        .map(|k| !k.trim().is_empty())
        .unwrap_or(false)
}

pub fn configured<R: Runtime>(app: &AppHandle<R>) -> bool {
    has_pubkey(app.config().plugins.0.get("updater"))
}

/// Release notes (Markdown, from CHANGELOG.md) as plain text for a native
/// dialog: no heading marks, bold or code ticks, at most `max` characters.
pub fn plain_notes(notes: &str, max: usize) -> String {
    let mut lines: Vec<String> = Vec::new();
    for raw in notes.lines() {
        let line = raw.trim_end();
        let text = line.trim_start().trim_start_matches('#').trim_start().replace("**", "").replace('`', "");
        let text = if line.trim_start().starts_with("- ") || line.trim_start().starts_with("* ") {
            format!("• {}", text[2..].trim_start())
        } else {
            text
        };
        if text.is_empty() && lines.last().map_or(true, |l| l.is_empty()) {
            continue;
        }
        lines.push(text);
    }
    while lines.last().is_some_and(|l| l.is_empty()) {
        lines.pop();
    }
    let joined = lines.join("\n");
    if joined.chars().count() <= max {
        return joined;
    }
    let cut: String = joined.chars().take(max).collect();
    let cut = cut.rsplit_once('\n').map(|(head, _)| head.to_string()).unwrap_or(cut);
    format!("{}\n…", cut.trim_end())
}

fn describe(update: &Update) -> Value {
    json!({
        "configured": true,
        "available": true,
        "version": update.version,
        "current": update.current_version,
        "notes": update.body.clone().unwrap_or_default(),
        "date": update.raw_json.get("pub_date").cloned().unwrap_or(Value::Null),
    })
}

fn message<R: Runtime>(app: &AppHandle<R>, kind: MessageDialogKind, title: &str, text: &str) {
    let mut dialog = app.dialog().message(text).title(title).kind(kind);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    dialog.blocking_show();
}

fn pending<R: Runtime>(app: &AppHandle<R>) -> Option<Update> {
    app.state::<Pending>().0.lock().ok().and_then(|p| p.clone())
}

fn keep<R: Runtime>(app: &AppHandle<R>, update: Option<Update>) {
    if let Ok(mut p) = app.state::<Pending>().0.lock() {
        *p = update;
    }
}

/// Asks the release feed for a newer version. In the background
/// (`interactive` false) only the interface hears of it, and shows it; from
/// the menu or Settings the answer is a dialog, and an update found is
/// offered right away.
pub async fn check<R: Runtime>(app: AppHandle<R>, interactive: bool) -> Result<Value, String> {
    let current = app.package_info().version.to_string();
    if !configured(&app) {
        if interactive {
            message(
                &app,
                MessageDialogKind::Info,
                "Updates are not set up in this build",
                &format!("Cipi {current} was built without the key that update signatures are checked with — a development build. Releases are on github.com/cipi-sh/desktop/releases."),
            );
        }
        return Ok(json!({ "configured": false, "available": false, "current": current }));
    }

    let found = match app.updater() {
        Ok(updater) => updater.check().await.map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    };
    match found {
        Err(e) => {
            if interactive {
                message(&app, MessageDialogKind::Error, "Could not check for updates", &e);
            }
            Err(e)
        }
        Ok(None) => {
            keep(&app, None);
            if interactive {
                message(&app, MessageDialogKind::Info, "Cipi is up to date", &format!("Version {current} is the newest."));
            }
            Ok(json!({ "configured": true, "available": false, "current": current }))
        }
        Ok(Some(update)) => {
            let info = describe(&update);
            keep(&app, Some(update));
            let _ = app.emit("update:available", info.clone());
            if interactive {
                install(app).await?;
            }
            Ok(info)
        }
    }
}

/// Installs the update the last check found — after a yes in a native
/// dialog that says what it is. Download progress goes to the interface as
/// `update:progress`; when it is in place the app starts again.
pub async fn install<R: Runtime>(app: AppHandle<R>) -> Result<Value, String> {
    let Some(update) = pending(&app) else {
        return Err("No update to install: check for updates first.".into());
    };

    let notes = plain_notes(update.body.as_deref().unwrap_or(""), 700);
    let text = format!(
        "Cipi {} is available — you have {}.\n\n{}{}Cipi restarts once it is installed. Your local sites and their settings stay; jobs keep running on the servers.",
        update.version,
        update.current_version,
        notes,
        if notes.is_empty() { "" } else { "\n\n" },
    );
    let mut dialog = app
        .dialog()
        .message(text)
        .title("Update Cipi")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("Install and Restart".into(), "Later".into()));
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    if !dialog.blocking_show() {
        return Ok(json!({ "installed": false }));
    }

    let _ = app.emit("update:progress", json!({ "stage": "downloading", "version": update.version, "downloaded": 0, "total": null }));
    let on_chunk = {
        let app = app.clone();
        let version = update.version.clone();
        let (mut downloaded, mut reported) = (0u64, 0u64);
        move |chunk: usize, total: Option<u64>| {
            downloaded += chunk as u64;
            // A few events per megabyte are enough for a progress bar.
            if downloaded - reported >= 256 * 1024 || Some(downloaded) == total {
                reported = downloaded;
                let _ = app.emit("update:progress", json!({ "stage": "downloading", "version": version, "downloaded": downloaded, "total": total }));
            }
        }
    };
    let on_done = {
        let app = app.clone();
        let version = update.version.clone();
        move || {
            let _ = app.emit("update:progress", json!({ "stage": "installing", "version": version }));
        }
    };

    if let Err(e) = update.download_and_install(on_chunk, on_done).await {
        let error = e.to_string();
        let _ = app.emit("update:progress", json!({ "stage": "failed", "version": update.version, "error": error }));
        message(
            &app,
            MessageDialogKind::Error,
            "The update was not installed",
            &format!("{error}\n\nCipi keeps running version {}.", update.current_version),
        );
        return Err(error);
    }

    let _ = app.emit("update:progress", json!({ "stage": "restarting", "version": update.version }));
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_build_with_a_key_updates() {
        assert!(!has_pubkey(None));
        assert!(!has_pubkey(Some(&json!({ "pubkey": "", "endpoints": [] }))));
        assert!(!has_pubkey(Some(&json!({ "pubkey": "  " }))));
        assert!(has_pubkey(Some(&json!({ "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWdu" }))));
    }

    #[test]
    fn notes_read_as_plain_text() {
        let md = "### Added\n\n- **Local**: sites on `.test`\n- Git manager\n\n\n### Fixed\n\n* A crash\n";
        assert_eq!(plain_notes(md, 500), "Added\n\n• Local: sites on .test\n• Git manager\n\nFixed\n\n• A crash");
    }

    #[test]
    fn long_notes_stop_at_a_line() {
        let md = "- one\n- two\n- three";
        assert_eq!(plain_notes(md, 12), "• one\n• two\n…");
    }
}
