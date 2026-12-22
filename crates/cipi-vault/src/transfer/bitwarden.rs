use std::collections::HashMap;

use serde::Deserialize;

use super::entry::{collect, Entry, Shape};
use super::{seconds, unreadable, Incoming, LeftOut};
use crate::error::VaultError;
use crate::model::{OldPassword, Secret};

/// Bitwarden writes `null` where there is nothing.
fn or_empty<'de, D, T>(from: D) -> Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Default + Deserialize<'de>,
{
    Ok(Option::<T>::deserialize(from)?.unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Export {
    #[serde(default, deserialize_with = "or_empty")]
    folders: Vec<Named>,
    #[serde(default, deserialize_with = "or_empty")]
    collections: Vec<Named>,
    #[serde(default)]
    items: Vec<Exported>,
}

#[derive(Deserialize)]
struct Named {
    #[serde(default, deserialize_with = "or_empty")]
    id: String,
    #[serde(default, deserialize_with = "or_empty")]
    name: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Exported {
    #[serde(rename = "type")]
    kind: u32,
    #[serde(deserialize_with = "or_empty")]
    name: String,
    #[serde(deserialize_with = "or_empty")]
    notes: Secret,
    #[serde(deserialize_with = "or_empty")]
    favorite: bool,
    folder_id: Option<String>,
    #[serde(deserialize_with = "or_empty")]
    collection_ids: Vec<String>,
    #[serde(deserialize_with = "or_empty")]
    fields: Vec<ExtraField>,
    #[serde(deserialize_with = "or_empty")]
    login: LoginPart,
    #[serde(deserialize_with = "or_empty")]
    card: HashMap<String, Option<String>>,
    #[serde(deserialize_with = "or_empty")]
    identity: HashMap<String, Option<String>>,
    #[serde(deserialize_with = "or_empty")]
    ssh_key: SshPart,
    #[serde(deserialize_with = "or_empty")]
    password_history: Vec<Earlier>,
    creation_date: Option<String>,
    revision_date: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ExtraField {
    #[serde(deserialize_with = "or_empty")]
    name: String,
    #[serde(deserialize_with = "or_empty")]
    value: Secret,
    #[serde(rename = "type")]
    kind: u32,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct LoginPart {
    #[serde(deserialize_with = "or_empty")]
    uris: Vec<Uri>,
    #[serde(deserialize_with = "or_empty")]
    username: String,
    #[serde(deserialize_with = "or_empty")]
    password: Secret,
    #[serde(deserialize_with = "or_empty")]
    totp: Secret,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Uri {
    #[serde(deserialize_with = "or_empty")]
    uri: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct SshPart {
    #[serde(deserialize_with = "or_empty")]
    private_key: Secret,
    #[serde(deserialize_with = "or_empty")]
    public_key: String,
    #[serde(deserialize_with = "or_empty")]
    key_fingerprint: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Earlier {
    #[serde(deserialize_with = "or_empty")]
    password: Secret,
    last_used_date: Option<String>,
}

/// `cardholderName` as `Cardholder name`.
fn words(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c.is_ascii_uppercase() {
            out.push(' ');
            out.push(c.to_ascii_lowercase());
        } else if out.is_empty() {
            out.push(c.to_ascii_uppercase());
        } else {
            out.push(c);
        }
    }
    out
}

/// A card's or an identity's details as fields, in a steady order.
fn add_details(entry: &mut Entry, details: HashMap<String, Option<String>>, hidden: &[&str]) {
    let mut details: Vec<_> = details.into_iter().collect();
    details.sort();
    for (name, value) in details {
        if let Some(value) = value {
            entry.add_field(&words(&name), value, hidden.contains(&name.as_str()));
        }
    }
}

/// Reads an unencrypted Bitwarden JSON export.
pub(super) fn read(json: serde_json::Value, now: u64) -> Result<Incoming, VaultError> {
    if json.get("encrypted").and_then(serde_json::Value::as_bool) == Some(true) {
        return Err(unreadable(
            "This Bitwarden export is encrypted. Export again and choose the format .json, without a password; Cipi can delete the file after the import.",
        ));
    }
    let export: Export = serde_json::from_value(json)
        .map_err(|_| unreadable("This Bitwarden export could not be read. Export it again."))?;
    let groups: HashMap<String, String> = export
        .folders
        .into_iter()
        .chain(export.collections)
        .map(|group| (group.id, group.name))
        .collect();
    let mut entries = Vec::new();
    for item in export.items {
        let folder = item
            .folder_id
            .iter()
            .chain(&item.collection_ids)
            .find_map(|id| groups.get(id).cloned())
            .unwrap_or_default();
        let mut entry = Entry {
            name: item.name,
            notes: item.notes,
            favorite: item.favorite,
            folder,
            username: item.login.username,
            password: item.login.password,
            urls: item.login.uris.into_iter().map(|u| u.uri).collect(),
            created_at: item.creation_date.as_deref().and_then(seconds),
            updated_at: item.revision_date.as_deref().and_then(seconds),
            history: item
                .password_history
                .into_iter()
                .map(|old| OldPassword {
                    password: old.password,
                    replaced_at: old
                        .last_used_date
                        .as_deref()
                        .and_then(seconds)
                        .unwrap_or(now),
                })
                .collect(),
            ..Entry::default()
        };
        entry.add_code("", item.login.totp);
        match item.kind {
            1 => {}
            2 => entry.shape = Shape::Note,
            3 => add_details(&mut entry, item.card, &["number", "code"]),
            4 => {
                add_details(
                    &mut entry,
                    item.identity,
                    &["ssn", "passportNumber", "licenseNumber"],
                );
            }
            5 => {
                let key = item.ssh_key;
                entry.shape = Shape::key(key.private_key, &key.public_key, &key.key_fingerprint);
            }
            _ => {
                entries.push(Err(LeftOut {
                    name: entry.name,
                    reason: "It is of a kind Cipi does not know.".to_owned(),
                }));
                continue;
            }
        }
        for field in item.fields {
            entry.add_field(&field.name, field.value, field.kind == 1);
        }
        entries.push(Ok(entry));
    }
    Ok(collect(entries, now))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::model::ItemData;

    #[test]
    fn every_kind_comes_in() {
        let json = serde_json::json!({
            "encrypted": false,
            "folders": [{"id": "f", "name": "Clients/Acme"}],
            "items": [
                {"type": 1, "name": "Panel", "folderId": "f", "favorite": true, "notes": null,
                 "creationDate": "2024-01-01T00:00:00.000Z", "revisionDate": "2024-02-01T00:00:00.000Z",
                 "login": {"uris": [{"match": null, "uri": "https://panel.example.com"}], "username": "jo",
                           "password": "pw", "totp": "GEZDGNBVGY3TQOJQ"},
                 "fields": [{"name": "PIN", "value": "9", "type": 1}, {"name": "Ref", "value": "8", "type": 0}],
                 "passwordHistory": [{"lastUsedDate": "2023-01-01T00:00:00Z", "password": "older"}]},
                {"type": 2, "name": "Wi-Fi", "notes": "guest", "secureNote": {"type": 0}},
                {"type": 3, "name": "Visa", "card": {"cardholderName": "J", "number": "4111", "code": "1", "brand": null}},
                {"type": 4, "name": "Me", "identity": {"firstName": "Jo", "ssn": "1-2"}},
                {"type": 5, "name": "Deploy", "sshKey": {"privateKey": "-----BEGIN", "publicKey": "", "keyFingerprint": "SHA256:x"}},
                {"type": 9, "name": "Later"},
                {"type": 1, "name": "Blank", "login": {}}
            ]
        });
        let incoming = read(json, 99).unwrap();
        let items = &incoming.data.items;
        let kinds: Vec<_> = items
            .iter()
            .map(|i| (i.name.as_str(), i.data.kind()))
            .collect();
        assert_eq!(
            kinds,
            [
                ("Panel", "login"),
                ("Wi-Fi", "note"),
                ("Visa", "login"),
                ("Me", "login"),
                ("Deploy", "ssh_key")
            ]
        );
        let ItemData::Login(login) = &items[0].data else {
            unreachable!()
        };
        assert_eq!(items[0].folder, "Clients/Acme");
        assert!(items[0].favorite);
        assert_eq!(
            (items[0].created_at, items[0].updated_at),
            (1_704_067_200, 1_706_745_600)
        );
        assert_eq!(login.password.expose(), "pw");
        assert_eq!(login.history[0].password.expose(), "older");
        assert_eq!(
            (login.fields[0].hidden, login.fields[1].hidden),
            (true, false)
        );
        let ItemData::Login(card) = &items[2].data else {
            unreachable!()
        };
        let labels: Vec<_> = card
            .fields
            .iter()
            .map(|f| (f.label.as_str(), f.hidden))
            .collect();
        assert_eq!(
            labels,
            [("Cardholder name", false), ("Code", true), ("Number", true)]
        );
        let left: Vec<_> = incoming.left_out.iter().map(|l| l.name.as_str()).collect();
        assert_eq!(left, ["Later", "Blank"]);
    }

    #[test]
    fn an_encrypted_export_says_how_to_make_a_plain_one() {
        let error = read(serde_json::json!({"encrypted": true, "data": "2.x"}), 1).unwrap_err();
        assert!(error.to_string().contains("encrypted"));
    }
}
