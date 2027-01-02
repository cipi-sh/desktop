// Hide the extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod areas;
mod autostart;
mod commands;
mod daemon;
mod elevate;
mod error;
mod ipc;
#[cfg(target_os = "macos")]
mod launch_probe;
#[cfg(target_os = "linux")]
mod linux_gfx;
mod logging;
#[cfg(target_os = "macos")]
mod mac_trust;
#[cfg(target_os = "macos")]
mod mac_zoom;
mod mail_window;
mod previous;
#[cfg(target_os = "macos")]
mod smappservice;
mod tray;
mod tray_panel;
mod window_fit;

#[cfg(target_os = "macos")]
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

/// Launch arg the GUI's autostart entry carries (so a login-launched process is
/// distinguishable from a manual open). `tauri-plugin-autostart` fixes the args
/// at `init()` - they can't vary per `enable()` - so this is a constant marker;
/// the *minimized* preference is read separately from `gui-settings.json`.
const AUTOSTART_ARG: &str = "--autostarted";

fn main() {
    // A browser starts this program to ask for the passwords of a page.
    if areas::vault::browser::ran_as_host() {
        return;
    }
    #[cfg(target_os = "linux")]
    let nv_explicit_sync_off = linux_gfx::apply();

    logging::init();

    #[cfg(target_os = "linux")]
    {
        if nv_explicit_sync_off {
            tracing::info!(
                "NVIDIA + Wayland detected: set {}=1 to avoid the WebKitGTK Error 71 crash",
                linux_gfx::NV_EXPLICIT_SYNC_VAR
            );
        }
        glib::set_prgname(Some("cipi-desktop"));
        glib::set_application_name("Cipi");
    }

    #[cfg(target_os = "macos")]
    launch_probe::install_launch_probe();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            match areas::vault::link::among(&args) {
                Some(link) => areas::vault::link::arrive(app, link),
                None => show_main(app),
            }
            tray::spawn_launch_update_check(app.clone());
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART_ARG]),
        ))
        .invoke_handler(tauri::generate_handler![
            commands::ping,
            commands::list_sites,
            commands::park,
            commands::link,
            commands::unlink,
            commands::suggest_site_name,
            commands::list_parked,
            commands::unpark,
            commands::set_php,
            commands::clear_php,
            commands::set_secure,
            commands::set_web_root,
            commands::add_domain,
            commands::remove_domain,
            commands::set_primary_domain,
            commands::reset_domains,
            commands::list_proxies,
            commands::add_proxy,
            commands::remove_proxy,
            commands::add_proxy_rule,
            commands::remove_proxy_rule,
            commands::update_proxy,
            commands::update_proxy_rule,
            commands::list_routes,
            commands::add_route_rule,
            commands::remove_route_rule,
            commands::list_response_headers,
            commands::set_response_header,
            commands::remove_response_header,
            commands::project_config_draft,
            commands::apply_project_config,
            commands::migration_preview,
            commands::migration_candidates,
            commands::migration_plan,
            commands::apply_migration,
            commands::export_project_config,
            commands::list_site_processes,
            commands::start_site_processes,
            commands::stop_site_processes,
            commands::restart_site_process,
            commands::site_process_logs,
            commands::add_site_process,
            commands::update_site_process,
            commands::remove_site_process,
            commands::set_site_process_settings,
            commands::get_site_process_defaults,
            commands::set_site_process_defaults,
            commands::set_laravel_rust_server,
            commands::laravel_rust_status,
            commands::set_laravel_go_server,
            commands::laravel_go_status,
            commands::list_groups,
            commands::create_group,
            commands::delete_group,
            commands::set_group_order,
            commands::set_site_group,
            commands::set_site_favourite,
            commands::rename_group,
            commands::list_php,
            commands::check_php_updates,
            commands::available_php,
            commands::install_php,
            commands::install_php_streamed,
            commands::set_default_php,
            commands::update_php,
            commands::check_updates,
            commands::cached_update_status,
            commands::set_update_channel,
            commands::apply_update,
            commands::set_php_settings,
            commands::set_php_version_settings,
            commands::set_php_directives,
            commands::set_php_pool_settings,
            commands::set_xdebug,
            commands::list_php_extensions,
            commands::add_php_extension,
            commands::remove_php_extension,
            commands::restart_php,
            commands::php_logs,
            commands::restart_all_php,
            commands::uninstall_php,
            commands::restart_daemon,
            commands::set_lan_enabled,
            commands::mint_remote_setup_code,
            commands::list_lan_sites,
            commands::set_site_lan,
            commands::qr_svg,
            commands::list_services,
            commands::available_services,
            commands::available_wordpress_versions,
            commands::mint_wordpress_login_token,
            commands::set_wordpress_auto_login,
            commands::set_front_controller,
            commands::wordpress_admin_users,
            commands::install_service,
            commands::change_service_version,
            commands::uninstall_service,
            commands::start_service,
            commands::stop_service,
            commands::restart_service,
            commands::set_service_port,
            commands::set_service_overrides,
            commands::service_overrides,
            commands::service_logs,
            commands::addable_service_types,
            commands::add_service,
            commands::remove_service,
            commands::set_service_autostart,
            commands::set_service_site,
            commands::create_database,
            commands::list_databases,
            commands::open_adminer,
            commands::set_web_tool_domain,
            commands::drop_database,
            commands::backup_database,
            commands::restore_database,
            commands::create_db_snapshot,
            commands::list_db_snapshots,
            commands::restore_db_snapshot,
            commands::delete_db_snapshot,
            commands::import_database,
            commands::set_db_snapshot_keep,
            commands::list_buckets,
            commands::create_bucket,
            commands::drop_bucket,
            commands::bucket_stats,
            commands::s3_credentials,
            commands::list_mails,
            commands::get_mail,
            commands::clear_mails,
            commands::delete_mails,
            commands::mark_mails_read,
            commands::set_mail_port,
            commands::set_fallback_ports,
            commands::set_dns_port,
            commands::set_mail_enabled,
            commands::set_symlink_protection,
            commands::set_mcp_enabled,
            commands::get_network_settings,
            commands::set_network_settings,
            commands::test_network,
            mail_window::show_mails_window,
            commands::status,
            commands::diagnose,
            commands::doctor_fix,
            commands::daemon_info,
            commands::protocol_version,
            commands::host_platform,
            commands::elevate,
            commands::elevate_all,
            commands::elevate_resolver_ports,
            commands::unelevate,
            commands::check_tld,
            commands::change_tld,
            commands::trust_ca,
            commands::untrust_ca,
            commands::list_dumps,
            commands::clear_dumps,
            commands::delete_dump,
            commands::set_dumps_enabled,
            commands::set_dumps_persist,
            commands::set_dumps_port,
            commands::set_dump_feature,
            commands::dumps_status,
            commands::insights_status,
            commands::set_insights_enabled,
            commands::set_insights_every,
            commands::insights_across,
            commands::set_insights_thresholds,
            commands::insights_overview,
            commands::list_insights_requests,
            commands::get_insights_request,
            commands::dismiss_insights_issue,
            commands::clear_insights,
            commands::list_tools,
            commands::composer_versions,
            commands::terminal_commands,
            commands::check_tool_updates,
            commands::install_tool,
            commands::uninstall_tool,
            commands::install_tool_streamed,
            commands::list_node,
            commands::available_node,
            commands::install_node_streamed,
            commands::uninstall_node,
            commands::set_node_version,
            commands::clear_node_version,
            commands::node_site,
            commands::node_sites,
            commands::release_notes,
            commands::contributors,
            commands::start_quick_tunnel,
            commands::stop_tunnel,
            commands::tunnel_status,
            commands::cloudflared_login,
            commands::create_named_tunnel,
            commands::delete_named_tunnel,
            commands::list_named_tunnels,
            commands::route_tunnel_dns,
            commands::set_site_tunnel,
            commands::set_tunnel_password,
            commands::list_tunnel_providers,
            commands::set_ngrok_authtoken,
            commands::set_ngrok_domain,
            commands::enable_zrok,
            commands::disable_zrok,
            commands::set_default_tunnel_provider,
            commands::open_terminal,
            commands::open_in_default,
            commands::open_in_ide,
            commands::start_named_tunnel,
            commands::stop_named_tunnel,
            commands::create_site,
            commands::job_status,
            commands::job_cancel,
            commands::run_tinker,
            commands::list_packages,
            commands::change_package,
            commands::run_package_command,
            commands::save_mail_attachment,
            show_dumps_window,
            toggle_window_zoom,
            tray_panel::hide_tray_panel,
            tray_panel::open_main_from_panel,
            daemon::daemon_installed,
            daemon::daemon_diagnostics,
            daemon::start_daemon,
            daemon::stop_daemon,
            daemon::cli_path_status,
            daemon::install_cli_to_path,
            daemon::remove_cli_from_path,
            daemon::open_login_items,
            autostart::get_autostart,
            autostart::set_autostart_daemon,
            autostart::set_autostart_gui,
            autostart::set_gui_minimized,
            autostart::get_app_lifecycle,
            autostart::set_start_daemon_with_app,
            autostart::set_stop_daemon_on_quit,
            autostart::set_gui_maximized,
            commands::get_installed_ides,
            autostart::get_tray_icon_variant,
            autostart::set_tray_icon_variant,
            autostart::get_title_bar_style,
            autostart::set_title_bar_style,
            autostart::get_preferred_ide,
            autostart::set_preferred_ide,
            autostart::get_site_ide_overrides,
            autostart::set_site_ide_override,
            autostart::setup_state,
            autostart::mark_onboarded,
            autostart::daemon_version_conflict,
            autostart::daemon_self_repair_busy,
            logging::gui_log,
            logging::get_gui_logs,
            logging::get_diagnostics,
            previous::previous_setup,
            areas::vault::browser::browsers_view,
            areas::vault::browser::browsers_turn,
            areas::vault::browser::browsers_decide,
            areas::vault::browser::browsers_remove,
            areas::vault::browser::browsers_open,
            areas::vault::vault_status,
            areas::vault::vault_unlock,
            areas::vault::vault_lock,
            areas::vault::vault_set_password,
            areas::vault::vault_start_over,
            areas::vault::vault_contents,
            areas::vault::vault_item,
            areas::vault::vault_save_item,
            areas::vault::vault_duplicate_item,
            areas::vault::vault_set_favorite,
            areas::vault::vault_trash_items,
            areas::vault::vault_restore_items,
            areas::vault::vault_purge_items,
            areas::vault::vault_exists,
            areas::vault::vault_active,
            areas::vault::vault_view,
            areas::vault::vault_copy,
            areas::vault::vault_copy_secret,
            areas::vault::vault_reveal,
            areas::vault::vault_touch,
            areas::vault::vault_code,
            areas::vault::vault_copy_code,
            areas::vault::vault_check_totp,
            areas::vault::vault_generate,
            areas::vault::vault_strength,
            areas::vault::vault_key_facts,
            areas::vault::vault_read_key,
            areas::vault::vault_move_items,
            areas::vault::vault_tag_items,
            areas::vault::vault_rename_folder,
            areas::vault::vault_save_project,
            areas::vault::vault_order_projects,
            areas::vault::vault_remove_project,
            areas::vault::vault_settings,
            areas::vault::vault_save_settings,
            areas::vault::link::vault_link_arrived,
            areas::vault::link::vault_link_check,
            areas::vault::link::vault_link_open,
            areas::vault::link::vault_link_preview,
            areas::vault::link::vault_link_apply,
            areas::vault::link::vault_link_close,
            areas::vault::link::vault_link_on_clipboard,
            areas::vault::link::vault_link_clear_clipboard,
            areas::vault::transfer::vault_import_open,
            areas::vault::transfer::vault_import_state,
            areas::vault::transfer::vault_import_passphrase,
            areas::vault::transfer::vault_import_columns,
            areas::vault::transfer::vault_import_arrange,
            areas::vault::transfer::vault_import_choose,
            areas::vault::transfer::vault_import_apply,
            areas::vault::transfer::vault_import_cancel,
            areas::vault::transfer::vault_import_delete_file,
            areas::vault::transfer::vault_export_backup,
            areas::vault::transfer::vault_export_plain,
            areas::site_code::site_php_check,
            areas::site_navigate::site_code_ready,
            areas::site_navigate::site_code_about,
            areas::site_navigate::site_code_uses,
            areas::site_navigate::site_code_tree,
            areas::site_navigate::site_code_implementations,
            areas::site_navigate::site_code_complete,
            areas::site_navigate::site_code_outline,
            areas::site_navigate::site_code_symbols,
            areas::site_navigate::site_code_actions,
            areas::site_navigate::site_code_plan,
            areas::site_navigate::site_code_apply,
            areas::site_navigate::site_code_undo,
            areas::site_navigate::site_open_outside,
            areas::site_format::site_file_format,
            areas::site_format::site_formatters,
            areas::site_files::site_files_look,
            areas::site_files::site_files_all,
            areas::site_files::site_files_search,
            areas::site_files::site_files_replace,
            areas::site_files::site_file_read,
            areas::site_files::site_file_bytes,
            areas::site_files::site_file_write,
            areas::site_files::site_file_put,
            areas::site_files::site_file_make,
            areas::site_files::site_file_rename,
            areas::site_files::site_file_trash,
            areas::site_keep::site_keep,
            areas::site_keep::site_keep_changes,
            areas::site_keep::site_keep_file,
            areas::site_keep::site_keep_restore,
            areas::site_run::site_run,
            areas::site_run::site_run_stop,
            areas::observe::observe_apps,
            areas::observe::observe_faults,
            areas::observe::observe_logs,
            areas::observe::observe_log,
            areas::observe::observe_entry,
            areas::observe::observe_empty_log,
            areas::observe::observe_machine,
            areas::security::security_state,
            areas::security::security_scan,
            areas::security::security_stop,
            areas::security::security_watch,
            areas::security::security_ignore,
            areas::security::security_seen,
            areas::docs::docs_read,
            areas::docs::docs_beside,
            areas::docs::docs_take,
            areas::docs::docs_git,
            areas::docs::docs_history,
            areas::docs::docs_version,
            areas::docs::docs_commit,
            areas::briefs::briefs_read,
            areas::briefs::briefs_loose,
            areas::briefs::brief_new,
            areas::briefs::brief_give,
            areas::briefs::brief_take,
            areas::briefs::brief_trash,
            areas::briefs::brief_git,
            areas::briefs::brief_git_set,
            areas::images::images_in_site,
            areas::images::images_look,
            areas::images::images_read,
            areas::images::images_write,
            areas::images::images_trash,
            areas::images::images_encode,
            areas::images::images_finder,
            areas::images::images_cut,
            areas::api::api_send,
            areas::api::api_stop,
            areas::api::api_load,
            areas::api::api_save,
            areas::api::api_read_file,
            areas::api::api_write_file,
            areas::local_ai::local_ai_view,
            areas::local_ai::local_ai_look,
            areas::local_ai::local_ai_get,
            areas::local_ai::local_ai_stop,
            areas::local_ai::local_ai_remove,
            areas::local_ai::local_ai_try,
            areas::local_ai::local_ai_free,
            areas::local_ai::local_ai_remove_runner,
            areas::assistants::assistants_overview,
            areas::assistants::assistant_account_add,
            areas::assistants::assistant_account_remove,
            areas::assistants::assistant_sign,
            areas::assistants::assistant_models,
            areas::assistants::assistant_start,
            areas::assistants::assistant_tell,
            areas::assistants::assistant_done,
            areas::assistants::assistant_stop,
            areas::assistants::assistant_chats,
            areas::assistants::assistant_chat,
            areas::assistants::assistant_chat_save,
            areas::assistants::assistant_chat_remove,
            areas::assistants::assistant_attach,
            areas::mcp::mcp_list,
            areas::mcp::mcp_read,
            areas::mcp::mcp_choose,
            areas::mcp::mcp_save,
            areas::mcp::mcp_remove,
            areas::mcp::mcp_turn,
            areas::mcp::mcp_free,
            areas::mcp::mcp_allow,
            areas::mcp::mcp_move,
            areas::mcp::mcp_try,
            areas::mcp::mcp_sign,
            areas::mcp::mcp_sign_stop,
            areas::mcp::mcp_sign_out,
            areas::mcp::mcp_around,
            areas::mcp::mcp_import,
            areas::local_shell::local_shell_open,
            areas::local_shell::local_shell_write,
            areas::local_shell::local_shell_resize,
            areas::local_shell::local_shell_ack,
            areas::local_shell::local_shell_close,
            areas::toolbox::toolbox_request,
            areas::toolbox::toolbox_certificate,
            areas::toolbox::toolbox_dns,
            areas::toolbox::toolbox_registration,
            areas::toolbox::toolbox_lifecycle,
            areas::toolbox::toolbox_knock,
            areas::toolbox::toolbox_listening,
            areas::toolbox::toolbox_password_hash,
            areas::toolbox::toolbox_password_verify,
            areas::toolbox::toolbox_project,
            areas::toolbox::toolbox_audit,
            areas::git::git_repositories,
            areas::git::git_add,
            areas::git::git_init,
            areas::git::git_forget,
            areas::git::git_trust,
            areas::git::git_summary,
            areas::git::git_snapshot,
            areas::git::git_branches,
            areas::git::git_log,
            areas::git::git_commit,
            areas::git::git_diff,
            areas::git::git_stashes,
            areas::git::git_stash_files,
            areas::git::git_conflict,
            areas::git::git_compare,
            areas::git::git_act,
            areas::git::git_clone,
            areas::git::git_cancel,
            areas::git::git_open_in_ide,
            areas::connectors::connectors_state,
            areas::connectors::connectors_catalog,
            areas::connectors::connectors_sections,
            areas::connectors::connectors_values,
            areas::connectors::connectors_save,
            areas::connectors::connectors_verify,
            areas::connectors::connectors_remove,
            areas::connectors::connectors_ask,
            areas::connectors::connectors_servers,
            areas::secret_store,
            areas::servers::servers_list,
            areas::servers::servers_test,
            areas::servers::servers_add,
            areas::servers::servers_add_linked,
            areas::servers::servers_edit,
            areas::servers::servers_remove,
            areas::servers::servers_reorder,
            areas::servers::servers_pause,
            areas::servers::servers_importable,
            areas::servers::servers_import,
            areas::servers::servers_request,
            areas::servers::servers_dump_info,
            areas::servers::servers_upload_dump,
            areas::servers::servers_cancel_upload,
            areas::servers::servers_download,
            areas::servers::servers_save_text,
            areas::db::db_open,
            areas::db::db_close,
            areas::db::db_test,
            areas::db::db_link,
            areas::db::db_copy_link,
            areas::db::db_ssh,
            areas::db::db_queries,
            areas::db::db_save_query,
            areas::db::db_delete_query,
            areas::db::sql::db_databases,
            areas::db::sql::db_objects,
            areas::db::sql::db_names,
            areas::db::sql::db_diagram,
            areas::db::sql::db_suggest_masks,
            areas::db::sql::db_users,
            areas::db::sql::db_table,
            areas::db::sql::db_definition,
            areas::db::sql::db_page,
            areas::db::sql::db_count,
            areas::db::sql::db_cell,
            areas::db::sql::db_review,
            areas::db::sql::db_change,
            areas::db::sql::db_plan,
            areas::db::sql::db_read_script,
            areas::db::sql::db_explain,
            areas::db::sql::db_run,
            areas::db::sql::db_cancel,
            areas::db::sql::db_close_lane,
            areas::db::redis::redis_databases,
            areas::db::redis::redis_info,
            areas::db::redis::redis_scan,
            areas::db::redis::redis_entries,
            areas::db::redis::redis_entry,
            areas::db::redis::redis_edit,
            areas::db::redis::redis_delete,
            areas::db::redis::redis_risk,
            areas::db::redis::redis_complete,
            areas::db::redis::redis_console,
            areas::db::jobs::db_start,
            areas::db::jobs::db_jobs,
            areas::db::jobs::db_stop_job,
            areas::db::jobs::db_forget_job,
            areas::db::jobs::db_inspect,
            areas::db::jobs::db_preview_csv,
            areas::ssh::ssh_connect,
            areas::ssh::ssh_test,
            areas::ssh::ssh_answer,
            areas::ssh::ssh_cancel,
            areas::ssh::ssh_disconnect,
            areas::ssh::ssh_disconnect_all,
            areas::ssh::book::ssh_book,
            areas::ssh::book::ssh_trust_host,
            areas::ssh::book::ssh_forget_host,
            areas::ssh::book::ssh_save_snippet,
            areas::ssh::book::ssh_delete_snippet,
            areas::ssh::book::ssh_config_hosts,
            areas::ssh::book::ssh_config_import,
            areas::ssh::keys::ssh_generate_key,
            areas::ssh::keys::ssh_import_key,
            areas::ssh::keys::ssh_install_key,
            areas::ssh::keys::ssh_ways_in,
            areas::ssh::shells::ssh_shell_open,
            areas::ssh::shells::ssh_shell_write,
            areas::ssh::shells::ssh_shell_resize,
            areas::ssh::shells::ssh_shell_ack,
            areas::ssh::shells::ssh_shell_close,
            areas::ssh::files::ssh_files_list,
            areas::ssh::files::ssh_files_create,
            areas::ssh::files::ssh_files_rename,
            areas::ssh::files::ssh_files_mode,
            areas::ssh::files::ssh_files_read,
            areas::ssh::files::ssh_files_write,
            areas::ssh::files::ssh_files_taken,
            areas::ssh::files::ssh_local_taken,
            areas::ssh::files::ssh_transfer_start,
            areas::ssh::files::ssh_transfer_cancel,
        ])
        .setup(setup_app)
        // Cmd+W and Cmd+M on a borderless/transparent window: AppKit's
        // performClose: / performMiniaturize: no-op (no closable/miniaturizable
        // style mask), so the custom menu items route here and call the Tauri
        // APIs directly. close() hits the CloseRequested handler below; minimize()
        // works the same as the titlebar control.
        .on_menu_event(|app, event| {
            let id = event.id.as_ref();
            if id != "close-window" && id != "minimize-window" {
                return;
            }
            if let Some(win) = focused_webview_window(app) {
                match id {
                    "close-window" => {
                        let _ = win.close();
                    }
                    "minimize-window" => {
                        let _ = win.minimize();
                    }
                    _ => {}
                }
            }
        })
        // Close-to-tray: hide instead of quitting; the tray's Quit item exits. The
        // tray panel also hides when it loses focus.
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == tray_panel::PANEL_LABEL {
                    tray_panel::dismiss(window.app_handle());
                } else {
                    let _ = window.hide();
                    if window.label() == "main" {
                        set_dock_visible(window.app_handle(), false);
                    }
                }
                api.prevent_close();
            }
            WindowEvent::Focused(false) if window.label() == tray_panel::PANEL_LABEL => {
                tray_panel::hide_on_blur(window);
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            eprintln!("cipi-desktop: fatal error while running: {e}");
            std::process::exit(1);
        })
        .run(|app, event| match event {
            tauri::RunEvent::Exit => {
                areas::vault::stop(app);
                areas::vault::browser::stop();
                areas::local_ai::stop(app);
                daemon::stop_on_exit();
            }
            // macOS opens a link this way, whether the app was running or not.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                if let Some(url) = urls.iter().find(|url| url.scheme() == "cipi") {
                    areas::vault::link::arrive(app, url.as_str());
                }
            }
            _ => {}
        });
}

