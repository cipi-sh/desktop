//! The servers of the app's previous version (2.0), which kept them in
//! `~/Library/Application Support/Cipi/cipi-desktop.json`.

use serde::Deserialize;

/// One connection of version 2.0.
#[derive(Debug, Deserialize)]
pub(crate) struct Previous {
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub ip: Option<String>,
    #[serde(default)]
    pub is_active: Option<bool>,
    #[serde(default)]
    token_ref: Option<String>,
}

impl Previous {
    /// Its token is in the Keychain. A token the even older Electron app had
    /// encrypted for itself is not readable any more.
    pub fn has_token(&self) -> bool {
        self.token_ref.as_deref() == Some("keychain")
    }
}

#[derive(Deserialize)]
struct File {
    #[serde(default)]
    servers: Vec<serde_json::Value>,
}

/// Its servers, by name. A file that is not one, or an entry that makes no
/// sense, is skipped: a first run must not fail over it.
pub(crate) fn servers(bytes: &[u8]) -> Vec<Previous> {
    let Ok(file) = serde_json::from_slice::<File>(bytes) else {
        return Vec::new();
    };
    let mut servers: Vec<Previous> = file
        .servers
        .into_iter()
        .filter_map(|value| serde_json::from_value(value).ok())
        .collect();
    servers.sort_by_key(|server| server.name.to_lowercase());
    servers
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_servers_of_version_2() {
        let file = br#"{"version":1,"nextId":4,"settings":{"theme":"system"},"servers":[
            {"id":2,"name":"staging","url":"https://staging.example.com","ip":null,"is_active":false,"last_connected_at":null,"last_error":null,"created_at":null,"token":"djEw"},
            {"id":1,"name":"Production","url":"https://vps.example.com","ip":"203.0.113.10","last_connected_at":"2026-01-02T03:04:05.000Z","last_error":null,"created_at":"x","token_ref":"keychain"},
            {"id":3,"name":7}
        ]}"#;
        let read = servers(file);
        let names: Vec<_> = read.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, ["Production", "staging"]);
        assert_eq!(
            read.iter().map(Previous::has_token).collect::<Vec<_>>(),
            [true, false]
        );
        assert_eq!(read.last().and_then(|s| s.is_active), Some(false));
        assert!(servers(b"nope").is_empty());
        assert!(servers(b"{}").is_empty());
    }
}
