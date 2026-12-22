### Desktop app tray, native menus and window titles (keys: desktop-*).

desktop-tray-open = Open Cipi
desktop-tray-update-cipi = Update Cipi
desktop-tray-update-php = Update PHP
desktop-tray-update-node = Update Node
desktop-tray-daemon-running = ● Daemon running
desktop-tray-daemon-stopped = ○ Daemon stopped
desktop-tray-check-updates = Check for updates
desktop-tray-start-daemon = Start daemon
desktop-tray-restart-daemon = Restart daemon
desktop-tray-stop-daemon = Stop daemon
desktop-tray-default-php = Default PHP:
desktop-tray-new-laravel-site = New Laravel site…
desktop-tray-link-site = Link Site
desktop-tray-park-directory = Park Directory
desktop-tray-jump-to-site = Jump to site…
desktop-tray-mail = Mail
desktop-tray-mail-unread = Mail ({ $count })
desktop-tray-mail-unread-many = Mail (99+)
desktop-tray-dumps = Dumps
desktop-tray-sites = Sites
desktop-tray-services = Services
desktop-tray-about = About
desktop-tray-quit = Quit Cipi
desktop-tray-starting = Starting…
desktop-tray-restarting = Restarting…
desktop-tray-stopping = Stopping…

desktop-menu-file = File
desktop-menu-edit = Edit
desktop-menu-view = View
desktop-menu-window = Window
desktop-menu-close = Close
desktop-menu-minimize = Minimize
desktop-menu-zoom = Zoom
desktop-menu-about = About { $app }
desktop-menu-services = Services
desktop-menu-hide = Hide { $app }
desktop-menu-hide-others = Hide Others
desktop-menu-quit = Quit { $app }
desktop-menu-undo = Undo
desktop-menu-redo = Redo
desktop-menu-cut = Cut
desktop-menu-copy = Copy
desktop-menu-paste = Paste
desktop-menu-select-all = Select All
desktop-menu-fullscreen = Toggle Full Screen

desktop-window-dumps = Cipi Dumps
desktop-window-mails = Mails

## Daemon start diagnostics hints (one actionable line each).

desktop-hint-pending-approval = Approve Cipi under System Settings → Login Items; it'll connect automatically.
desktop-hint-translocated = Cipi is running from a temporary location. Move Cipi.app to your Applications folder, then try again.
desktop-hint-cipid-missing = The bundled daemon (cipid) wasn't found. Reinstall Cipi.
desktop-hint-dns-port = Another service is holding the DNS port. Change `dns_port` in cipi.toml or stop the conflicting resolver.
desktop-hint-already-running = Another Cipi daemon is already running.
desktop-hint-older-daemon = The background daemon is running an older version of Cipi and can't read the current config; it may not have finished upgrading. Re-register it (toggle the daemon login item off then on in Settings) or remove any old Cipi.app copies.
desktop-hint-detached-spawn = systemd --user wasn't detected in this session, so the daemon was started detached and won't run at login.
desktop-hint-start-error = Start error: { $error }