/// One-time app setup, pulled out of `main`'s builder chain: window icon, the
/// Linux zoom-disable workaround, the tray, and initial window visibility.
fn setup_app(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    set_main_window_icon(app);
    app.manage(areas::Areas::new(areas_dir(app)?));
    areas::vault::start(app.handle());
    let args: Vec<String> = std::env::args().collect();
    if let Some(link) = areas::vault::link::among(&args) {
        areas::vault::link::keep(link);
    }
    areas::vault::browser::start(app.handle());
    areas::security::start(app.handle());
    #[cfg(target_os = "linux")]
    disable_webview_zoom(app);
    #[cfg(target_os = "macos")]
    app.set_menu(build_app_menu(app.handle())?)?;
    tray::build_tray(app.handle())?;
    tray::spawn_tray_poller(app.handle().clone());
    tray::spawn_launch_update_check(app.handle().clone());
    show_initial_window(app);
    #[cfg(target_os = "macos")]
    {
        let app_handle = app.handle().clone();
        std::thread::spawn(move || {
            use std::sync::atomic::Ordering;
            use tauri::Emitter;

            previous::retire_agent(autostart::uid());
            autostart::migrate_gui_login_if_needed();
            autostart::DAEMON_SELF_REPAIR_BUSY.store(true, Ordering::SeqCst);
            let _ = app_handle.emit("daemon-self-repair", true);
            autostart::ensure_daemon_registration_retrying();
            autostart::DAEMON_SELF_REPAIR_BUSY.store(false, Ordering::SeqCst);
            let _ = app_handle.emit("daemon-self-repair", false);
        });
    }
    Ok(())
}

