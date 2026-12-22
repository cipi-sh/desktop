//! Interactive terminals.

use std::time::Duration;

use bytes::Bytes;
use russh::client::Msg;
use russh::{ChannelMsg, ChannelReadHalf, ChannelWriteHalf, Pty};
use tokio::time::timeout;

use crate::connection::Connection;
use crate::error::SshError;

/// The terminal to open.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShellOptions {
    /// Its width in characters.
    pub columns: u32,
    /// Its height in lines.
    pub rows: u32,
    /// The folder to start in; empty for the home. `~` is the home.
    pub directory: String,
}

impl Default for ShellOptions {
    fn default() -> Self {
        Self {
            columns: 80,
            rows: 24,
            directory: String::new(),
        }
    }
}

/// What a terminal says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShellEvent {
    /// Bytes to draw, as they come: a character may be split between two, so
    /// whoever draws them must keep the pieces, as xterm.js does.
    Output(Bytes),
    /// The shell ended.
    Exit {
        /// Its status.
        status: Option<u32>,
        /// The signal that ended it, e.g. `TERM`.
        signal: Option<String>,
    },
}

/// A terminal on a server.
#[derive(Debug)]
pub struct Shell {
    /// What the user types.
    pub input: ShellInput,
    /// What the server shows.
    pub output: ShellOutput,
}

/// The keyboard of a [`Shell`].
#[derive(Debug)]
pub struct ShellInput {
    channel: ChannelWriteHalf<Msg>,
    _connection: Connection,
}

/// The screen of a [`Shell`].
#[derive(Debug)]
pub struct ShellOutput {
    channel: ChannelReadHalf,
    connection: Connection,
    exited: bool,
}

/// Offered to the server as `ssh` offers the user's own: a shell without one
/// garbles whatever is not ASCII.
const LOCALE: &str = "C.UTF-8";

impl Connection {
    /// Opens a terminal with the user's own shell.
    pub async fn shell(&self, options: &ShellOptions) -> Result<Shell, SshError> {
        let channel = self.session_channel().await?;
        let (mut read, write) = channel.split();
        write
            .request_pty(
                true,
                "xterm-256color",
                options.columns.max(1),
                options.rows.max(1),
                0,
                0,
                &[(Pty::IUTF8, 1)],
            )
            .await?;
        granted(&mut read, "a terminal").await?;
        write.set_env(false, "LANG", LOCALE).await?;
        match enter(&options.directory) {
            Some(command) => write.exec(true, command).await?,
            None => write.request_shell(true).await?,
        }
        granted(&mut read, "a shell").await?;
        Ok(Shell {
            input: ShellInput {
                channel: write,
                _connection: self.clone(),
            },
            output: ShellOutput {
                channel: read,
                connection: self.clone(),
                exited: false,
            },
        })
    }
}

async fn granted(channel: &mut ChannelReadHalf, what: &str) -> Result<(), SshError> {
    loop {
        match channel.wait().await {
            Some(ChannelMsg::Success) => return Ok(()),
            Some(ChannelMsg::Failure) | None => {
                return Err(SshError::Remote(format!("it does not give you {what}.")))
            }
            Some(_) => {}
        }
    }
}

/// The command that starts the user's shell in a folder. When the folder is
/// not there `cd` says so and the shell starts in the home.
fn enter(directory: &str) -> Option<String> {
    let directory = directory.trim();
    if directory.is_empty() || directory == "~" {
        return None;
    }
    let place = match directory.strip_prefix("~/") {
        Some(rest) => format!("~/{}", quote(rest)),
        None => quote(directory),
    };
    Some(format!("cd {place}; exec $SHELL -l"))
}

/// Text as one word of a POSIX shell, fish included.
pub(crate) fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\"'\"'"))
}

impl ShellInput {
    /// Types bytes.
    pub async fn write(&self, data: impl Into<Bytes>) -> Result<(), SshError> {
        Ok(self.channel.data_bytes(data).await?)
    }

    /// Tells the server the terminal's new size.
    pub async fn resize(&self, columns: u32, rows: u32) -> Result<(), SshError> {
        Ok(self
            .channel
            .window_change(columns.max(1), rows.max(1), 0, 0)
            .await?)
    }

    /// Closes the terminal, as closing its window does.
    pub async fn close(&self) {
        let _ = self.channel.close().await;
    }
}

impl ShellOutput {
    /// The next thing the terminal says; `None` once it is over. Losing the
    /// connection is an error that says why. Dropping the future loses
    /// nothing, so it can be raced against a timer.
    pub async fn next(&mut self) -> Result<Option<ShellEvent>, SshError> {
        loop {
            match self.channel.wait().await {
                Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }) => {
                    return Ok(Some(ShellEvent::Output(data)));
                }
                Some(ChannelMsg::ExitStatus { exit_status }) => {
                    self.exited = true;
                    return Ok(Some(ShellEvent::Exit {
                        status: Some(exit_status),
                        signal: None,
                    }));
                }
                Some(ChannelMsg::ExitSignal { signal_name, .. }) => {
                    self.exited = true;
                    return Ok(Some(ShellEvent::Exit {
                        status: None,
                        signal: Some(signal(&signal_name)),
                    }));
                }
                Some(_) => {}
                None if self.exited => return Ok(None),
                None => return self.ended().await,
            }
        }
    }

    /// The channel closed without a status: the connection is gone, or the
    /// server just closed the terminal.
    async fn ended(&mut self) -> Result<Option<ShellEvent>, SshError> {
        let gone = timeout(Duration::from_millis(300), self.connection.closed()).await;
        self.exited = true;
        match gone {
            Ok(reason) => Err(SshError::Closed(reason)),
            Err(_) => Ok(Some(ShellEvent::Exit {
                status: None,
                signal: None,
            })),
        }
    }
}

fn signal(signal: &russh::Sig) -> String {
    match signal {
        russh::Sig::Custom(name) => name.clone(),
        other => format!("{other:?}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_entered_with_its_name_quoted() {
        assert_eq!(enter(""), None);
        assert_eq!(enter(" ~ "), None);
        assert_eq!(
            enter("/var/www/it's here").as_deref(),
            Some("cd '/var/www/it'\"'\"'s here'; exec $SHELL -l")
        );
        assert_eq!(
            enter("~/current site").as_deref(),
            Some("cd ~/'current site'; exec $SHELL -l")
        );
        assert_eq!(
            enter("$(reboot)").as_deref(),
            Some("cd '$(reboot)'; exec $SHELL -l")
        );
    }
}
