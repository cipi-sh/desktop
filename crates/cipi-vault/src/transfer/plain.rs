//! Exports anyone can read. The app warns before it writes one.

use serde_json::json;

use crate::error::VaultError;
use crate::model::{DatabaseConnection, Engine, Item, ItemData, SshAuth, VaultData};
use crate::totp::link_of;

pub(super) const JSON_FORMAT: &str = "cipi-export";

/// How a cell starts that a spreadsheet would take for a formula, and the
/// apostrophe that stops it.
pub(super) const GUARDED: [char; 7] = ['=', '+', '-', '@', '\t', '\r', '\''];

const COLUMNS: [&str; 14] = [
    "project", "folder", "type", "name", "username", "password", "url", "totp", "notes", "tags",
    "favorite", "fields", "created", "updated",
];

/// Everything, as JSON that Cipi reads back whole.
pub fn to_json(data: &VaultData, now: u64) -> Result<Vec<u8>, VaultError> {
    let out = json!({
        "format": JSON_FORMAT,
        "version": 1,
        "exported_at": now,
        "projects": data.projects,
        "items": data.items,
        "queries": data.queries,
        "snippets": data.snippets,
        "known_hosts": data.known_hosts,
    });
    serde_json::to_vec_pretty(&out).map_err(|e| VaultError::Format(e.to_string()))
}

/// Reads what [`to_json`] wrote.
pub(super) fn read_json(json: serde_json::Value) -> Result<VaultData, VaultError> {
    serde_json::from_value(json).map_err(|_| {
        VaultError::Invalid("This Cipi export is damaged and cannot be read.".to_owned())
    })
}

fn bracketed(host: &str) -> String {
    if host.contains(':') {
        format!("[{host}]")
    } else {
        host.to_owned()
    }
}

fn database_url(db: &DatabaseConnection) -> String {
    let scheme = match db.engine {
        Engine::Mysql => "mysql",
        Engine::Mariadb => "mariadb",
        Engine::Postgres => "postgres",
        Engine::Sqlite => return format!("sqlite:///{}", db.path),
        Engine::Redis => "redis",
    };
    format!(
        "{scheme}://{}:{}/{}",
        bracketed(&db.host),
        db.port,
        db.database
    )
}

/// The columns that depend on the kind, and what has no column.
#[derive(Default)]
struct Cells {
    username: String,
    password: String,
    url: String,
    /// The key of its first one-time code, as every program reads it. The
    /// others are fields, as links.
    totp: String,
    fields: Vec<(String, String)>,
}

impl Cells {
    fn of(data: &VaultData, item: &Item) -> Self {
        let name_of = |id: &str| data.item(id).map(|i| i.name.clone()).unwrap_or_default();
        let field = |label: &str, value: String| (label.to_owned(), value);
        match &item.data {
            ItemData::Login(login) => Self {
                username: login.username.clone(),
                password: login.password.expose().to_owned(),
                url: login.urls.join("\n"),
                totp: login
                    .codes
                    .first()
                    .map(|code| code.secret.expose().to_owned())
                    .unwrap_or_default(),
                fields: login
                    .fields
                    .iter()
                    .map(|f| field(&f.label, f.value.expose().to_owned()))
                    .chain(login.codes.iter().skip(1).map(|code| {
                        let label = if code.label.is_empty() {
                            "One-time code"
                        } else {
                            &code.label
                        };
                        field(label, link_of(label, code.secret.expose()))
                    }))
                    .collect(),
            },
            ItemData::Token(token) => Self {
                password: token.secret.expose().to_owned(),
                url: token.url.clone(),
                fields: vec![field("Expires on", token.expires_on.clone())],
                ..Self::default()
            },
            ItemData::Note => Self::default(),
            ItemData::Ssh(ssh) => {
                let mut cells = Self {
                    username: ssh.username.clone(),
                    url: format!("ssh://{}:{}", bracketed(&ssh.host), ssh.port),
                    ..Self::default()
                };
                match &ssh.auth {
                    SshAuth::Agent => {}
                    SshAuth::Password { password } => {
                        password.expose().clone_into(&mut cells.password);
                    }
                    SshAuth::Key { key_id } => {
                        cells.fields.push(field("SSH key", name_of(key_id)));
                    }
                    SshAuth::KeyFile { path, .. } => {
                        cells.fields.push(field("Key file", path.clone()));
                    }
                }
                if let Some(jump) = &ssh.jump_id {
                    cells.fields.push(field("Jump host", name_of(jump)));
                }
                cells
            }
            ItemData::SshKey(key) => Self {
                password: key.private_key.expose().to_owned(),
                fields: vec![field("Passphrase", key.passphrase.expose().to_owned())],
                ..Self::default()
            },
            ItemData::Database(db) => Self {
                username: db.username.clone(),
                password: db.password.expose().to_owned(),
                url: database_url(db),
                fields: db
                    .ssh_id
                    .iter()
                    .map(|ssh| field("SSH tunnel", name_of(ssh)))
                    .collect(),
                ..Self::default()
            },
        }
    }
}

