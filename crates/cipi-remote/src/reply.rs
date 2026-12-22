use std::collections::BTreeMap;

use serde_json::{Map, Value};

use crate::error::{ErrorKind, RemoteError};

/// What a call says about the connection to its server.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Contact {
    /// The server answered: it is there and takes this token.
    Fine,
    /// The connection is broken, in the words to show beside the server.
    Broken(String),
}

impl Contact {
    /// Reads it off the outcome of a call. A refusal such as 404 or 422 still
    /// proves the server is there.
    pub fn of<T>(outcome: &Result<T, RemoteError>) -> Option<Self> {
        match outcome {
            Ok(_) => Some(Self::Fine),
            Err(e) if e.breaks_connection() => Some(Self::Broken(e.message.clone())),
            Err(e) => e.status.map(|_| Self::Fine),
        }
    }
}

/// Turns an HTTP answer into its JSON, or into the error it stands for.
pub(crate) fn read(
    status: u16,
    content_type: Option<&str>,
    location: Option<&str>,
    body: &[u8],
) -> Result<Value, RemoteError> {
    let json: Option<Value> = serde_json::from_slice(body).ok();
    let web_page = content_type.is_some_and(|t| t.trim_start().starts_with("text/html"));
    match status {
        200..=299 => match json {
            Some(value) => Ok(value),
            None if body.iter().all(u8::is_ascii_whitespace) => Ok(Value::Object(Map::new())),
            None if web_page => Err(not_cipi(status)),
            None => Ok(Value::String(String::from_utf8_lossy(body).into_owned())),
        },
        300..=399 => Err(RemoteError {
            status: Some(status),
            ..RemoteError::new(
                ErrorKind::NotCipi,
                match location {
                    Some(to) => format!(
                        "The server sends this address elsewhere, to {to}. Use the address its API answers at."
                    ),
                    None => "The server sends this address elsewhere. Use the address its API answers at.".to_owned(),
                },
            )
        }),
        _ => Err(refusal(status, json.as_ref(), web_page)),
    }
}

fn not_cipi(status: u16) -> RemoteError {
    RemoteError {
        status: Some(status),
        ..RemoteError::new(
            ErrorKind::NotCipi,
            "Something answers here, but it is not Cipi's API. Check the address, and that the API is on (sudo cipi api) on the server.",
        )
    }
}

fn refusal(status: u16, json: Option<&Value>, web_page: bool) -> RemoteError {
    let said = json.and_then(|body| {
        ["error", "message"]
            .into_iter()
            .find_map(|key| body.get(key).and_then(Value::as_str))
            .map(plain)
            .filter(|text| !text.is_empty())
    });
    if json.is_none() && (web_page || status == 404) && status < 500 {
        return not_cipi(status);
    }
    let mentions = |words: &str| said.as_deref().is_some_and(|s| s.contains(words));
    let kind = match status {
        401 => ErrorKind::Unauthorized,
        403 if mentions("IP not allowed") => ErrorKind::IpNotAllowed,
        403 => ErrorKind::Forbidden,
        404 => ErrorKind::NotFound,
        409 | 423 => ErrorKind::Conflict,
        408 | 504 => ErrorKind::Timeout,
        429 => ErrorKind::RateLimited,
        503 if mentions(" needs Cipi ") => ErrorKind::NeedsNewerCipi,
        500..=599 => ErrorKind::Server,
        _ => ErrorKind::Invalid,
    };
    RemoteError {
        kind,
        message: match (kind, said) {
            (ErrorKind::Unauthorized, _) => {
                "The server does not take this API token. It is wrong, expired or revoked."
                    .to_owned()
            }
            (_, Some(said)) => said,
            (_, None) => format!("The server answered with an error ({status})."),
        },
        status: Some(status),
        errors: json.map(field_errors).unwrap_or_default(),
    }
}

/// Validation errors by field, and the reasons of a refused change (nginx
/// directives, for one) under `reasons`.
fn field_errors(body: &Value) -> BTreeMap<String, Vec<String>> {
    let texts = |value: &Value| -> Vec<String> {
        match value {
            Value::Array(items) => items.iter().filter_map(Value::as_str).map(plain).collect(),
            Value::String(text) => vec![plain(text)],
            _ => Vec::new(),
        }
    };
    let mut out = BTreeMap::new();
    if let Some(Value::Object(errors)) = body.get("errors") {
        out.extend(
            errors
                .iter()
                .map(|(field, value)| (field.clone(), texts(value))),
        );
    }
    if let Some(reasons) = body.get("reasons") {
        out.insert("reasons".to_owned(), texts(reasons));
    }
    if body.get("forge_refused").and_then(Value::as_bool) == Some(true) {
        out.insert("forge_refused".to_owned(), Vec::new());
    }
    out.retain(|field, texts| !texts.is_empty() || field == "forge_refused");
    out
}

