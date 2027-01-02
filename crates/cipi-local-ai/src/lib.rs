//! Coding models on the user's own computer.
//!
//! [`computer`] says what the computer is made of, [`models`] which models it
//! can run and which to start with, [`library`] looks at any other before it is
//! downloaded, [`program`] gets Ollama, which runs them, and [`server`] is
//! Ollama while it runs. Claude Code and Codex then speak to it as they would
//! to the computers of their makers.

pub mod computer;
pub mod library;
pub mod models;
pub mod program;
pub mod server;

/// Who goes out to the internet, made by the app in its own way.
pub use reqwest::{Client, ClientBuilder};
use serde_json::Value;
use std::time::Duration;

/// How long the other side may say nothing.
const PATIENCE: Duration = Duration::from_secs(30);

/// Makes what goes out to the internet fit for files of many gigabytes: only
/// silence is a trouble, and it goes where it is sent, as the files of Ollama
/// are not where their address says.
pub fn for_large_files(builder: ClientBuilder) -> ClientBuilder {
    builder
        .timeout(Duration::from_secs(12 * 60 * 60))
        .connect_timeout(PATIENCE)
        .read_timeout(PATIENCE)
        .redirect(reqwest::redirect::Policy::limited(5))
}

/// What Ollama answers, read without fear of what is missing.
trait At {
    fn at(&self, key: &str) -> &Value;
}

impl At for Value {
    fn at(&self, key: &str) -> &Value {
        self.get(key).unwrap_or(&Value::Null)
    }
}

/// Why something did not work, in words for the user.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct Trouble(String);

impl Trouble {
    /// For this reason.
    pub fn because(why: impl Into<String>) -> Self {
        Self(why.into())
    }

    fn network(what: &str, e: &reqwest::Error) -> Self {
        let why = if let Some(status) = e.status() {
            format!("the answer was {}", status.as_u16())
        } else if e.is_timeout() {
            "there was no answer in time".to_owned()
        } else if e.is_connect() {
            "there is no connection".to_owned()
        } else {
            "the connection was cut".to_owned()
        };
        Self(format!("{what}: {why}."))
    }
}

impl From<std::io::Error> for Trouble {
    fn from(e: std::io::Error) -> Self {
        if e.raw_os_error() == Some(28) {
            return Self("There is no room left on the disk.".to_owned());
        }
        Self(e.to_string())
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    /// The app goes out with a client that follows nothing, and the files of
    /// Ollama are behind a redirect.
    #[tokio::test]
    async fn large_files_are_followed_to_where_they_are() {
        let door = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = door.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for answer in [
                "302 Found\r\nlocation: /there\r\ncontent-length: 0",
                "200 OK\r\ncontent-length: 4",
            ] {
                let (mut who, _) = door.accept().unwrap();
                let _ = who.read(&mut [0; 2048]).unwrap();
                let body = if answer.starts_with("200") {
                    "file"
                } else {
                    ""
                };
                write!(who, "HTTP/1.1 {answer}\r\nconnection: close\r\n\r\n{body}").unwrap();
            }
        });
        let strict = Client::builder().redirect(reqwest::redirect::Policy::none());
        let client = for_large_files(strict.no_proxy()).build().unwrap();
        let answer = client.get(format!("http://127.0.0.1:{port}/file"));
        assert_eq!(answer.send().await.unwrap().text().await.unwrap(), "file");
    }
}
