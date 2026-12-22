//! Terminals. The server can print faster than a webview draws, so output is
//! joined into few messages, and stops being read while too much of it is on
//! its way: the UI says how much it has drawn with `ssh_shell_ack`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use cipi_ssh::{Connection, ShellEvent, ShellInput, ShellOptions, ShellOutput, SshError};
use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::AppHandle;
use tokio::sync::Notify;
use tokio::time::{timeout_at, Instant};

use super::{gone, held, ssh};
use crate::error::GuiError;

/// The pause between two messages, during which output is joined. The first
/// output after a pause goes out at once, so typing feels immediate.
const PACE: Duration = Duration::from_millis(8);

/// The size at which a message goes out without waiting.
const FULL: usize = 64 * 1024;

/// How much may be on its way to the screen.
const AHEAD: u64 = 1024 * 1024;

/// How long to wait for the prompt before typing the startup command anyway.
const PROMPT: Duration = Duration::from_secs(2);

/// An open terminal.
pub struct Open {
    input: ShellInput,
    connection: Connection,
    drawn: AtomicU64,
    room: Notify,
}

/// What a terminal says besides its output, as JSON on the same channel. The
/// output itself is raw bytes.
#[derive(Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum End {
    /// The shell ended.
    Exit {
        status: Option<u32>,
        signal: Option<String>,
    },
    /// The connection was lost.
    Lost { reason: String },
}

fn send(output: &Channel<InvokeResponseBody>, end: &End) {
    if let Ok(json) = serde_json::to_string(end) {
        let _ = output.send(InvokeResponseBody::Json(json));
    }
}

/// Opens a terminal over a connection. `directory` overrides the folder the
/// connection starts in, and then its startup command is not typed.
#[tauri::command]
pub async fn ssh_shell_open(
    app: AppHandle,
    session: String,
    columns: u32,
    rows: u32,
    directory: Option<String>,
    output: Channel<InvokeResponseBody>,
) -> Result<String, GuiError> {
    let session = ssh(&app).session(&session)?;
    let startup = match directory {
        Some(_) => String::new(),
        None => session.startup_command.trim().to_owned(),
    };
    let shell = session
        .connection
        .shell(&ShellOptions {
            columns,
            rows,
            directory: directory.unwrap_or_else(|| session.directory.clone()),
        })
        .await?;
    let id = cipi_vault::new_id();
    let open = Arc::new(Open {
        input: shell.input,
        connection: session.connection.clone(),
        drawn: AtomicU64::new(0),
        room: Notify::new(),
    });
    held(&ssh(&app).shells).insert(id.clone(), Arc::clone(&open));
    tauri::async_runtime::spawn({
        let (app, id) = (app.clone(), id.clone());
        async move {
            let end = pump(shell.output, &open, &output, &startup).await;
            held(&ssh(&app).shells).remove(&id);
            send(&output, &end);
        }
    });
    Ok(id)
}

/// Carries the output to the UI until the terminal is over.
async fn pump(
    mut shell: ShellOutput,
    open: &Open,
    output: &Channel<InvokeResponseBody>,
    startup: &str,
) -> End {
    let mut sent = 0_u64;
    let mut buffer: Vec<u8> = Vec::new();
    let mut due = Instant::now();
    let mut to_type = (!startup.is_empty()).then(|| format!("{startup}\r"));
    let prompt = Instant::now() + PROMPT;
    loop {
        while sent.saturating_sub(open.drawn.load(Ordering::Acquire)) > AHEAD {
            tokio::select! {
                () = open.room.notified() => {}
                _ = open.connection.closed() => break,
            }
        }
        let next = if buffer.is_empty() && to_type.is_some() {
            timeout_at(prompt, shell.next()).await
        } else if buffer.is_empty() {
            Ok(shell.next().await)
        } else {
            timeout_at(due, shell.next()).await
        };
        let mut end = None;
        let more = match next {
            Ok(Ok(Some(ShellEvent::Output(data)))) => {
                buffer.extend_from_slice(&data);
                buffer.len() < FULL
            }
            Ok(Ok(Some(ShellEvent::Exit { status, signal }))) => {
                end = Some(End::Exit { status, signal });
                false
            }
            Ok(Ok(None)) => {
                end = Some(End::Exit {
                    status: None,
                    signal: None,
                });
                false
            }
            Ok(Err(error)) => {
                end = Some(End::Lost {
                    reason: match error {
                        SshError::Closed(reason) => reason,
                        other => other.to_string(),
                    },
                });
                false
            }
            Err(_) => false,
        };
        if more && Instant::now() < due {
            continue;
        }
        if !buffer.is_empty() {
            sent += buffer.len() as u64;
            let _ = output.send(InvokeResponseBody::Raw(std::mem::take(&mut buffer)));
            due = Instant::now() + PACE;
        }
        if let Some(end) = end {
            return end;
        }
        if let Some(text) = to_type.take() {
            let _ = open.input.write(text).await;
        }
    }
}

fn shell(app: &AppHandle, id: &str) -> Result<Arc<Open>, GuiError> {
    held(&ssh(app).shells)
        .get(id)
        .cloned()
        .ok_or_else(|| gone("terminal"))
}

/// Types into a terminal. The UI waits for one call before the next, which
/// keeps what is typed in order.
#[tauri::command]
pub async fn ssh_shell_write(app: AppHandle, shell: String, text: String) -> Result<(), GuiError> {
    Ok(self::shell(&app, &shell)?.input.write(text).await?)
}

#[tauri::command]
pub async fn ssh_shell_resize(
    app: AppHandle,
    shell: String,
    columns: u32,
    rows: u32,
) -> Result<(), GuiError> {
    Ok(self::shell(&app, &shell)?
        .input
        .resize(columns, rows)
        .await?)
}

/// Says how many bytes of output have been drawn since the last time.
#[tauri::command]
pub async fn ssh_shell_ack(app: AppHandle, shell: String, bytes: u64) -> Result<(), GuiError> {
    if let Some(open) = held(&ssh(&app).shells).get(&shell) {
        open.drawn.fetch_add(bytes, Ordering::AcqRel);
        open.room.notify_one();
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_shell_close(app: AppHandle, shell: String) -> Result<(), GuiError> {
    let open = held(&ssh(&app).shells).remove(&shell);
    if let Some(open) = open {
        open.input.close().await;
        open.drawn.store(u64::MAX, Ordering::Release);
        open.room.notify_one();
    }
    Ok(())
}
