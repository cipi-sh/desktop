//! The two commands the interface calls. `ipc` forwards a channel to cipid,
//! which holds the API tokens; `platform` answers the channels that need the
//! window or macOS itself — dialogs, clipboard, notifications, Dock badge,
//! appearance. The renderer never sees a token.

use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::cipid;

fn arg<'a>(args: &'a Value, key: &str) -> &'a Value {
    args.get(key).unwrap_or(&Value::Null)
}

fn text(args: &Value, key: &str) -> String {
    arg(args, key).as_str().unwrap_or_default().to_string()
}

/// A channel of cipid (servers:*, api:*, settings:*, local:*, git:*, connectors:*…).
#[tauri::command]
pub async fn ipc(channel: String, args: Option<Value>) -> Result<Value, String> {
    let args = args.unwrap_or(json!({}));
    tauri::async_runtime::spawn_blocking(move || cipid::ipc(&cipid::socket_path(), &channel, &args))
        .await
        .map_err(|e| e.to_string())?
}

/// A channel the window answers itself.
#[tauri::command]
pub async fn platform(app: AppHandle, window: WebviewWindow, channel: String, args: Option<Value>) -> Result<Value, String> {
    let args = args.unwrap_or(json!({}));
    match channel.as_str() {
        "app:info" => {
            let daemon = cipid::ipc(&cipid::socket_path(), "daemon:info", &json!({})).unwrap_or(Value::Null);
            Ok(json!({
                "version": app.package_info().version.to_string(),
                "shell": format!("Tauri {}", tauri::VERSION),
                "daemon": daemon,
                "platform": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "encryption": "keychain",
                "dataPath": daemon.get("dataPath").cloned().unwrap_or(Value::Null),
                "isDev": cfg!(debug_assertions),
            }))
        }
        "shell:open" => {
            let url = text(&args, "url");
            if url.starts_with("https://") || url.starts_with("http://") {
                app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())?;
            }
            Ok(Value::Null)
        }
        "shell:reveal" => {
            let path = text(&args, "path");
            if !path.is_empty() {
                app.opener().reveal_item_in_dir(PathBuf::from(path)).map_err(|e| e.to_string())?;
            }
            Ok(Value::Null)
        }
        "clipboard:write" => {
            app.clipboard().write_text(text(&args, "text")).map_err(|e| e.to_string())?;
            Ok(json!(true))
        }
        "dialog:confirm" => {
            let message = match text(&args, "message") {
                m if m.is_empty() => "Are you sure?".to_string(),
                m => m,
            };
            let detail = text(&args, "detail");
            let label = match text(&args, "label") {
                l if l.is_empty() => "Continue".to_string(),
                l => l,
            };
            let danger = arg(&args, "danger").as_bool().unwrap_or(false);
            let body = if detail.is_empty() { message.clone() } else { format!("{message}\n\n{detail}") };
            let ok = app
                .dialog()
                .message(body)
                .parent(&window)
                .kind(if danger { MessageDialogKind::Warning } else { MessageDialogKind::Info })
                .buttons(MessageDialogButtons::OkCancelCustom(label, "Cancel".into()))
                .blocking_show();
            Ok(json!(ok))
        }
        "dialog:open-dump" => {
            let picked = app
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Choose a database dump")
                .add_filter("SQL dumps", &["sql", "gz"])
                .blocking_pick_file();
            let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(Value::Null) };
            let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            Ok(json!({
                "path": path.to_string_lossy(),
                "name": path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
                "size": size,
            }))
        }
        "dialog:open-folder" => {
            let title = match text(&args, "title") {
                t if t.is_empty() => "Choose a folder".to_string(),
                t => t,
            };
            let picked = app.dialog().file().set_parent(&window).set_title(title).blocking_pick_folder();
            Ok(picked.and_then(|p| p.into_path().ok()).map(|p| json!(p.to_string_lossy())).unwrap_or(Value::Null))
        }
        "dialog:export-connections" => {
            let picked = app
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Export connections")
                .set_file_name("cipi-connections.json")
                .add_filter("JSON", &["json"])
                .blocking_save_file();
            let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(json!(false)) };
            let servers = cipid::ipc(&cipid::socket_path(), "servers:export", &json!({}))?;
            let data = serde_json::to_string_pretty(&json!({ "cipi": "connections", "version": 1, "servers": servers })).map_err(|e| e.to_string())?;
            std::fs::write(&path, data).map_err(|e| e.to_string())?;
            Ok(json!(true))
        }
        "dialog:import-connections" => {
            let picked = app
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Import connections")
                .add_filter("JSON", &["json"])
                .blocking_pick_file();
            let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(Value::Null) };
            let parsed: Result<Value, String> = std::fs::read_to_string(&path)
                .map_err(|e| e.to_string())
                .and_then(|t| serde_json::from_str(&t).map_err(|e| e.to_string()));
            match parsed {
                Ok(data) => {
                    let list = if data.is_array() { data } else { data.get("servers").cloned().unwrap_or(Value::Null) };
                    cipid::ipc(&cipid::socket_path(), "servers:import", &json!({ "list": list }))
                }
                Err(e) => Ok(json!({ "added": 0, "error": format!("Not a connections file: {e}") })),
            }
        }
        "notify" => {
            let settings = cipid::ipc(&cipid::socket_path(), "settings:get", &json!({})).unwrap_or(Value::Null);
            if settings.get("notifyJobs").and_then(Value::as_bool) == Some(false) {
                return Ok(json!(false));
            }
            let force = arg(&args, "force").as_bool().unwrap_or(false);
            if !force && window.is_focused().unwrap_or(false) {
                return Ok(json!(false));
            }
            let title = match text(&args, "title") {
                t if t.is_empty() => "Cipi".to_string(),
                t => t,
            };
            app.notification().builder().title(title).body(text(&args, "body")).show().map_err(|e| e.to_string())?;
            Ok(json!(true))
        }
        "badge" => {
            let count = arg(&args, "count").as_i64().unwrap_or(0);
            window.set_badge_count(if count > 0 { Some(count) } else { None }).map_err(|e| e.to_string())?;
            Ok(json!(true))
        }
        "theme:set" => {
            let theme = match text(&args, "theme").as_str() {
                "light" => Some(tauri::Theme::Light),
                "dark" => Some(tauri::Theme::Dark),
                _ => None,
            };
            window.set_theme(theme).map_err(|e| e.to_string())?;
            let now = window.theme().unwrap_or(tauri::Theme::Light);
            Ok(json!(if now == tauri::Theme::Dark { "dark" } else { "light" }))
        }
        // Updates (updater.rs): a check, then an install the person confirms.
        "update:check" => crate::updater::check(app.clone(), arg(&args, "interactive").as_bool().unwrap_or(false)).await,
        "update:install" => crate::updater::install(app.clone()).await,
        _ => Err(format!("Unknown channel {channel}")),
    }
}

/// Menu → Install Command Line Tool: links the bundled cipi-cli into
/// /usr/local/bin (macOS asks for an administrator password once).
pub fn install_cli<R: Runtime>(app: &AppHandle<R>) {
    let Some(cli) = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.join("cipi-cli"))) else { return };
    if !cli.exists() {
        return;
    }
    let script = format!(
        "do shell script \"mkdir -p /usr/local/bin && ln -sf '{}' /usr/local/bin/cipi-cli\" with administrator privileges",
        cli.to_string_lossy().replace('\'', "")
    );
    let done = std::process::Command::new("/usr/bin/osascript").args(["-e", &script]).status().map(|s| s.success()).unwrap_or(false);
    let message = if done {
        "cipi-cli is installed in /usr/local/bin. Try: cipi-cli local status"
    } else {
        "cipi-cli was not installed."
    };
    if let Some(window) = app.get_webview_window("main") {
        app.dialog().message(message).parent(&window).kind(MessageDialogKind::Info).show(|_| {});
    }
}
