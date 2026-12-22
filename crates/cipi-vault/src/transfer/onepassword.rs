//! 1Password's 1PUX: a zip whose `export.data` is JSON.

use std::io::{Cursor, Read};

use serde_json::Value;
use zeroize::Zeroizing;

use super::entry::{collect, Entry, Shape};
use super::{unreadable, Incoming, LeftOut, MAX_BYTES};
use crate::error::VaultError;
use crate::model::{DatabaseConnection, Engine, OldPassword};

const DATA: &str = "export.data";

/// The JSON inside a 1PUX, never more than the limit however it was packed.
fn unzip(bytes: &[u8]) -> Result<Zeroizing<Vec<u8>>, VaultError> {
    let other = || {
        unreadable("This zip is not a 1Password export: a .1pux file has an export.data inside.")
    };
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| other())?;
    let file = archive.by_name(DATA).map_err(|_| other())?;
    let limit = u64::try_from(MAX_BYTES).unwrap_or(u64::MAX);
    let mut data = Zeroizing::new(Vec::new());
    file.take(limit + 1)
        .read_to_end(&mut data)
        .map_err(|_| unreadable("This 1Password export is damaged. Export it again."))?;
    if data.len() > MAX_BYTES {
        return Err(unreadable("This export is too large to read."));
    }
    Ok(data)
}

fn text<'a>(value: &'a Value, name: &str) -> &'a str {
    value.get(name).and_then(Value::as_str).unwrap_or_default()
}

fn list<'a>(value: &'a Value, name: &str) -> impl Iterator<Item = &'a Value> {
    value
        .get(name)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
}

/// The text of a section field's typed value, and whether it is hidden.
fn section_value(value: &Value) -> Option<(String, bool)> {
    let (kind, inner) = value.as_object()?.iter().next()?;
    let hidden = matches!(
        kind.as_str(),
        "concealed" | "totp" | "creditCardNumber" | "cvv" | "pin"
    );
    let shown = match inner {
        Value::String(text) => text.clone(),
        Value::Number(number) if kind == "date" => day(number.as_i64()?),
        Value::Number(number) if kind == "monthYear" => {
            let number = number.as_i64()?;
            format!("{:04}-{:02}", number / 100, number % 100)
        }
        Value::Number(number) => number.to_string(),
        Value::Object(parts) => parts
            .values()
            .filter_map(Value::as_str)
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        _ => return None,
    };
    Some((shown, hidden))
}

/// A Unix time as `YYYY-MM-DD` (UTC).
fn day(seconds: i64) -> String {
    let days = seconds.div_euclid(86_400) + 719_468;
    let era = days.div_euclid(146_097);
    let of_era = days.rem_euclid(146_097);
    let year_of_era = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * of_year + 2) / 153;
    let date = of_year - (153 * shifted + 2) / 5 + 1;
    let month = if shifted < 10 {
        shifted + 3
    } else {
        shifted - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{date:02}")
}

fn engine_of(text: &str) -> Option<Engine> {
    match text.to_ascii_lowercase().as_str() {
        "mysql" => Some(Engine::Mysql),
        "mariadb" => Some(Engine::Mariadb),
        "postgresql" | "postgres" => Some(Engine::Postgres),
        _ => None,
    }
}

const DATABASE: &str = "102";
const API_CREDENTIAL: &str = "112";
const SSH_KEY: &str = "114";

/// The username and password a browser fills in.
fn sign_in(details: &Value, entry: &mut Entry) {
    for field in list(details, "loginFields") {
        match text(field, "designation") {
            "username" => text(field, "value").clone_into(&mut entry.username),
            "password" => entry.password = text(field, "value").into(),
            _ => {}
        }
    }
}

