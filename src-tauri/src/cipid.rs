//! The window's way to cipid, the daemon that holds the API tokens and runs
//! the local environment: HTTP/1.1 over its Unix socket
//! (~/.cipi/local/cipid.sock). Only the standard library and serde_json, so
//! this module is tested without Tauri.

use serde_json::Value;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::time::Duration;

/// Where cipid listens: $CIPI_LOCAL_SOCKET, else ~/.cipi/local/cipid.sock —
/// the same rule as cipi-cli (pkg/local).
pub fn socket_path() -> PathBuf {
    if let Ok(p) = std::env::var("CIPI_LOCAL_SOCKET") {
        if !p.is_empty() {
            return PathBuf::from(p);
        }
    }
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(home).join(".cipi").join("local").join("cipid.sock")
}

/// Is cipid answering?
pub fn is_up(socket: &PathBuf) -> bool {
    UnixStream::connect(socket).is_ok()
}

/// An answer of cipid.
#[derive(Debug)]
pub struct Answer {
    pub status: u16,
    pub body: Vec<u8>,
}

/// One request, one connection (Connection: close).
pub fn request(socket: &PathBuf, method: &str, path: &str, body: Option<&[u8]>) -> io::Result<Answer> {
    let mut stream = UnixStream::connect(socket)?;
    stream.set_write_timeout(Some(Duration::from_secs(30)))?;
    let body = body.unwrap_or(b"");
    let head = format!(
        "{method} {path} HTTP/1.1\r\nHost: cipid\r\nAccept: application/json\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()?;

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw)?;
    parse_response(&raw)
}

/// A channel of the interface (servers:list, api:call…), answered by cipid.
pub fn ipc(socket: &PathBuf, channel: &str, args: &Value) -> Result<Value, String> {
    let body = serde_json::to_vec(args).map_err(|e| e.to_string())?;
    let answer = request(socket, "POST", &format!("/ipc/{}", encode_path(channel)), Some(&body))
        .map_err(|e| format!("Cipi's background service (cipid) is not answering: {e}"))?;
    if answer.status >= 400 {
        return Err(String::from_utf8_lossy(&answer.body).trim().to_string());
    }
    if answer.body.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(&answer.body).map_err(|e| e.to_string())
}

fn encode_path(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b':' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Parses an HTTP/1.1 response: status, headers, and a body sent with a
/// Content-Length or in chunks (Go's server chunks a large answer).
pub fn parse_response(raw: &[u8]) -> io::Result<Answer> {
    let bad = |m: &str| io::Error::new(io::ErrorKind::InvalidData, m.to_string());
    let split = find(raw, b"\r\n\r\n").ok_or_else(|| bad("no end of headers"))?;
    let head = String::from_utf8_lossy(&raw[..split]);
    let mut lines = head.split("\r\n");
    let status_line = lines.next().ok_or_else(|| bad("no status line"))?;
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| bad("bad status line"))?;
    let mut chunked = false;
    let mut length: Option<usize> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let (k, v) = (k.trim().to_ascii_lowercase(), v.trim());
            if k == "transfer-encoding" && v.eq_ignore_ascii_case("chunked") {
                chunked = true;
            } else if k == "content-length" {
                length = v.parse().ok();
            }
        }
    }
    let rest = &raw[split + 4..];
    let body = if chunked {
        dechunk(rest).ok_or_else(|| bad("bad chunked body"))?
    } else if let Some(n) = length {
        rest[..n.min(rest.len())].to_vec()
    } else {
        rest.to_vec()
    };
    Ok(Answer { status, body })
}

fn dechunk(mut data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let eol = find(data, b"\r\n")?;
        let size_text = std::str::from_utf8(&data[..eol]).ok()?;
        let size = usize::from_str_radix(size_text.split(';').next()?.trim(), 16).ok()?;
        data = &data[eol + 2..];
        if size == 0 {
            return Some(out);
        }
        if data.len() < size + 2 {
            return None;
        }
        out.extend_from_slice(&data[..size]);
        data = &data[size + 2..];
    }
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// Follows cipid's events (GET /events) and hands each one to `on_event`
/// until the connection ends. The caller reconnects.
pub fn follow_events(socket: &PathBuf, mut on_event: impl FnMut(String, Value)) -> io::Result<()> {
    let mut stream = UnixStream::connect(socket)?;
    stream.write_all(b"GET /events HTTP/1.1\r\nHost: cipid\r\nAccept: text/event-stream\r\n\r\n")?;
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    // Headers first.
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return Ok(());
        }
        if line == "\r\n" || line == "\n" {
            break;
        }
    }
    // Then a chunked stream of "data: {...}" lines; chunk sizes are skipped.
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return Ok(());
        }
        if let Some(data) = line.trim_end().strip_prefix("data: ") {
            if let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(data) {
                if let Some(Value::String(event)) = obj.get("event") {
                    on_event(event.clone(), obj.get("payload").cloned().unwrap_or(Value::Null));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_length_and_chunked_bodies() {
        let a = parse_response(b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\ntrue").unwrap();
        assert_eq!((a.status, a.body.as_slice()), (200, b"true".as_slice()));
        let b = parse_response(b"HTTP/1.1 404 Not Found\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n").unwrap();
        assert_eq!((b.status, b.body.as_slice()), (404, b"hello world".as_slice()));
    }

    #[test]
    fn encodes_channels() {
        assert_eq!(encode_path("servers:list"), "servers:list");
        assert_eq!(encode_path("a b/c"), "a%20b%2Fc");
    }
}
