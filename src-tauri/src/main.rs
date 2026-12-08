//! Cipi for Mac: a Tauri window around the interface (src/renderer) and
//! cipid, the Go daemon that holds the API tokens, runs the local
//! environment and the Git and connector work. This side stays small: the
//! window, the menu bar, deep links, and the bridge to cipid.

mod agent;
mod cipid;
mod commands;
mod menu;
mod updater;

use serde_json::Value;
use std::time::Duration;
use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;

/// cipi://apps, cipi://servers/2 … → the route of the matching page.
fn route_of(url: &str) -> String {
    let rest = url.trim_start_matches("cipi://").trim_start_matches('/');
    let rest = rest.trim_start_matches('#').trim_start_matches('/');
    format!("#/{rest}")
}

fn focus_main<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// cipid's events (servers-changed, dbupload:progress, local:*, git:*) to
/// the window, reconnecting when cipid restarts.
fn forward_events(app: tauri::AppHandle) {
    let version = app.package_info().version.to_string();
    std::thread::spawn(move || loop {
        let socket = cipid::socket_path();
        let _ = cipid::follow_events(&socket, |event, payload: Value| {
            let _ = app.emit(&event, payload);
        });
        std::thread::sleep(Duration::from_secs(1));
        if !cipid::is_up(&socket) {
            let _ = agent::ensure_running(&socket, &version);
        }
    });
}

fn main() {
    tauri::Builder::default()
        // First, so a second launch (or a cipi:// link) focuses this one.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(link) = argv.iter().find(|a| a.starts_with("cipi://")) {
                let _ = app.emit("navigate", route_of(link));
            }
            focus_main(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        // Driven from Rust only (updater.rs): every update is confirmed first.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::Pending::default())
        .invoke_handler(tauri::generate_handler![commands::ipc, commands::platform])
        .setup(|app| {
            let handle = app.handle().clone();

            if let Err(e) = agent::ensure_running(&cipid::socket_path(), &app.package_info().version.to_string()) {
                use tauri_plugin_dialog::DialogExt;
                app.dialog().message(format!("Cipi could not start its background service.\n\n{e}")).show(|_| {});
            }
            forward_events(handle.clone());

            app.set_menu(menu::build(&handle)?)?;
            app.on_menu_event(|app, event| menu::on_event(app, event));

            let links = handle.clone();
            app.deep_link().on_open_url(move |event| {
                if let Some(url) = event.urls().first() {
                    let _ = links.emit("navigate", route_of(url.as_str()));
                    focus_main(&links);
                }
            });

            if let Some(window) = app.get_webview_window("main") {
                let w = window.clone();
                window.on_window_event(move |event| match event {
                    // Closing the window hides it: the app (and cipid) keep running, the Dock reopens it.
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = w.hide();
                    }
                    WindowEvent::Focused(focused) => {
                        let _ = w.emit("window-focus", *focused);
                    }
                    WindowEvent::ThemeChanged(theme) => {
                        let _ = w.emit("system-theme", if *theme == tauri::Theme::Dark { "dark" } else { "light" });
                    }
                    _ => {}
                });
                let _ = window.show();
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Cipi")
        .run(|_app, _event| {
            // A Mac app stays in the Dock with no window: clicking it shows the window again.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows, .. } = _event {
                if !has_visible_windows {
                    focus_main(_app);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn routes_of_links() {
        assert_eq!(super::route_of("cipi://apps"), "#/apps");
        assert_eq!(super::route_of("cipi:///servers/2?tab=disk"), "#/servers/2?tab=disk");
    }
}
