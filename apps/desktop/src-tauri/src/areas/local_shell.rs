//! Terminals on this computer, in the folder of a site or in the home of the
//! user. They speak to the UI as those over SSH do (`ssh/shells.rs`): raw
//! bytes, then one JSON message at the end, and the UI says what it has drawn.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager, State};
use tokio::sync::OnceCell;

use super::site_env::{self, SiteEnv};
use super::{blocking, Areas};
use crate::error::GuiError;

/// How much may be on its way to the screen.
const AHEAD: u64 = 1024 * 1024;

/// How long the profile of the user may take to say its `PATH`.
const PROFILE: Duration = Duration::from_secs(8);

#[derive(Default)]
pub struct Shells {
    open: Mutex<HashMap<String, Arc<Open>>>,
}

/// An open terminal.
struct Open {
    master: Mutex<Box<dyn MasterPty + Send>>,
    input: Mutex<Box<dyn Write + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    drawn: AtomicU64,
    room: (Mutex<()>, Condvar),
}

fn locked<T: ?Sized>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum End {
    Exit {
        status: Option<u32>,
        signal: Option<String>,
    },
}

fn shells(app: &AppHandle) -> State<'_, Shells> {
    if app.try_state::<Shells>().is_none() {
        app.manage(Shells::default());
    }
    app.state::<Shells>()
}

fn failed(what: impl std::fmt::Display) -> GuiError {
    GuiError::internal(format!("The terminal did not open: {what}"))
}

fn home() -> PathBuf {
    std::env::var_os("HOME").map_or_else(std::env::temp_dir, PathBuf::from)
}

/// The user's shell.
fn user_shell() -> String {
    std::env::var("SHELL")
        .ok()
        .filter(|s| s.starts_with('/') && Path::new(s).is_file())
        .unwrap_or_else(|| {
            let mac = Path::new("/bin/zsh");
            if cfg!(target_os = "macos") && mac.is_file() {
                "/bin/zsh".to_owned()
            } else {
                "/bin/sh".to_owned()
            }
        })
}

