//! The macOS menu bar: the usual app/edit/window menus plus Go, with ⌘1–⌘7
//! for the main pages. A menu item sends the interface a "navigate" (a
//! route) or a "command" event, as the Electron app did.

use tauri::menu::{AboutMetadata, Menu, MenuBuilder, MenuEvent, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Runtime};

fn item<R: Runtime>(app: &AppHandle<R>, id: &str, text: &str, accelerator: Option<&str>) -> tauri::Result<tauri::menu::MenuItem<R>> {
    let mut b = MenuItemBuilder::with_id(id, text);
    if let Some(a) = accelerator {
        b = b.accelerator(a);
    }
    b.build(app)
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let about = AboutMetadata {
        name: Some("Cipi".into()),
        copyright: Some("© Cipi — cipi.sh".into()),
        website: Some("https://cipi.sh".into()),
        ..Default::default()
    };
    let app_menu = SubmenuBuilder::new(app, "Cipi")
        .about(Some(about))
        .item(&item(app, "command:check-updates", "Check for Updates…", None)?)
        .separator()
        .item(&item(app, "go:#/settings", "Settings…", Some("CmdOrCtrl+,"))?)
        .item(&item(app, "command:install-cli", "Install Command Line Tool…", None)?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let file = SubmenuBuilder::new(app, "File")
        .item(&item(app, "command:new-app", "New App…", Some("CmdOrCtrl+N"))?)
        .item(&item(app, "command:add-server", "Add Server…", Some("CmdOrCtrl+Shift+N"))?)
        .item(&item(app, "command:link-site", "Link a Local Site…", Some("CmdOrCtrl+Shift+O"))?)
        .separator()
        .item(&item(app, "command:import-connections", "Import Connections…", None)?)
        .item(&item(app, "command:export-connections", "Export Connections…", None)?)
        .separator()
        .close_window()
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&item(app, "command:focus-search", "Find", Some("CmdOrCtrl+F"))?)
        .build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item(app, "command:refresh", "Refresh", Some("CmdOrCtrl+R"))?)
        .separator()
        .item(&item(app, "command:toggle-theme", "Toggle Appearance", Some("CmdOrCtrl+Shift+L"))?)
        .separator()
        .fullscreen()
        .build()?;

    let go = SubmenuBuilder::new(app, "Go")
        .item(&item(app, "go:#/dashboard", "Dashboard", Some("CmdOrCtrl+1"))?)
        .item(&item(app, "go:#/apps", "Apps", Some("CmdOrCtrl+2"))?)
        .item(&item(app, "go:#/databases", "Databases", Some("CmdOrCtrl+3"))?)
        .item(&item(app, "go:#/server", "Server", Some("CmdOrCtrl+4"))?)
        .item(&item(app, "go:#/connections", "Connections", Some("CmdOrCtrl+5"))?)
        .item(&item(app, "go:#/local", "Local", Some("CmdOrCtrl+6"))?)
        .item(&item(app, "go:#/git", "Git", Some("CmdOrCtrl+7"))?)
        .separator()
        .item(&item(app, "command:back", "Back", Some("CmdOrCtrl+["))?)
        .item(&item(app, "command:forward", "Forward", Some("CmdOrCtrl+]"))?)
        .build()?;

    let window = SubmenuBuilder::new(app, "Window").minimize().maximize().separator().close_window().build()?;

    let help = SubmenuBuilder::new(app, "Help")
        .item(&item(app, "open:https://cipi.sh/docs", "Cipi Documentation", None)?)
        .item(&item(app, "open:https://github.com/cipi-sh/desktop/issues", "Report an Issue", None)?)
        .build()?;

    MenuBuilder::new(app)
        .item(&app_menu)
        .item(&file)
        .item(&edit)
        .item(&view)
        .item(&go)
        .item(&window)
        .item(&help)
        .build()
}

/// What a click on a menu item does.
pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    let id: &str = event.id().as_ref();
    if let Some(route) = id.strip_prefix("go:") {
        let _ = app.emit("navigate", route);
    } else if let Some(command) = id.strip_prefix("command:") {
        if command == "install-cli" {
            crate::commands::install_cli(app);
        } else if command == "check-updates" {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::updater::check(app, true).await;
            });
        } else {
            let _ = app.emit("command", command);
        }
    } else if let Some(url) = id.strip_prefix("open:") {
        use tauri_plugin_opener::OpenerExt;
        let _ = app.opener().open_url(url, None::<&str>);
    }
}
