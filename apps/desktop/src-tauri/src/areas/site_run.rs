//! One command in the folder of a site, read line by line until it ends. For
//! what the app runs on its own behalf: what the user types has a terminal.

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};

use tauri::ipc::Channel;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::sync::oneshot;

use super::{local_shell, site_env};
use crate::error::GuiError;

static RUNNING: LazyLock<Mutex<HashMap<String, oneshot::Sender<()>>>> =
    LazyLock::new(Mutex::default);

fn running() -> MutexGuard<'static, HashMap<String, oneshot::Sender<()>>> {
    RUNNING.lock().unwrap_or_else(PoisonError::into_inner)
}

async fn read(pipe: impl AsyncRead + Unpin, send: impl Fn(String)) {
    let mut lines = BufReader::new(pipe);
    let mut line = Vec::new();
    while let Ok(read) = lines.read_until(b'\n', &mut line).await {
        if read == 0 {
            break;
        }
        let text = String::from_utf8_lossy(&line);
        // A progress bar writes over its line: only its last state counts.
        let text = text.trim_end_matches(['\r', '\n']);
        send(text.rsplit('\r').next().unwrap_or(text).to_owned());
        line.clear();
    }
}

/// Runs `command`, its program first, and returns its exit status. No shell
/// reads it, so an argument is only ever an argument. `run` names it for
/// [`site_run_stop`].
#[tauri::command]
pub async fn site_run(
    site: String,
    run: String,
    command: Vec<String>,
    output: Channel<String>,
) -> Result<i32, GuiError> {
    let site = site_env::find(&site).await?;
    let (program, args) = command
        .split_first()
        .ok_or_else(|| GuiError::internal("There is nothing to run."))?;
    let path = site.path_with(&local_shell::login_path().await);
    let program = which(program, &path).ok_or_else(|| GuiError {
        code: "missing".to_owned(),
        message: format!("{program} is not on this computer. Install it in Local, Tools."),
    })?;
    let mut child = site.command(program);
    child
        .args(args)
        .env("PATH", path)
        .env("NO_COLOR", "1")
        .env("COMPOSER_NO_INTERACTION", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    child.process_group(0);
    let mut child = child
        .spawn()
        .map_err(|e| GuiError::internal(format!("It did not start: {e}")))?;
    let group = child.id();
    let (stop, stopped) = oneshot::channel();
    running().insert(run.clone(), stop);

    let send = |line: String| {
        let _ = output.send(line);
    };
    let (said, complained) = (child.stdout.take(), child.stderr.take());
    let reads = async {
        tokio::join!(
            async {
                if let Some(pipe) = said {
                    read(pipe, send).await;
                }
            },
            async {
                if let Some(pipe) = complained {
                    read(pipe, send).await;
                }
            }
        );
    };
    let ended = tokio::select! {
        ((), status) = async { tokio::join!(reads, child.wait()) } => Some(status),
        Ok(()) = stopped => None,
    };
    running().remove(&run);
    match ended {
        Some(status) => Ok(status
            .map_err(|e| GuiError::internal(e.to_string()))?
            .code()
            .unwrap_or(-1)),
        None => {
            super::assistants::end_group(group.unwrap_or_default());
            Err(GuiError {
                code: "stopped".to_owned(),
                message: "Stopped.".to_owned(),
            })
        }
    }
}

fn which(program: &str, path: &std::ffi::OsStr) -> Option<std::path::PathBuf> {
    if program.contains(['/', '\\']) {
        return None;
    }
    std::env::split_paths(path)
        .map(|dir| dir.join(program))
        .find(|p| p.is_file())
}

/// Stops what [`site_run`] is running, with everything it started.
#[tauri::command]
pub fn site_run_stop(run: String) {
    if let Some(stop) = running().remove(&run) {
        let _ = stop.send(());
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use std::sync::Arc;

    #[tokio::test]
    async fn keeps_the_last_state_of_a_progress_bar() {
        let lines = Arc::new(Mutex::new(Vec::new()));
        let kept = Arc::clone(&lines);
        read(&b"one\r\n 10%\r 50%\r100%\nlast"[..], move |l| {
            kept.lock().unwrap().push(l);
        })
        .await;
        assert_eq!(*lines.lock().unwrap(), ["one", "100%", "last"]);
    }

    #[test]
    fn a_program_is_a_name_looked_for_in_the_path() {
        let path = std::env::var_os("PATH").unwrap();
        assert!(which("sh", &path).is_some());
        assert_eq!(which("/bin/sh", &path), None);
        assert_eq!(which("../sh", &path), None);
        assert_eq!(which("no-such-program", &path), None);
    }
}
