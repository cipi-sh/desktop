//! A server on this computer, for the tests.

#![allow(clippy::unwrap_used)]

use std::sync::{Arc, Mutex};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

pub struct Server {
    pub address: String,
    seen: Arc<Mutex<Vec<String>>>,
}

/// An answer. `headers` ends each line with `\r\n`.
pub fn reply(status: u16, headers: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {status} X\r\nConnection: close\r\nContent-Length: {}\r\n{headers}\r\n{body}",
        body.len()
    )
}

impl Server {
    /// Answers every request with what `answer` makes of it.
    pub async fn start(answer: impl Fn(&str) -> String + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        tokio::spawn(async move {
            loop {
                let (mut guest, _) = listener.accept().await.unwrap();
                let mut all = Vec::new();
                let mut buffer = [0_u8; 8192];
                // The head, then as much as it says follows.
                loop {
                    let count = guest.read(&mut buffer).await.unwrap_or_default();
                    all.extend(buffer.iter().take(count));
                    let text = String::from_utf8_lossy(&all);
                    let whole = text.split_once("\r\n\r\n").is_some_and(|(head, body)| {
                        let length = head
                            .to_lowercase()
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length: ")?.parse().ok())
                            .unwrap_or(0_usize);
                        body.len() >= length
                    });
                    if count == 0 || whole {
                        break;
                    }
                }
                let request = String::from_utf8_lossy(&all).into_owned();
                let said = answer(&request);
                log.lock().unwrap().push(request);
                let _ = guest.write_all(said.as_bytes()).await;
                let _ = guest.shutdown().await;
            }
        });
        Self { address, seen }
    }

    pub fn seen(&self) -> Vec<String> {
        self.seen.lock().unwrap().clone()
    }
}
