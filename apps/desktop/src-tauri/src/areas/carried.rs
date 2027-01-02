//! Bytes that come from the window with a request: a picture, a file, an
//! attachment. They are the whole body; what they are is JSON in the `put`
//! header, percent-encoded since a header holds no accents.

use serde::de::DeserializeOwned;
use tauri::http::HeaderMap;
use tauri::ipc::InvokeBody;

use crate::error::GuiError;

/// What came, and its bytes. `thing` is what to call it when it is not whole.
pub fn carried<T: DeserializeOwned>(
    headers: &HeaderMap,
    body: &InvokeBody,
    thing: &str,
) -> Result<(T, Vec<u8>), GuiError> {
    let what = headers
        .get("put")
        .and_then(|h| h.to_str().ok())
        .and_then(decoded)
        .and_then(|json| serde_json::from_str(&json).ok());
    what.zip(bytes(body)).ok_or_else(|| {
        GuiError::daemon(
            "invalid",
            format!("The {thing} did not arrive whole. Try again."),
        )
    })
}

/// A window that cannot use the protocol of Tauri sends its messages in
/// another way until it is closed, and there bytes are a list of numbers.
fn bytes(body: &InvokeBody) -> Option<Vec<u8>> {
    match body {
        InvokeBody::Raw(bytes) => Some(bytes.clone()),
        InvokeBody::Json(list) => list
            .as_array()?
            .iter()
            .map(|n| u8::try_from(n.as_u64()?).ok())
            .collect(),
    }
}

/// Undoes `encodeURIComponent`.
fn decoded(text: &str) -> Option<String> {
    let mut out = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let pair = [bytes.next()?, bytes.next()?];
            out.push(u8::from_str_radix(std::str::from_utf8(&pair).ok()?, 16).ok()?);
        } else {
            out.push(byte);
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;
    use serde_json::{json, Value};

    fn read(put: &str, body: InvokeBody) -> Result<(Value, Vec<u8>), GuiError> {
        let mut headers = HeaderMap::new();
        headers.insert("put", put.parse().unwrap());
        carried(&headers, &body, "file")
    }

    #[test]
    fn takes_bytes_however_the_window_sends_them() {
        let whole = (json!({ "a": "è" }), vec![0, 137, 255]);
        let put = "%7B%22a%22%3A%22%C3%A8%22%7D";
        assert_eq!(
            read(put, InvokeBody::Raw(vec![0, 137, 255])).unwrap(),
            whole
        );
        assert_eq!(
            read(put, InvokeBody::Json(json!([0, 137, 255]))).unwrap(),
            whole
        );
    }

    #[test]
    fn says_when_something_is_missing() {
        for (put, body) in [
            ("%7", InvokeBody::Raw(vec![1])),
            ("no", InvokeBody::Raw(vec![1])),
            ("%7B%7D", InvokeBody::Json(json!({}))),
            ("%7B%7D", InvokeBody::Json(json!([1, 256]))),
            ("%7B%7D", InvokeBody::Json(json!([1, "2"]))),
        ] {
            let wrong = read(put, body).unwrap_err();
            assert_eq!(wrong.code, "invalid");
            assert_eq!(wrong.message, "The file did not arrive whole. Try again.");
        }
    }

    /// Without it the window never uses the protocol of Tauri: everything
    /// goes the other way, and a picture becomes a list of millions of numbers.
    #[test]
    fn the_window_may_use_the_protocol_of_tauri() {
        let conf: Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let csp = conf["app"]["security"]["csp"].as_str().unwrap();
        let connect: Vec<&str> = csp
            .split(';')
            .find_map(|d| d.trim().strip_prefix("connect-src "))
            .unwrap()
            .split_whitespace()
            .collect();
        for source in ["ipc:", "http://ipc.localhost"] {
            assert!(connect.contains(&source), "{source}");
        }
        // The page says it too, for when it is not Tauri that serves it, and
        // what one of the two forbids is forbidden.
        let page = include_str!("../../../index.html");
        assert!(page.contains(&format!("content=\"{csp}\"")), "{csp}");
    }
}
