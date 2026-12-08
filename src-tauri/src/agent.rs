//! cipid as a LaunchAgent: it starts at login and keeps running when the
//! window is closed — the local environment (.test sites, databases) does
//! not stop with the window. The agent points at the cipid inside the app
//! bundle; moving the app rewrites it, and after an update the cipid still
//! running (the previous version) is replaced by the new one.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

const LABEL: &str = "sh.cipi.cipid";

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default())
}

fn plist_path() -> PathBuf {
    home().join("Library/LaunchAgents").join(format!("{LABEL}.plist"))
}

fn log_path() -> PathBuf {
    home().join("Library/Logs/Cipi/cipid.log")
}

/// The cipid next to the app's executable (Contents/MacOS), where Tauri puts
/// its external binaries — also in `tauri dev`.
pub fn bundled_cipid() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let path = exe.parent()?.join("cipid");
    path.exists().then_some(path)
}

fn uid() -> String {
    Command::new("/usr/bin/id")
        .arg("-u")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default()
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn plist(cipid: &Path) -> String {
    let log = xml_escape(&log_path().to_string_lossy());
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{LABEL}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{}</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key>
        <false/>
    </dict>
    <key>ProcessType</key>
    <string>Background</string>
    <key>StandardOutPath</key>
    <string>{log}</string>
    <key>StandardErrorPath</key>
    <string>{log}</string>
</dict>
</plist>
"#,
        xml_escape(&cipid.to_string_lossy())
    )
}

/// The version the running cipid answers with; None when it does not say.
fn running_version(socket: &PathBuf) -> Option<String> {
    crate::cipid::ipc(socket, "daemon:info", &serde_json::json!({}))
        .ok()
        .and_then(|info| info.get("version").and_then(|v| v.as_str()).map(str::to_string))
}

/// cipid answers, and is the one of this app — or does not say its version.
fn answers(socket: &PathBuf, version: &str) -> bool {
    crate::cipid::is_up(socket) && running_version(socket).map_or(true, |v| v == version)
}

/// Makes sure cipid answers on its socket, at the app's version: installs or
/// updates the agent and starts it — again, after an update. Returns an error
/// the window can show.
pub fn ensure_running(socket: &PathBuf, version: &str) -> Result<(), String> {
    if answers(socket, version) {
        return Ok(());
    }
    // Up, but another version: the app was updated and the old cipid runs on.
    let restart = crate::cipid::is_up(socket);
    let cipid = bundled_cipid().ok_or("cipid is missing from the app: reinstall Cipi.")?;
    let wanted = plist(&cipid);
    let path = plist_path();
    let domain = format!("gui/{}", uid());

    if fs::read_to_string(&path).ok().as_deref() != Some(wanted.as_str()) {
        let _ = Command::new("/bin/launchctl").args(["bootout", &format!("{domain}/{LABEL}")]).output();
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        if let Some(dir) = log_path().parent() {
            let _ = fs::create_dir_all(dir);
        }
        fs::write(&path, wanted).map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    }

    // Loaded already: start it again (-k: in place of the running one). Not
    // loaded: load it (RunAtLoad starts it).
    let target = format!("{domain}/{LABEL}");
    let kick = if restart {
        Command::new("/bin/launchctl").args(["kickstart", "-k", &target]).output()
    } else {
        Command::new("/bin/launchctl").args(["kickstart", &target]).output()
    };
    if !matches!(kick, Ok(ref o) if o.status.success()) {
        let _ = Command::new("/bin/launchctl").args(["bootstrap", &domain, &path.to_string_lossy()]).output();
    }

    let deadline = Instant::now() + Duration::from_secs(8);
    while Instant::now() < deadline {
        if answers(socket, version) {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    Err(format!("cipid did not start — see {}", log_path().display()))
}