/// A message without the colours and rules an older API passes on from the
/// command line.
pub(crate) fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\u{1b}' => {
                if chars.next_if_eq(&'[').is_some() {
                    while chars.next_if(|c| !c.is_ascii_alphabetic()).is_some() {}
                    let _ = chars.next();
                }
            }
            '━' => {}
            c => out.push(c),
        }
    }
    out.trim().to_owned()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    const JSON: Option<&str> = Some("application/json");
    const HTML: Option<&str> = Some("text/html; charset=UTF-8");

    fn error(status: u16, content_type: Option<&str>, body: &str) -> RemoteError {
        read(status, content_type, None, body.as_bytes()).unwrap_err()
    }

    #[test]
    fn answers_are_json_text_or_nothing() {
        for (status, content_type, body, value) in [
            (
                200,
                JSON,
                r#"{"data":[1]}"#,
                serde_json::json!({"data":[1]}),
            ),
            (
                202,
                JSON,
                r#"{"job_id":"a"}"#,
                serde_json::json!({"job_id":"a"}),
            ),
            (204, None, "", serde_json::json!({})),
            (
                200,
                Some("text/plain"),
                "ssh-ed25519 AAAA",
                serde_json::json!("ssh-ed25519 AAAA"),
            ),
        ] {
            assert_eq!(
                read(status, content_type, None, body.as_bytes()).unwrap(),
                value
            );
        }
    }

    #[test]
    fn refusals_have_a_kind_and_the_servers_words() {
        for (status, content_type, body, kind, says) in [
            (
                401,
                JSON,
                r#"{"message":"Unauthenticated."}"#,
                ErrorKind::Unauthorized,
                "does not take this API token",
            ),
            (
                403,
                JSON,
                r#"{"error":"IP not allowed: 198.51.100.7"}"#,
                ErrorKind::IpNotAllowed,
                "198.51.100.7",
            ),
            (
                403,
                JSON,
                r#"{"message":"Invalid ability provided."}"#,
                ErrorKind::Forbidden,
                "Invalid ability",
            ),
            (
                404,
                JSON,
                r#"{"error":"App 'x' not found"}"#,
                ErrorKind::NotFound,
                "App 'x'",
            ),
            (404, HTML, "<html>", ErrorKind::NotCipi, "not Cipi's API"),
            (404, None, "nope", ErrorKind::NotCipi, "not Cipi's API"),
            (
                409,
                JSON,
                r#"{"error":"busy"}"#,
                ErrorKind::Conflict,
                "busy",
            ),
            (
                422,
                JSON,
                r#"{"error":"\u001b[31mNo\u001b[0m ━━"}"#,
                ErrorKind::Invalid,
                "No",
            ),
            (429, HTML, "", ErrorKind::NotCipi, "not Cipi's API"),
            (
                429,
                JSON,
                r#"{"message":"Too Many Attempts."}"#,
                ErrorKind::RateLimited,
                "Too Many",
            ),
            (
                503,
                JSON,
                r#"{"error":"Shield needs Cipi 6.0.0."}"#,
                ErrorKind::NeedsNewerCipi,
                "6.0.0",
            ),
            (503, HTML, "<html>", ErrorKind::Server, "(503)"),
            (500, JSON, "{}", ErrorKind::Server, "(500)"),
            (
                200,
                HTML,
                "<html>Welcome</html>",
                ErrorKind::NotCipi,
                "not Cipi's API",
            ),
        ] {
            let e = error(status, content_type, body);
            assert_eq!(e.kind, kind, "{status} {body}");
            assert!(e.message.contains(says), "{status} {body}: {}", e.message);
            assert_eq!(e.status, Some(status));
        }
    }

    #[test]
    fn a_redirect_names_where_it_goes() {
        let e = read(301, HTML, Some("https://www.example.com/"), b"").unwrap_err();
        assert_eq!(e.kind, ErrorKind::NotCipi);
        assert!(e.message.contains("https://www.example.com/"));
    }

    #[test]
    fn validation_errors_keep_their_fields() {
        let e = error(
            422,
            JSON,
            r#"{"message":"Bad.","errors":{"domain":["Taken.","Too long."],"n":"x"},"reasons":["line 3"],"forge_refused":true}"#,
        );
        assert_eq!(e.message, "Bad.");
        assert_eq!(e.errors["domain"], ["Taken.", "Too long."]);
        assert_eq!(e.errors["n"], ["x"]);
        assert_eq!(e.errors["reasons"], ["line 3"]);
        assert!(e.errors.contains_key("forge_refused"));
    }

    #[test]
    fn only_some_errors_mean_the_connection_is_broken() {
        let contact = |status, body: &str| Contact::of(&read(status, JSON, None, body.as_bytes()));
        assert_eq!(contact(200, "{}"), Some(Contact::Fine));
        assert_eq!(contact(404, r#"{"error":"no"}"#), Some(Contact::Fine));
        assert_eq!(contact(422, r#"{"error":"no"}"#), Some(Contact::Fine));
        assert_eq!(
            contact(503, r#"{"error":"This needs Cipi 6.0.0"}"#),
            Some(Contact::Fine)
        );
        assert!(matches!(contact(401, "{}"), Some(Contact::Broken(_))));
        assert!(matches!(contact(500, "{}"), Some(Contact::Broken(_))));
        let stopped: Result<(), _> = Err(RemoteError::new(ErrorKind::Cancelled, "stopped"));
        assert_eq!(Contact::of(&stopped), None);
    }
}