fn read_item(item: &Value, vault: &str) -> Result<Entry, LeftOut> {
    let empty = Value::Null;
    let overview = item.get("overview").unwrap_or(&empty);
    let details = item.get("details").unwrap_or(&empty);
    let category = text(item, "categoryUuid");
    let mut entry = Entry {
        name: text(overview, "title").to_owned(),
        folder: vault.to_owned(),
        notes: text(details, "notesPlain").into(),
        password: text(details, "password").into(),
        favorite: item.get("favIndex").and_then(Value::as_i64) > Some(0),
        created_at: item.get("createdAt").and_then(Value::as_u64),
        updated_at: item.get("updatedAt").and_then(Value::as_u64),
        tags: list(overview, "tags")
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
        urls: list(overview, "urls")
            .map(|url| text(url, "url").to_owned())
            .filter(|url| !url.is_empty())
            .collect(),
        history: list(details, "passwordHistory")
            .map(|old| OldPassword {
                password: text(old, "value").into(),
                replaced_at: old.get("time").and_then(Value::as_u64).unwrap_or_default(),
            })
            .filter(|old| !old.password.is_empty())
            .collect(),
        ..Entry::default()
    };
    if text(item, "state") == "archived" {
        entry.tags.push("Archived".to_owned());
    }
    if entry.urls.is_empty() && !text(overview, "url").is_empty() {
        entry.urls.push(text(overview, "url").to_owned());
    }
    sign_in(details, &mut entry);
    let mut database = DatabaseConnection::default();
    let mut key = None;
    for field in list(details, "sections").flat_map(|section| list(section, "fields")) {
        let Some(value) = field.get("value") else {
            continue;
        };
        if let Some(ssh) = value.get("sshKey") {
            let facts = ssh.get("metadata").unwrap_or(&empty);
            key = Some(Shape::key(
                text(ssh, "privateKey").into(),
                text(facts, "publicKey"),
                text(facts, "fingerprint"),
            ));
            continue;
        }
        let Some((shown, hidden)) = section_value(value) else {
            continue;
        };
        if value.get("totp").is_some() {
            let label = text(field, "title");
            let usual = label.eq_ignore_ascii_case("one-time password");
            entry.add_code(if usual { "" } else { label }, shown);
            continue;
        }
        match (category, text(field, "id")) {
            (_, "username") if entry.username.is_empty() => entry.username = shown,
            (_, "password") | (API_CREDENTIAL, "credential") if entry.password.is_empty() => {
                entry.password = shown.into();
            }
            (_, "url" | "URL") | (API_CREDENTIAL, "hostname") if entry.urls.is_empty() => {
                entry.urls.push(shown);
            }
            (API_CREDENTIAL, "expires") => entry.expires_on = shown,
            (DATABASE, "database_type") if engine_of(&shown).is_some() => {
                database.engine = engine_of(&shown).unwrap_or_default();
            }
            (DATABASE, "hostname") => database.host = shown,
            (DATABASE, "port") => database.port = shown.trim().parse().unwrap_or_default(),
            (DATABASE, "database") => database.database = shown,
            _ => entry.add_field(text(field, "title"), shown, hidden),
        }
    }
    match category {
        "003" => entry.shape = Shape::Note,
        API_CREDENTIAL => entry.shape = Shape::Token,
        SSH_KEY => entry.shape = key.unwrap_or_default(),
        DATABASE if !database.host.is_empty() => {
            if database.port == 0 {
                database.port = database.engine.default_port().unwrap_or_default();
            }
            database.username = std::mem::take(&mut entry.username);
            database.password = std::mem::take(&mut entry.password);
            entry.shape = Shape::Database(database);
        }
        "006" => {
            return Err(LeftOut {
                name: entry.name,
                reason: "It is a document, and Cipi keeps no files.".to_owned(),
            })
        }
        _ => {}
    }
    Ok(entry)
}

/// Reads a 1PUX. Each 1Password vault becomes a folder.
pub(super) fn read_1pux(bytes: &[u8], now: u64) -> Result<Incoming, VaultError> {
    let data = unzip(bytes)?;
    let json: Value = serde_json::from_slice(&data)
        .map_err(|_| unreadable("This 1Password export is damaged. Export it again."))?;
    Ok(read_data(&json, now))
}