/// How a shell is started so that Cipi's `php`, `composer` and `node` stay
/// first: a login profile often builds `PATH` anew, so they go back in front
/// after it ran.
#[derive(Debug, PartialEq, Eq)]
struct Start {
    args: Vec<String>,
    env: Vec<(&'static str, String)>,
    /// Files to write first, in the folder of the app.
    files: Vec<(&'static str, String)>,
}

/// The folder with Cipi's commands, for the startup files below.
const FIRST: &str = "CIPI_FIRST";

fn start(shell: &str, own: &Path) -> Start {
    let name = Path::new(shell)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let own = own.to_string_lossy().into_owned();
    let again = format!("export PATH=\"${FIRST}:$PATH\"\n");
    match name.as_str() {
        "zsh" => {
            let theirs = |file: &str| {
                format!(
                    "ZDOTDIR=\"${{CIPI_ZDOTDIR:-$HOME}}\"\n[ -f \"$ZDOTDIR/{file}\" ] && . \"$ZDOTDIR/{file}\"\n"
                )
            };
            let back = format!("CIPI_ZDOTDIR=\"$ZDOTDIR\"\nZDOTDIR=\"{own}\"\n");
            Start {
                args: vec!["-l".into(), "-i".into()],
                env: vec![
                    ("CIPI_ZDOTDIR", std::env::var("ZDOTDIR").unwrap_or_default()),
                    ("ZDOTDIR", own.clone()),
                ],
                files: vec![
                    (".zshenv", theirs(".zshenv") + &back),
                    (".zprofile", theirs(".zprofile") + &back),
                    (".zshrc", theirs(".zshrc") + &back),
                    (".zlogin", theirs(".zlogin") + &again),
                ],
            }
        }
        "bash" => Start {
            args: vec!["--rcfile".into(), format!("{own}/bashrc"), "-i".into()],
            env: Vec::new(),
            files: vec![(
                "bashrc",
                format!(
                    "[ -f /etc/profile ] && . /etc/profile\nif [ -f ~/.bash_profile ]; then . ~/.bash_profile\nelif [ -f ~/.bash_login ]; then . ~/.bash_login\nelif [ -f ~/.profile ]; then . ~/.profile\nfi\n[ -f ~/.bashrc ] && . ~/.bashrc\n{again}"
                ),
            )],
        },
        "fish" => Start {
            args: vec![
                "-l".into(),
                "-i".into(),
                "-C".into(),
                format!("set -gx PATH ${FIRST} $PATH"),
            ],
            env: Vec::new(),
            files: Vec::new(),
        },
        _ => Start {
            args: vec!["-i".into()],
            env: Vec::new(),
            files: Vec::new(),
        },
    }
}

/// The `PATH` of the user's own terminal. An app started from the desktop gets
/// a shorter one, without Homebrew, npm or `~/.local/bin`.
pub async fn login_path() -> String {
    static PATH: OnceCell<String> = OnceCell::const_new();
    PATH.get_or_init(|| async {
        let fallback = std::env::var("PATH").unwrap_or_default();
        let run = tokio::process::Command::new(user_shell())
            .args([
                "-l",
                "-i",
                "-c",
                "printf '\\n<cipi-path>%s</cipi-path>' \"$PATH\"",
            ])
            .stdin(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .kill_on_drop(true)
            .output();
        let Ok(Ok(said)) = tokio::time::timeout(PROFILE, run).await else {
            return fallback;
        };
        said_path(&String::from_utf8_lossy(&said.stdout)).map_or(fallback, |path| {
            // fish prints its list with spaces.
            if path.contains(':') {
                path
            } else {
                path.replace(' ', ":")
            }
        })
    })
    .await
    .clone()
}

fn said_path(output: &str) -> Option<String> {
    let (_, rest) = output.rsplit_once("<cipi-path>")?;
    let (path, _) = rest.split_once("</cipi-path>")?;
    (!path.trim().is_empty()).then(|| path.to_owned())
}

/// What to open a terminal for.
#[derive(Debug, serde::Deserialize)]
pub struct Ask {
    /// The site to be in. Without one, the home of the user.
    site: Option<String>,
    /// A folder of the site to start in.
    folder: Option<String>,
    /// A command typed for the user once the shell is ready.
    run: Option<String>,
    /// More variables, for a sign-in that has a folder of its own.
    #[serde(default)]
    env: HashMap<String, String>,
    columns: u16,
    rows: u16,
}

fn size(columns: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.max(2),
        cols: columns.max(10),
        pixel_width: 0,
        pixel_height: 0,
    }
}

#[tauri::command]
pub async fn local_shell_open(
    app: AppHandle,
    ask: Ask,
    output: Channel<InvokeResponseBody>,
) -> Result<String, GuiError> {
    let site = match &ask.site {
        Some(name) => Some(site_env::find(name).await?),
        None => None,
    };
    let own = app.state::<Areas>().folder().join("shell");
    let (open, reader, child) = blocking({
        let site = site.clone();
        move || spawn(&ask, site.as_ref(), &own)
    })
    .await?;
    let id = cipi_vault::new_id();
    let open = Arc::new(open);
    locked(&shells(&app).open).insert(id.clone(), Arc::clone(&open));
    std::thread::spawn({
        let id = id.clone();
        move || {
            let end = pump(reader, child, &open, &output);
            locked(&shells(&app).open).remove(&id);
            if let Ok(json) = serde_json::to_string(&end) {
                let _ = output.send(InvokeResponseBody::Json(json));
            }
        }
    });
    Ok(id)
}

type Child = Box<dyn portable_pty::Child + Send + Sync>;
type Output = Box<dyn Read + Send>;

fn spawn(ask: &Ask, site: Option<&SiteEnv>, own: &Path) -> Result<(Open, Output, Child), GuiError> {
    let shell = user_shell();
    let how = start(&shell, own);
    std::fs::create_dir_all(own).map_err(failed)?;
    for (name, text) in &how.files {
        std::fs::write(own.join(name), text).map_err(failed)?;
    }
    let mut command = CommandBuilder::new(&shell);
    command.args(&how.args);
    let folder = match (site, ask.folder.as_deref()) {
        (Some(site), Some(folder)) => site.inside(folder)?,
        (Some(site), None) => site.root().to_path_buf(),
        (None, _) => home(),
    };
    command.cwd(folder);
    for (key, value) in &how.env {
        command.env(key, value);
    }
    for (key, value) in &ask.env {
        command.env(key, value);
    }
    if let Some(site) = site {
        command.env(FIRST, site.shims());
        command.env("PATH", site.path());
    }
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    command.env("TERM_PROGRAM", "Cipi");
    if std::env::var_os("LANG").is_none() {
        command.env("LANG", "en_US.UTF-8");
    }
    let pair = native_pty_system()
        .openpty(size(ask.columns, ask.rows))
        .map_err(failed)?;
    let child = pair.slave.spawn_command(command).map_err(failed)?;
    drop(pair.slave);
    let reader = pair.master.try_clone_reader().map_err(failed)?;
    let mut input = pair.master.take_writer().map_err(failed)?;
    if let Some(run) = ask.run.as_deref().map(str::trim).filter(|r| !r.is_empty()) {
        // It waits in the input until the shell reads it.
        input
            .write_all(format!("{run}\r").as_bytes())
            .map_err(failed)?;
    }
    let open = Open {
        killer: Mutex::new(child.clone_killer()),
        master: Mutex::new(pair.master),
        input: Mutex::new(input),
        drawn: AtomicU64::new(0),
        room: (Mutex::new(()), Condvar::new()),
    };
    Ok((open, reader, child))
}

/// Carries the output to the UI until the shell is over.
fn pump(
    mut reader: Output,
    mut child: Child,
    open: &Open,
    output: &Channel<InvokeResponseBody>,
) -> End {
    let mut sent = 0_u64;
    let mut buffer = vec![0_u8; 32 * 1024];
    while let Ok(count) = reader.read(&mut buffer) {
        let Some(data) = buffer.get(..count).filter(|d| !d.is_empty()) else {
            break;
        };
        sent += count as u64;
        if output.send(InvokeResponseBody::Raw(data.to_vec())).is_err() {
            break;
        }
        let (lock, room) = &open.room;
        let mut held = locked(lock);
        while sent.saturating_sub(open.drawn.load(Ordering::Acquire)) > AHEAD {
            held = room
                .wait_timeout(held, Duration::from_millis(250))
                .map_or_else(|e| e.into_inner().0, |(held, _)| held);
        }
    }
    let status = child.wait().ok();
    End::Exit {
        status: status
            .as_ref()
            .and_then(|s| s.signal().is_none().then(|| s.exit_code())),
        signal: status.and_then(|s| s.signal().map(str::to_owned)),
    }
}

fn shell(app: &AppHandle, id: &str) -> Result<Arc<Open>, GuiError> {
    locked(&shells(app).open)
        .get(id)
        .cloned()
        .ok_or_else(|| GuiError {
            code: "closed".to_owned(),
            message: "That terminal is closed.".to_owned(),
        })
}

/// Types into a terminal. The UI waits for one call before the next, which
/// keeps what is typed in order.
#[tauri::command]
pub async fn local_shell_write(
    app: AppHandle,
    shell: String,
    text: String,
) -> Result<(), GuiError> {
    let open = self::shell(&app, &shell)?;
    blocking(move || {
        let mut input = locked(&open.input);
        input
            .write_all(text.as_bytes())
            .and_then(|()| input.flush())
            .map_err(|e| GuiError::internal(e.to_string()))
    })
    .await
}

#[tauri::command]
pub async fn local_shell_resize(
    app: AppHandle,
    shell: String,
    columns: u16,
    rows: u16,
) -> Result<(), GuiError> {
    let open = self::shell(&app, &shell)?;
    let done = locked(&open.master).resize(size(columns, rows));
    done.map_err(|e| GuiError::internal(e.to_string()))
}

#[tauri::command]
pub async fn local_shell_ack(app: AppHandle, shell: String, bytes: u64) -> Result<(), GuiError> {
    if let Some(open) = locked(&shells(&app).open).get(&shell) {
        open.drawn.fetch_add(bytes, Ordering::AcqRel);
        open.room.1.notify_all();
    }
    Ok(())
}

#[tauri::command]
pub async fn local_shell_close(app: AppHandle, shell: String) -> Result<(), GuiError> {
    let open = locked(&shells(&app).open).remove(&shell);
    if let Some(open) = open {
        open.drawn.store(u64::MAX, Ordering::Release);
        open.room.1.notify_all();
        let _ = locked(&open.killer).kill();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    #[test]
    fn the_profile_does_not_hide_the_commands_of_cipi() {
        let zsh = start("/bin/zsh", Path::new("/own"));
        assert_eq!(zsh.env[1], ("ZDOTDIR", "/own".to_owned()));
        assert!(zsh.files[3]
            .1
            .ends_with("export PATH=\"$CIPI_FIRST:$PATH\"\n"));
        assert!(start("/usr/bin/fish", Path::new("/own")).args[3].contains("CIPI_FIRST"));
        assert!(start("/bin/dash", Path::new("/own")).files.is_empty());
    }

    #[test]
    fn hears_the_path_after_what_a_profile_prints() {
        let said = "Welcome!\n<cipi-path>/a:/b</cipi-path>";
        assert_eq!(said_path(said).unwrap(), "/a:/b");
        assert!(said_path("no").is_none());
        assert!(said_path("<cipi-path></cipi-path>").is_none());
    }

    #[cfg(unix)]
    #[test]
    fn runs_a_command_in_a_terminal() {
        let own = std::env::temp_dir().join(format!("cipi-shell-{}", std::process::id()));
        let ask = Ask {
            site: None,
            folder: None,
            run: Some("echo one-$((40+2)); exit 3".to_owned()),
            env: HashMap::new(),
            columns: 80,
            rows: 24,
        };
        let (_open, mut reader, mut child) = spawn(&ask, None, &own).unwrap();
        let mut said = Vec::new();
        let _ = reader.read_to_end(&mut said);
        assert!(String::from_utf8_lossy(&said).contains("one-42"));
        assert_eq!(child.wait().unwrap().exit_code(), 3);
        std::fs::remove_dir_all(own).unwrap();
    }
}
