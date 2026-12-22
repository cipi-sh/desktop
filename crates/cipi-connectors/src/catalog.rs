use std::collections::BTreeSet;

use serde_json::Value;

/// The names of the fields of a connector that are never shown again.
pub(crate) fn secret_fields(catalog: &[Value], connector: &str) -> BTreeSet<String> {
    let entry = catalog
        .iter()
        .find(|c| c.get("key").and_then(Value::as_str) == Some(connector));
    let fields = entry
        .and_then(|c| c.get("fields"))
        .and_then(Value::as_array);
    fields
        .into_iter()
        .flatten()
        .filter(|f| {
            f.get("secret").and_then(Value::as_bool) == Some(true)
                || f.get("type").and_then(Value::as_str) == Some("password")
        })
        .filter_map(|f| f.get("name").and_then(Value::as_str).map(str::to_owned))
        .collect()
}

/// The shortest secret that is looked for in a message: anything shorter would
/// blank out ordinary words.
const SHORTEST: usize = 6;

/// `message` without the secrets in it. Some providers take the key in the
/// address, which then turns up in errors of the connection.
pub(crate) fn redact(message: &str, secrets: impl IntoIterator<Item = String>) -> String {
    let mut secrets: Vec<String> = secrets
        .into_iter()
        .flat_map(|s| [percent_encoded(&s), s])
        .filter(|s| s.len() >= SHORTEST)
        .collect();
    secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
    let mut out = message.to_owned();
    for secret in secrets {
        out = out.replace(&secret, "•••");
    }
    out
}

fn percent_encoded(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                char::from(b).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn passwords_are_secret_even_when_the_flag_is_missing() {
        let catalog = [json!({ "key": "dns", "fields": [
            { "name": "email", "type": "text", "secret": false },
            { "name": "token", "type": "textarea", "secret": true },
            { "name": "old", "type": "password" },
        ] })];
        let found = secret_fields(&catalog, "dns");
        assert_eq!(found, ["old", "token"].map(str::to_owned).into());
        assert!(secret_fields(&catalog, "other").is_empty());
    }

    #[test]
    fn secrets_are_taken_out_of_messages_as_written_and_as_encoded() {
        let message =
            "cURL error 6 for https://api.example.com/?user=alex&key=ab%2Bcd%2Fef and ab+cd/ef";
        assert_eq!(
            redact(message, ["ab+cd/ef".to_owned(), "alex".to_owned()]),
            "cURL error 6 for https://api.example.com/?user=alex&key=••• and •••"
        );
    }
}