/// Reads the `export.data` of a 1PUX.
pub(super) fn read_data(json: &Value, now: u64) -> Incoming {
    let entries = list(json, "accounts")
        .flat_map(|account| list(account, "vaults"))
        .flat_map(|vault| {
            let name = text(vault.get("attrs").unwrap_or(&Value::Null), "name");
            list(vault, "items").map(move |item| read_item(item, name))
        });
    collect(entries, now)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use std::io::Write;

    use super::*;
    use crate::model::ItemData;

    fn export() -> Value {
        serde_json::json!({"accounts": [{"attrs": {}, "vaults": [{
            "attrs": {"name": "Work"},
            "items": [
                {"categoryUuid": "001", "favIndex": 1, "createdAt": 10, "updatedAt": 20, "state": "active",
                 "details": {
                    "loginFields": [
                        {"value": "jo", "designation": "username"},
                        {"value": "pw", "designation": "password"}],
                    "notesPlain": "hi",
                    "sections": [{"fields": [
                        {"title": "one-time password", "id": "TOTP_1", "value": {"totp": "GEZDGNBVGY3TQOJQ"}},
                        {"title": "Root user", "id": "TOTP_2", "value": {"totp": "MZXW6YTBOJQXGZDG"}},
                        {"title": "PIN", "id": "x", "value": {"concealed": "0000"}},
                        {"title": "Since", "id": "y", "value": {"date": 951_868_800}},
                        {"title": "Mail", "id": "z", "value": {"email": {"email_address": "a@example.com", "provider": null}}}]}],
                    "passwordHistory": [{"value": "older", "time": 5}]},
                 "overview": {"title": "Panel", "tags": ["client"], "urls": [{"label": "", "url": "https://panel.example.com"}]}},
                {"categoryUuid": "003", "state": "archived", "details": {"notesPlain": "guest"}, "overview": {"title": "Wi-Fi"}},
                {"categoryUuid": "102", "details": {"sections": [{"fields": [
                    {"title": "type", "id": "database_type", "value": {"menu": "postgresql"}},
                    {"title": "server", "id": "hostname", "value": {"string": "db.example.com"}},
                    {"title": "database", "id": "database", "value": {"string": "shop"}},
                    {"title": "username", "id": "username", "value": {"string": "app"}},
                    {"title": "password", "id": "password", "value": {"concealed": "dbpw"}}]}]},
                 "overview": {"title": "Shop DB"}},
                {"categoryUuid": "112", "details": {"sections": [{"fields": [
                    {"title": "credential", "id": "credential", "value": {"concealed": "tok"}},
                    {"title": "expires", "id": "expires", "value": {"date": 951_868_800}},
                    {"title": "hostname", "id": "hostname", "value": {"string": "api.example.com"}}]}]},
                 "overview": {"title": "API"}},
                {"categoryUuid": "114", "details": {"sections": [{"fields": [
                    {"title": "private key", "id": "private_key", "value": {"sshKey": {"privateKey": "-----BEGIN", "metadata": {
                        "publicKey": "", "fingerprint": "SHA256:x", "keyType": "ed25519"}}}}]}]},
                 "overview": {"title": "Deploy key"}},
                {"categoryUuid": "006", "details": {}, "overview": {"title": "contract.pdf"}}
            ]
        }]}]})
    }

    fn zipped(name: &str, body: &[u8]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        writer
            .start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        writer.write_all(body).unwrap();
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn every_category_comes_in() {
        let bytes = zipped(DATA, export().to_string().as_bytes());
        let incoming = read_1pux(&bytes, 99).unwrap();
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
                ("Shop DB", "database"),
                ("API", "token"),
                ("Deploy key", "ssh_key")
            ]
        );
        assert!(items.iter().all(|i| i.folder == "Work"));
        assert_eq!(items[1].tags, ["Archived"]);
        let ItemData::Login(login) = &items[0].data else {
            unreachable!()
        };
        assert_eq!(
            (login.username.as_str(), login.password.expose()),
            ("jo", "pw")
        );
        let codes: Vec<_> = login
            .codes
            .iter()
            .map(|code| (code.label.as_str(), code.secret.expose()))
            .collect();
        assert_eq!(
            codes,
            [("", "GEZDGNBVGY3TQOJQ"), ("Root user", "MZXW6YTBOJQXGZDG")]
        );
        assert_eq!(login.history[0].replaced_at, 5);
        let fields: Vec<_> = login
            .fields
            .iter()
            .map(|f| (f.label.as_str(), f.value.expose(), f.hidden))
            .collect();
        assert_eq!(
            fields,
            [
                ("PIN", "0000", true),
                ("Since", "2000-03-01", false),
                ("Mail", "a@example.com", false)
            ]
        );
        let ItemData::Database(db) = &items[2].data else {
            unreachable!()
        };
        assert_eq!(
            (db.engine, db.port, db.password.expose()),
            (Engine::Postgres, 5432, "dbpw")
        );
        let ItemData::Token(token) = &items[3].data else {
            unreachable!()
        };
        assert_eq!(
            (token.secret.expose(), token.expires_on.as_str()),
            ("tok", "2000-03-01")
        );
        assert_eq!(token.url, "api.example.com");
        assert_eq!(incoming.left_out[0].name, "contract.pdf");
    }

    #[test]
    fn another_zip_is_refused() {
        assert!(read_1pux(&zipped("a.txt", b"hello"), 1).is_err());
        assert!(read_1pux(&zipped(DATA, b"not json"), 1).is_err());
        assert!(read_1pux(b"PK\x03\x04", 1).is_err());
    }

    #[test]
    fn a_zip_cannot_unpack_without_end() {
        let bomb = zipped(DATA, &vec![b' '; MAX_BYTES + 10]);
        assert!(bomb.len() < MAX_BYTES / 100);
        assert!(read_1pux(&bomb, 1)
            .unwrap_err()
            .to_string()
            .contains("too large"));
    }

    #[test]
    fn days_of_seconds() {
        for (seconds, expected) in [
            (0, "1970-01-01"),
            (951_868_799, "2000-02-29"),
            (-1, "1969-12-31"),
        ] {
            assert_eq!(day(seconds), expected);
        }
    }
}
