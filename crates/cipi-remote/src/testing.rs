//! Servers on this computer, for the tests of the client.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::{Arc, Mutex};

use cipi_core::network::ResolvedProxy;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use zeroize::Zeroizing;

use crate::address::Endpoint;
use crate::client::{Client, Credentials};
use crate::network::build;

pub struct FakeServer {
    pub address: String,
    seen: Arc<Mutex<Vec<String>>>,
}

impl FakeServer {
    /// Answers every request with the status and body `reply` makes of it.
    pub async fn start(reply: impl Fn(&str) -> (u16, String) + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        tokio::spawn(async move {
            loop {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = Vec::new();
                let mut buffer = [0; 4096];
                while !whole(&request) {
                    let n = socket.read(&mut buffer).await.unwrap();
                    if n == 0 {
                        break;
                    }
                    request.extend_from_slice(buffer.get(..n).unwrap());
                }
                let request = String::from_utf8_lossy(&request).into_owned();
                let (status, body) = reply(&request);
                log.lock().unwrap().push(request);
                let kind = if body.starts_with('{') {
                    "application/json"
                } else {
                    "text/plain"
                };
                let answer = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: {kind}\r\nLocation: https://elsewhere.example.com\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                socket.write_all(answer.as_bytes()).await.unwrap();
            }
        });
        Self { address, seen }
    }

    pub fn seen(&self) -> Vec<String> {
        self.seen.lock().unwrap().clone()
    }
}

fn whole(request: &[u8]) -> bool {
    let text = String::from_utf8_lossy(request).to_lowercase();
    let Some(head) = text.find("\r\n\r\n") else {
        return false;
    };
    let length = text
        .lines()
        .find_map(|l| l.strip_prefix("content-length: "))
        .map_or(0, |n| n.trim().parse::<usize>().unwrap());
    let raw_head = request
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .unwrap_or(head);
    request.len() >= raw_head + 4 + length
}

pub fn client_to(address: &str) -> Client {
    Client::new(
        build(&ResolvedProxy::off()).unwrap(),
        Credentials {
            endpoint: Endpoint::parse(address).unwrap(),
            token: Zeroizing::new("1|secret".to_owned()),
            access: None,
        },
    )
}

/// An HTTPS server with a certificate signed by itself.
pub async fn self_signed() -> String {
    let made = rcgen::generate_simple_self_signed(vec!["localhost".to_owned()]).unwrap();
    let key = rustls::pki_types::PrivateKeyDer::Pkcs8(made.key_pair.serialize_der().into());
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(vec![made.cert.der().clone()], key)
        .unwrap();
    let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(config));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            let _ = acceptor.accept(socket).await;
        }
    });
    format!("https://localhost:{port}")
}
