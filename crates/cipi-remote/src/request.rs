use std::time::Duration;

use percent_encoding::percent_decode_str;
use serde::Deserialize;
use serde_json::{Map, Value};
use url::form_urlencoded;

use crate::address::not_a_path;
use crate::error::RemoteError;

/// The methods the API uses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
#[allow(missing_docs)]
pub enum Method {
    Get,
    Post,
    Put,
    Patch,
    Delete,
}

/// One call to the API, checked: it can only go under `/api` of the server.
#[derive(Debug, Clone, PartialEq)]
pub struct Call {
    /// How.
    pub method: Method,
    /// The path under `/api`, starting with a slash.
    pub(crate) path: String,
    /// The query, encoded.
    pub(crate) query: String,
    /// The JSON body.
    pub(crate) body: Option<Value>,
    /// How long the server may take.
    pub(crate) timeout: Duration,
}

impl Call {
    /// A call to `path`, such as `/apps/shop`. `timeout` replaces the usual one
    /// for that path, within reason.
    pub fn new(
        method: Method,
        path: &str,
        query: Option<&Map<String, Value>>,
        body: Option<Value>,
        timeout: Option<Duration>,
    ) -> Result<Self, RemoteError> {
        check_path(path)?;
        let timeout = timeout.map_or_else(
            || usual_timeout(method, path),
            |t| t.clamp(Duration::from_secs(1), Duration::from_secs(900)),
        );
        Ok(Self {
            method,
            path: path.to_owned(),
            query: query.map(encode_query).unwrap_or_default(),
            body,
            timeout,
        })
    }

    /// `GET path`.
    pub fn get(path: &str) -> Result<Self, RemoteError> {
        Self::new(Method::Get, path, None, None, None)
    }
}

/// Refuses a path that could leave `/api`, or carry a query of its own.
fn check_path(path: &str) -> Result<(), RemoteError> {
    let mut decoded = path.to_owned();
    for _ in 0..3 {
        decoded = percent_decode_str(&decoded)
            .decode_utf8_lossy()
            .into_owned();
    }
    let climbs = decoded
        .split(['/', '\\'])
        .any(|part| part == "." || part == "..");
    let odd = |c: char| c.is_control() || c.is_whitespace() || matches!(c, '?' | '#' | '\\');
    if !path.starts_with('/') || path.starts_with("//") || path.contains(odd) || climbs {
        return Err(not_a_path(path));
    }
    Ok(())
}

/// Encodes a query as Laravel reads it: empty ones left out, booleans as 1
/// and 0, lists as `name[]`.
fn encode_query(query: &Map<String, Value>) -> String {
    let mut out = form_urlencoded::Serializer::new(String::new());
    for (name, value) in query {
        match value {
            Value::Array(items) => {
                let name = format!("{name}[]");
                for text in items.iter().filter_map(scalar) {
                    out.append_pair(&name, &text);
                }
            }
            value => {
                if let Some(text) = scalar(value) {
                    out.append_pair(name, &text);
                }
            }
        }
    }
    out.finish()
}

fn scalar(value: &Value) -> Option<String> {
    match value {
        Value::Bool(on) => Some(u8::from(*on).to_string()),
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        _ => None,
    }
}

/// Most answers come in a moment; some make the server measure every home,
/// list buckets or install a client before they answer.
fn usual_timeout(method: Method, path: &str) -> Duration {
    let slow = |prefixes: &[&str]| prefixes.iter().any(|p| path.starts_with(p));
    let seconds = match method {
        _ if slow(&["/zt/mesh"]) => 240,
        _ if slow(&["/disk", "/backups/runs", "/backups/destinations"]) => 180,
        Method::Get if slow(&["/aws/instances", "/serverless", "/firewall/real-ip"]) => 90,
        Method::Get => 60,
        _ if slow(&[
            "/sync/check",
            "/services",
            "/server/domain",
            "/notifications",
        ]) =>
        {
            120
        }
        _ => 60,
    };
    Duration::from_secs(seconds)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use serde_json::json;

    fn query(value: Value) -> String {
        encode_query(value.as_object().unwrap())
    }

    #[test]
    fn only_paths_under_the_api_are_calls() {
        for path in [
            "/status",
            "/apps/shop/env",
            "/mailer/users/info%40example.com",
            "/firewall/bans/2001:db8::1",
            "/docker/registries/ghcr.io",
            "/apps/a..b",
        ] {
            assert!(Call::get(path).is_ok(), "{path}");
        }
        for path in [
            "",
            "status",
            "//evil.example.com/x",
            "/../../etc",
            "/apps/../../x",
            "/apps/%2e%2e/%2E%2E/x",
            "/apps/%252e%252e/x",
            "/apps/..%2f..%2fx",
            "/apps/..%5c",
            "/apps/.",
            "/apps?name=x",
            "/apps#x",
            "/apps/a b",
            "/apps\\..\\x",
            "/apps/a\nb",
        ] {
            assert!(Call::get(path).is_err(), "{path:?}");
        }
    }

    #[test]
    fn queries_are_as_laravel_reads_them() {
        for (value, encoded) in [
            (json!({}), ""),
            (json!({"b": true, "a": null, "c": false}), "b=1&c=0"),
            (
                json!({"n": 3, "f": 1.5, "s": "a b&c", "e": ""}),
                "f=1.5&n=3&s=a+b%26c",
            ),
            (json!({"keys": ["x", 2, null]}), "keys%5B%5D=x&keys%5B%5D=2"),
        ] {
            assert_eq!(query(value), encoded);
        }
    }

    #[test]
    fn slow_calls_get_the_time_they_need() {
        for (method, path, seconds) in [
            (Method::Get, "/status", 60),
            (Method::Get, "/disk", 180),
            (Method::Get, "/disk/dbs", 180),
            (Method::Get, "/backups/runs", 180),
            (Method::Post, "/zt/mesh", 240),
            (Method::Post, "/apps", 60),
        ] {
            assert_eq!(usual_timeout(method, path).as_secs(), seconds, "{path}");
        }
        let asked = |s| Some(Duration::from_secs(s));
        let call = |s| Call::new(Method::Get, "/disk", None, None, asked(s)).unwrap();
        assert_eq!(call(5).timeout.as_secs(), 5);
        assert_eq!(call(99_999).timeout.as_secs(), 900);
    }
}