/// Where the areas keep their files: beside the daemon's data, or in Tauri's
/// own folder if the platform's cannot be told.
fn areas_dir(app: &tauri::App) -> tauri::Result<std::path::PathBuf> {
    match autostart::resolve_dirs() {
        Some(dirs) => Ok(dirs.data.join("desktop")),
        None => app.path().app_data_dir(),
    }
}

/// Build the macOS application menu.
///
/// Mirrors Tauri's default macOS menu but replaces the predefined Close with a
/// custom `close-window` item (Cmd+W). The predefined Close fires AppKit's
/// `performClose:`, which our borderless transparent windows ignore (no closable
/// style mask), so Cmd+W routes through `window.close()` in `on_menu_event`
/// instead, giving the same close-to-tray gesture as the titlebar button.
#[cfg(target_os = "macos")]
fn build_app_menu(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    use cipi_i18n::tr;
    let lang = cipi_core::Language::En;
    let pkg = app.package_info();
    let config = app.config();
    let about = AboutMetadata {
        name: Some(pkg.name.clone()),
        version: Some(pkg.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config.bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };

    // Custom Cmd+W / Cmd+M items (handled in on_menu_event): the predefined
    // Close/Minimize no-op on our borderless windows, so these route to the Tauri
    // close()/minimize() APIs instead.
    let close = MenuItem::with_id(
        app,
        "close-window",
        tr!(lang, "desktop-menu-close"),
        true,
        Some("CmdOrCtrl+W"),
    )?;
    let minimize = MenuItem::with_id(
        app,
        "minimize-window",
        tr!(lang, "desktop-menu-minimize"),
        true,
        Some("CmdOrCtrl+M"),
    )?;
    let app_name = pkg.name.clone();

    let app_menu = Submenu::with_items(
        app,
        pkg.name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(
                app,
                Some(&tr!(lang, "desktop-menu-about", app = app_name.as_str())),
                Some(about),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some(&tr!(lang, "desktop-menu-services")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(
                app,
                Some(&tr!(lang, "desktop-menu-hide", app = app_name.as_str())),
            )?,
            &PredefinedMenuItem::hide_others(app, Some(&tr!(lang, "desktop-menu-hide-others")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(
                app,
                Some(&tr!(lang, "desktop-menu-quit", app = app_name.as_str())),
            )?,
        ],
    )?;
    let file_menu = Submenu::with_items(app, tr!(lang, "desktop-menu-file"), true, &[&close])?;
    let edit_menu = Submenu::with_items(
        app,
        tr!(lang, "desktop-menu-edit"),
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(&tr!(lang, "desktop-menu-undo")))?,
            &PredefinedMenuItem::redo(app, Some(&tr!(lang, "desktop-menu-redo")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some(&tr!(lang, "desktop-menu-cut")))?,
            &PredefinedMenuItem::copy(app, Some(&tr!(lang, "desktop-menu-copy")))?,
            &PredefinedMenuItem::paste(app, Some(&tr!(lang, "desktop-menu-paste")))?,
            &PredefinedMenuItem::select_all(app, Some(&tr!(lang, "desktop-menu-select-all")))?,
        ],
    )?;
    let view_menu = Submenu::with_items(
        app,
        tr!(lang, "desktop-menu-view"),
        true,
        &[&PredefinedMenuItem::fullscreen(
            app,
            Some(&tr!(lang, "desktop-menu-fullscreen")),
        )?],
    )?;
    let window_menu = Submenu::with_items(
        app,
        tr!(lang, "desktop-menu-window"),
        true,
        &[
            &minimize,
            &PredefinedMenuItem::maximize(app, Some(&tr!(lang, "desktop-menu-zoom")))?,
            &PredefinedMenuItem::separator(app)?,
            &close,
        ],
    )?;

    Menu::with_items(
        app,
        &[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu],
    )
}

/// Explicitly set the window icon so the Linux taskbar shows the Cipi mark in
/// dev (no installed .desktop to source it from).
fn set_main_window_icon(app: &tauri::App) {
    if let (Some(win), Some(icon)) = (
        app.get_webview_window("main"),
        app.default_window_icon().cloned(),
    ) {
        let _ = win.set_icon(icon);
    }
}

/// Disable webview zoom on Linux. WebKitGTK handles both gestures below the DOM,
/// so the frontend JS guards can't catch them:
///   - Ctrl+wheel / Ctrl+± change the `zoom-level` property → clamp it.
///   - touchpad pinch is a GtkGestureZoom WebKit installs on its view, which
///     ignores `zoom-level` entirely → remove its handlers.
///
/// (Documented wry workaround, GTK3-only - which is our stack.)
#[cfg(target_os = "linux")]
fn disable_webview_zoom(app: &tauri::App) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let _ = win.with_webview(|pw| {
        use glib::prelude::ObjectExt;
        use webkit2gtk::WebViewExt;
        let wv = pw.inner();

        wv.set_zoom_level(1.0);
        wv.connect_zoom_level_notify(|wv| {
            if (wv.zoom_level() - 1.0).abs() > f64::EPSILON {
                wv.set_zoom_level(1.0);
            }
        });

        // SAFETY: `wk-view-zoom-gesture` is WebKitWebViewBase's internal
        // GtkGestureZoom, stored via `g_object_set_data`. We only destroy its
        // signal handlers so "scale-changed" no longer zooms - we do NOT free the
        // data (which segfaults when JS later prevents events), leaving the object
        // owned by WebKit.
        unsafe {
            if let Some(gesture) = wv.data::<glib::Object>("wk-view-zoom-gesture") {
                glib::gobject_ffi::g_signal_handlers_destroy(gesture.as_ptr().cast());
            }
        }
    });
}

/// Decide the initial window visibility. On macOS this is **deferred one
/// main-runloop turn** (see [`show_initial_window`]) because the login-launch
/// probe is only authoritative once `applicationDidFinishLaunching` has fully
/// dispatched; elsewhere it runs inline.
///
/// Show the main window - unless this is a login/autostart launch AND the user
/// chose "start minimized", in which case it stays in the tray (Dock hidden).
/// The window is born hidden (`"visible": false` in tauri.conf, to avoid an
/// undecorated flash); a manual open and a non-minimized autostart both show.
fn decide_initial_window(app: &tauri::AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    fit_main_window_to_display(&win);
    #[cfg(not(target_os = "macos"))]
    restore_main_window_state(&win);
    let autostarted = std::env::args().any(|a| a == AUTOSTART_ARG);
    #[cfg(target_os = "macos")]
    let autostarted = autostarted || launch_probe::is_login_launch();
    if autostarted && autostart::gui_minimized() {
        set_dock_visible(app, false);
    } else {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// Shrink the main window to fit the display's work area when the configured
/// launch size (`tauri.conf.json`) is larger, so it never opens partly off
/// screen. Works from the configured logical size rather than `outer_size()`,
/// which is unreliable for a hidden, never-realized window (tao on Linux seeds
/// it with the window position). The fitted window keeps a small margin inside
/// the work area so macOS never treats it as already zoomed.
#[allow(clippy::cast_possible_truncation)]
fn fit_main_window_to_display(win: &tauri::WebviewWindow) {
    let Some(configured) = win
        .config()
        .app
        .windows
        .iter()
        .find(|cfg| cfg.label == win.label())
        .map(|cfg| (cfg.width, cfg.height))
    else {
        return;
    };
    let monitor = match win.current_monitor() {
        Ok(Some(m)) => m,
        _ => match win.primary_monitor() {
            Ok(Some(m)) => m,
            _ => return,
        },
    };
    let scale = monitor.scale_factor();
    if scale <= 0.0 {
        return;
    }
    let work = monitor.work_area();
    let area = (
        f64::from(work.size.width) / scale,
        f64::from(work.size.height) / scale,
    );
    if !window_fit::needs_fit(configured, area) {
        return;
    }
    let size = window_fit::fit_size(configured, area);
    let origin = (
        f64::from(work.position.x) / scale,
        f64::from(work.position.y) / scale,
    );
    let (x, y) = window_fit::centered_origin(size, origin, area);
    let _ = win.set_size(tauri::LogicalSize::new(size.0, size.1));
    let _ = win.set_position(tauri::PhysicalPosition::new(
        (x * scale).round() as i32,
        (y * scale).round() as i32,
    ));
}

/// Apply the persisted native state before revealing the main window. The
/// window starts hidden, so restoring maximized here avoids showing a normal
/// sized frame first. A false value needs no action because a new Tauri window
/// starts restored; an already-created window is also left unchanged when its
/// persisted state is restored.
#[cfg(not(target_os = "macos"))]
fn restore_main_window_state(win: &tauri::WebviewWindow) {
    if autostart::gui_maximized() {
        let _ = win.maximize();
    }
}

/// Schedule the initial-window decision. On macOS it must wait until the
/// `applicationDidFinishLaunching` notification has fully dispatched (so the
/// launch probe is set), so it's posted to the main queue via GCD - which always
/// drains on a *later* runloop turn. (Tauri's `run_on_main_thread` runs inline
/// when already on the main thread, which `setup` is, so it would NOT defer.)
fn show_initial_window(app: &tauri::App) {
    let handle = app.handle().clone();
    #[cfg(target_os = "macos")]
    dispatch2::DispatchQueue::main().exec_async(move || decide_initial_window(&handle));
    #[cfg(not(target_os = "macos"))]
    decide_initial_window(&handle);
}

/// The currently focused managed webview window, if any. `AppHandle::get_focused_window`
/// is behind Tauri's unstable feature, so this scans the managed windows instead.
fn focused_webview_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    app.webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
}

/// Reveal and focus the main window (from the tray or a window-control handler),
/// restoring the dock icon. On macOS it first moves to the active Space.
pub(crate) fn show_main(app: &tauri::AppHandle) {
    unhide_app(app);
    set_dock_visible(app, true);
    if let Some(win) = app.get_webview_window("main") {
        // Must run before show()/set_focus() so the window lands on the active
        // Space rather than the one it was last shown on.
        #[cfg(target_os = "macos")]
        move_window_to_active_space(&win);
        #[cfg(not(target_os = "macos"))]
        restore_main_window_state(&win);
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// macOS: show the main window on the currently active Space instead of pulling
/// the user back to the Space it was last on.
///
/// An NSWindow is bound to one Space, so show() switches Spaces to it. Adding
/// MoveToActiveSpace to its collection behaviour brings it to the active Space on
/// activation. Set on every show (cheap, idempotent) so it survives behaviour
/// resets and applies to windows created before this ran.
#[cfg(target_os = "macos")]
fn move_window_to_active_space(win: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};

    let Ok(ptr) = win.ns_window() else {
        return;
    };
    if ptr.is_null() {
        return;
    }
    // SAFETY: ns_window() returns the window's live NSWindow pointer, and the only
    // show_main callers (tray/window-event handlers) run on the main thread, where
    // AppKit window mutation must happen.
    let ns_window: &NSWindow = unsafe { &*ptr.cast::<NSWindow>() };
    let behavior = ns_window.collectionBehavior() | NSWindowCollectionBehavior::MoveToActiveSpace;
    ns_window.setCollectionBehavior(behavior);
}

/// Unhide the app (`NSApp unhide`) before revealing a window. The tray panel
/// hides the whole app when it closes with nothing else open (see
/// `tray_panel::dismiss`), and tao's `set_focus` only activates a window that
/// is already visible, which a window of a hidden app is not. A no-op when the
/// app isn't hidden, and on other platforms.
pub(crate) fn unhide_app(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let _ = app.show();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// Reveal an auxiliary window (mails/dumps): if it's already open just focus it,
/// otherwise center it on the monitor under the cursor (the user's active screen)
/// before showing. `cfg_w`/`cfg_h` are the window's configured *logical* size - a
/// hidden/never-presented window's `outer_size()` is unreliable, so the caller
/// passes the size it built the window with.
///
/// Must run on the main thread (it calls `move_window_to_active_space`, which does
/// AppKit mutation): only call from synchronous commands / menu-event handlers.
pub(crate) fn reveal_aux_window(win: &tauri::WebviewWindow, cfg_w: f64, cfg_h: f64) {
    unhide_app(win.app_handle());
    if win.is_visible().unwrap_or(false) {
        let _ = win.set_focus();
        return;
    }
    position_on_cursor_monitor(win, cfg_w, cfg_h);
    #[cfg(target_os = "macos")]
    move_window_to_active_space(win);
    let _ = win.show();
    let _ = win.set_focus();
}

/// Center `win` on the monitor containing the cursor. Monitor geometry is in
/// physical pixels but the configured size is logical, so scale by the monitor's
/// factor before centering. Best-effort: a failed cursor/monitor query or a
/// platform that rejects `set_position` (e.g. Wayland) just leaves the OS default.
#[allow(clippy::cast_possible_truncation)]
fn position_on_cursor_monitor(win: &tauri::WebviewWindow, cfg_w: f64, cfg_h: f64) {
    let Ok(cursor) = win.cursor_position() else {
        return;
    };
    let monitor = match win.monitor_from_point(cursor.x, cursor.y) {
        Ok(Some(m)) => m,
        _ => match win.primary_monitor() {
            Ok(Some(m)) => m,
            _ => return,
        },
    };
    let scale = monitor.scale_factor();
    let pos = monitor.position();
    let size = monitor.size();
    let x = pos.x + ((f64::from(size.width) - cfg_w * scale) / 2.0) as i32;
    let y = pos.y + ((f64::from(size.height) - cfg_h * scale) / 2.0) as i32;
    let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
}

/// Show (or lazily create) the auxiliary "dumps" window - the live Laravel
/// telemetry viewer. Reuses the statically-declared window when it already
/// exists; rebuilds it only if a prior close destroyed it.
pub(crate) fn show_dumps(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(win) = app.get_webview_window("dumps") {
        reveal_aux_window(&win, 900.0, 640.0);
        return Ok(());
    }
    let win = tauri::WebviewWindowBuilder::new(
        app,
        "dumps",
        tauri::WebviewUrl::App("index.html#/dumps-window".into()),
    )
    .title(cipi_i18n::tr!(
        cipi_core::Language::En,
        "desktop-window-dumps"
    ))
    .inner_size(900.0, 640.0)
    .min_inner_size(640.0, 420.0)
    .decorations(false)
    .transparent(true)
    .visible(false)
    .build()?;
    reveal_aux_window(&win, 900.0, 640.0);
    Ok(())
}

/// Open the dumps window from the frontend ("Show Dumps" button). Returns the
/// crate's `GuiError` so the frontend sees the same typed `{ code, message }`
/// failure shape as every other command.
#[tauri::command]
fn show_dumps_window(app: tauri::AppHandle) -> Result<(), crate::error::GuiError> {
    show_dumps(&app)
        .map_err(|e| crate::error::GuiError::internal(format!("failed to show dumps window: {e}")))
}

/// Toggle the calling window between zoomed and restored, without the frame
/// animation tao applies to a decorationless window (see `mac_zoom`). Registered
/// on every platform so the handler list stays platform-independent; the
/// frontend only calls it on macOS, where it is the titlebar's zoom path.
#[tauri::command]
fn toggle_window_zoom(window: tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    mac_zoom::toggle(&window);
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}

/// Show or hide the app's Dock presence by flipping the macOS activation policy:
/// `Regular` = normal app (Dock icon), `Accessory` = menu-bar-only (no Dock
/// icon, doesn't show as active). Used so closing the window to the tray drops
/// it from the Dock; reopening from the tray brings it back. No-op off macOS.
#[cfg(target_os = "macos")]
fn set_dock_visible(app: &tauri::AppHandle, visible: bool) {
    let policy = if visible {
        tauri::ActivationPolicy::Regular
    } else {
        tauri::ActivationPolicy::Accessory
    };
    let _ = app.set_activation_policy(policy);
    restore_dock_icon();
}

/// Re-apply the embedded Cipi icon to the Dock tile. macOS re-reads the app icon
/// whenever the activation policy changes; in a **dev** run there is no `.app`
/// bundle to source it from, so the tile shows the generic executable icon (Tauri
/// only sets the icon once, at startup, in dev). Release builds carry the bundle
/// icon, so this is gated to debug builds to avoid overriding the
/// higher-resolution bundled `.icns`.
// `lockFocus`/`unlockFocus` are deprecated (resolution-independent drawing) but
// are the simplest way to composite into an `NSImage` without pulling in a
// block-based dependency; they still work on current macOS and this is dev-only.
#[cfg(all(target_os = "macos", debug_assertions))]
#[allow(deprecated)]
fn restore_dock_icon() {
    use objc2::{AllocAnyThread as _, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSCompositingOperation, NSImage};
    use objc2_foundation::{NSData, NSPoint, NSRect, NSSize};

    const APP_ICON_PNG: &[u8] = include_bytes!("../icons/icon.png");
    const TILE: f64 = 512.0;
    const MARGIN: f64 = TILE * 0.1;
    const INNER: f64 = TILE - 2.0 * MARGIN;

    // SAFETY: `set_dock_visible` is only called from the main event-loop thread
    // (tray/window-event handlers and `setup`), so a main-thread marker is valid.
    let mtm = unsafe { MainThreadMarker::new_unchecked() };
    let nsapp = NSApplication::sharedApplication(mtm);

    let data = NSData::with_bytes(APP_ICON_PNG);
    let Some(src) = NSImage::initWithData(NSImage::alloc(), &data) else {
        return;
    };

    let canvas = NSImage::initWithSize(NSImage::alloc(), NSSize::new(TILE, TILE));
    canvas.lockFocus();
    src.drawInRect_fromRect_operation_fraction(
        NSRect::new(NSPoint::new(MARGIN, MARGIN), NSSize::new(INNER, INNER)),
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0)),
        NSCompositingOperation::SourceOver,
        1.0,
    );
    canvas.unlockFocus();

    // SAFETY: standard AppKit setter; `canvas` is a valid NSImage we just built.
    unsafe { nsapp.setApplicationIconImage(Some(&canvas)) };
}

#[cfg(all(target_os = "macos", not(debug_assertions)))]
fn restore_dock_icon() {}

#[cfg(not(target_os = "macos"))]
fn set_dock_visible(_app: &tauri::AppHandle, _visible: bool) {}