fn row(data: &VaultData, item: &Item) -> [String; 14] {
    let cells = Cells::of(data, item);
    let project = item
        .project_id
        .as_ref()
        .and_then(|id| data.projects.iter().find(|p| p.id == *id))
        .map(|p| p.name.clone())
        .unwrap_or_default();
    let fields: Vec<String> = cells
        .fields
        .into_iter()
        .filter(|(_, value)| !value.is_empty())
        .map(|(label, value)| format!("{label}: {value}"))
        .collect();
    [
        project,
        item.folder.clone(),
        item.data.kind().to_owned(),
        item.name.clone(),
        cells.username,
        cells.password,
        cells.url,
        cells.totp,
        item.notes.expose().to_owned(),
        item.tags.join(";"),
        if item.favorite { "1" } else { "" }.to_owned(),
        fields.join("\n"),
        item.created_at.to_string(),
        item.updated_at.to_string(),
    ]
}

/// The items as CSV. For a `spreadsheet`, cells it would run as a formula
/// start with an apostrophe; for another password manager every value is
/// exact, because an apostrophe more is another password.
pub fn to_csv(data: &VaultData, spreadsheet: bool) -> Result<Vec<u8>, VaultError> {
    let bad = |e: csv::Error| VaultError::Format(e.to_string());
    let mut writer = csv::Writer::from_writer(Vec::new());
    let headers = COLUMNS.map(|name| {
        let mut letters = name.chars();
        match (spreadsheet, letters.next()) {
            (true, Some(first)) => first.to_ascii_uppercase().to_string() + letters.as_str(),
            _ => name.to_owned(),
        }
    });
    writer.write_record(&headers).map_err(bad)?;
    for item in &data.items {
        let cells = row(data, item).map(|cell| {
            if spreadsheet && cell.starts_with(GUARDED) {
                format!("'{cell}")
            } else {
                cell
            }
        });
        writer.write_record(&cells).map_err(bad)?;
    }
    writer
        .into_inner()
        .map_err(|e| VaultError::Format(e.to_string()))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::super::table::Table;
    use super::super::Selection;
    use super::*;
    use crate::model::{
        CodeKey, CustomField, Login, Project, Secret, SshConnection, SshKey, Token,
    };

    fn item(name: &str, data: ItemData) -> Item {
        Item {
            id: name.into(),
            project_id: Some("p".into()),
            folder: "Ops/DNS".into(),
            name: name.into(),
            favorite: name == "login",
            tags: vec!["a".into(), "b".into()],
            notes: "two\nlines".into(),
            created_at: 5,
            updated_at: 6,
            last_used_at: None,
            trashed_at: None,
            data,
        }
    }

    fn sample() -> VaultData {
        let login = Login {
            username: "+39 555".into(),
            password: "=cmd|' /C calc'!A0".into(),
            urls: vec![
                "https://a.example.com/?q=1,2".into(),
                "https://b.example.com".into(),
            ],
            codes: vec![
                CodeKey {
                    label: String::new(),
                    secret: "GEZDGNBVGY3TQOJQ".into(),
                },
                CodeKey {
                    label: "Root user".into(),
                    secret: "otpauth://totp/Root%20user?secret=MZXW6YTBOJQXGZDG".into(),
                },
            ],
            fields: vec![CustomField {
                label: "PIN".into(),
                value: "'=1".into(),
                hidden: true,
            }],
            history: Vec::new(),
        };
        let token = Token {
            secret: "-tok".into(),
            url: "https://api.example.com".into(),
            expires_on: "2027-01-31".into(),
        };
        let ssh = SshConnection {
            host: "::1".into(),
            port: 2222,
            username: "deploy".into(),
            auth: SshAuth::Password {
                password: "@pw".into(),
            },
            ..SshConnection::default()
        };
        let key = SshKey {
            private_key: "'-----BEGIN X-----\nabc\n-----END X-----".into(),
            ..SshKey::default()
        };
        let db = DatabaseConnection {
            engine: Engine::Postgres,
            host: "db.example.com".into(),
            port: 5433,
            username: "app".into(),
            password: "pw".into(),
            database: "shop".into(),
            ..DatabaseConnection::default()
        };
        let file = DatabaseConnection {
            engine: Engine::Sqlite,
            path: "/var/app.sqlite".into(),
            ..DatabaseConnection::default()
        };
        VaultData {
            projects: vec![Project {
                id: "p".into(),
                name: "Acme".into(),
                notes: String::new(),
                created_at: 1,
                updated_at: 1,
            }],
            items: vec![
                item("login", ItemData::Login(login)),
                item("token", ItemData::Token(token)),
                item("note", ItemData::Note),
                item("ssh", ItemData::Ssh(ssh)),
                item("key", ItemData::SshKey(key)),
                item("db", ItemData::Database(db)),
                item("file", ItemData::Database(file)),
            ],
            ..VaultData::default()
        }
    }

    #[test]
    fn a_csv_comes_back_as_it_was_in_both_forms() {
        for spreadsheet in [false, true] {
            let bytes = to_csv(&sample(), spreadsheet).unwrap();
            let table = Table::read(std::str::from_utf8(&bytes).unwrap()).unwrap();
            let back = table.items(9);
            assert_eq!(back.left_out, []);
            assert_eq!(back.data.projects[0].name, "Acme");
            for (mine, theirs) in sample().items.iter().zip(&back.data.items) {
                assert_eq!(mine.data, theirs.data, "{} {spreadsheet}", mine.name);
                assert_eq!(mine.notes, theirs.notes);
                assert_eq!(
                    (&mine.name, &mine.folder, &mine.tags, mine.favorite),
                    (&theirs.name, &theirs.folder, &theirs.tags, theirs.favorite)
                );
                assert_eq!(mine.updated_at, theirs.updated_at);
            }
        }
    }

    #[test]
    fn a_spreadsheet_finds_no_formulas() {
        let bytes = to_csv(&sample(), true).unwrap();
        let mut reader = csv::Reader::from_reader(bytes.as_slice());
        for record in reader.records() {
            for cell in &record.unwrap() {
                assert!(
                    !cell.starts_with(['=', '+', '-', '@', '\t', '\r']),
                    "{cell}"
                );
            }
        }
        let exact = String::from_utf8(to_csv(&sample(), false).unwrap()).unwrap();
        assert!(exact.contains(",=cmd|"));
    }

    #[test]
    fn json_holds_all_but_the_settings() {
        let data = sample().select(&Selection::All);
        let json: serde_json::Value = serde_json::from_slice(&to_json(&data, 9).unwrap()).unwrap();
        assert_eq!(json["format"], JSON_FORMAT);
        assert!(json.get("settings").is_none());
        let back: VaultData = serde_json::from_value(json).unwrap();
        assert_eq!(back, data);
        assert_eq!(back.items[0].notes, Secret::from("two\nlines"));
    }
}
