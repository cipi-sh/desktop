//! What the app may show of the vault without being asked for a secret, and
//! the one way to ask for one: by item and field.

use serde::Serialize;

use crate::error::VaultError;
use crate::model::{
    DatabaseConnection, Engine, Environment, Id, Item, ItemData, Login, Secret, SshAuth,
    SshConnection, VaultData,
};
use crate::strength::{strength, Strength};
use crate::totp::Totp;

/// `user@host:port`, leaving out what is empty or the default.
#[must_use]
pub fn address(username: &str, host: &str, port: u16, default_port: Option<u16>) -> String {
    let user = if username.is_empty() {
        String::new()
    } else {
        format!("{username}@")
    };
    if port == 0 || Some(port) == default_port {
        format!("{user}{host}")
    } else {
        format!("{user}{host}:{port}")
    }
}

/// The host of a web address, without `www.`; `None` for an app's.
#[must_use]
pub fn host_of(url: &str) -> Option<&str> {
    let rest = match url.split_once("://") {
        Some((scheme, rest)) if scheme.eq_ignore_ascii_case("http") => rest,
        Some((scheme, rest)) if scheme.eq_ignore_ascii_case("https") => rest,
        Some(_) => return None,
        None => url,
    };
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority.rsplit('@').next()?;
    let host = host.split(':').next()?.trim();
    let host = host.strip_prefix("www.").unwrap_or(host);
    (!host.is_empty()).then_some(host)
}

/// An item as lists show it: nothing in it is secret.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Summary {
    /// The id.
    pub id: Id,
    /// The kind's wire name.
    pub kind: &'static str,
    /// The name.
    pub name: String,
    /// The second line: a username, a host, a database.
    pub detail: String,
    /// Its project.
    pub project_id: Option<Id>,
    /// Its folder.
    pub folder: String,
    /// Whether it is pinned.
    pub favorite: bool,
    /// Its labels.
    pub tags: Vec<String>,
    /// Which copy of a system it is.
    pub environment: Environment,
    /// When it was created.
    pub created_at: u64,
    /// When it last changed.
    pub updated_at: u64,
    /// When it was last used.
    pub last_used_at: Option<u64>,
    /// When it was moved to the trash.
    pub trashed_at: Option<u64>,
    /// The first address of a login, for "open".
    pub url: Option<String>,
    /// The one-time codes it makes, by label; a label can be empty.
    pub codes: Vec<String>,
    /// The engine of a database.
    pub engine: Option<Engine>,
    /// When a token expires, as `YYYY-MM-DD`.
    pub expires_on: Option<String>,
    /// The SSH item a connection goes through.
    pub via: Option<Id>,
}

fn connection_detail(db: &DatabaseConnection) -> String {
    if db.engine == Engine::Sqlite {
        db.path.clone()
    } else {
        address(&db.username, &db.host, db.port, db.engine.default_port())
    }
}

impl ItemData {
    /// The second line of a list: what tells two items of a kind apart.
    #[must_use]
    pub fn detail(&self) -> String {
        match self {
            Self::Login(login) => login.username.clone(),
            Self::Token(token) => token.url.clone(),
            Self::Note => String::new(),
            Self::Ssh(ssh) => address(&ssh.username, &ssh.host, ssh.port, Some(22)),
            Self::SshKey(key) => key.fingerprint.clone(),
            Self::Database(db) => connection_detail(db),
        }
    }
}

fn some(text: &str) -> Option<String> {
    (!text.is_empty()).then(|| text.to_owned())
}

impl From<&Item> for Summary {
    fn from(item: &Item) -> Self {
        let mut summary = Self {
            id: item.id.clone(),
            kind: item.data.kind(),
            name: item.name.clone(),
            detail: item.data.detail(),
            project_id: item.project_id.clone(),
            folder: item.folder.clone(),
            favorite: item.favorite,
            tags: item.tags.clone(),
            environment: Environment::None,
            created_at: item.created_at,
            updated_at: item.updated_at,
            last_used_at: item.last_used_at,
            trashed_at: item.trashed_at,
            url: None,
            codes: Vec::new(),
            engine: None,
            expires_on: None,
            via: None,
        };
        match &item.data {
            ItemData::Login(login) => {
                summary.url = login.urls.first().cloned();
                summary.codes = login.codes.iter().map(|code| code.label.clone()).collect();
            }
            ItemData::Token(token) => summary.expires_on = some(&token.expires_on),
            ItemData::Ssh(ssh) => {
                summary.environment = ssh.environment;
                summary.via.clone_from(&ssh.jump_id);
            }
            ItemData::Database(db) => {
                summary.environment = db.environment;
                summary.engine = Some(db.engine);
                summary.via.clone_from(&db.ssh_id);
            }
            ItemData::Note | ItemData::SshKey(_) => {}
        }
        summary
    }
}

/// One line of an open item.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Field {
    /// Names the field to [`Item::field`]: `username`, `url:0`, `custom:2`.
    pub key: String,
    /// The user's own label, for a custom field.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// The value; `None` when it is secret and has to be asked for.
    pub value: Option<String>,
}

/// Another item, by name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Reference {
    /// Its id.
    pub id: Id,
    /// Its name.
    pub name: String,
    /// Its kind.
    pub kind: &'static str,
}

impl From<&Item> for Reference {
    fn from(item: &Item) -> Self {
        Self {
            id: item.id.clone(),
            name: item.name.clone(),
            kind: item.data.kind(),
        }
    }
}

/// An open item, its secrets left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ItemView {
    /// What lists show.
    #[serde(flatten)]
    pub summary: Summary,
    /// Its lines, empty ones left out.
    pub fields: Vec<Field>,
    /// Its notes. Opening an item is asking for them.
    pub notes: String,
    /// How strong its password is.
    pub strength: Option<Strength>,
    /// When each earlier password was replaced, newest first.
    pub history: Vec<u64>,
    /// Other logins with the same password.
    pub same_password: Vec<Reference>,
    /// What it needs: a jump host, a key.
    pub uses: Vec<Reference>,
    /// What needs it.
    pub used_by: Vec<Reference>,
}

/// The text of a field.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FieldValue {
    /// The text.
    pub text: Secret,
    /// Whether it is hidden until asked for, and taken off the clipboard.
    pub secret: bool,
}

fn open(text: &str) -> Option<FieldValue> {
    (!text.is_empty()).then(|| FieldValue {
        text: text.into(),
        secret: false,
    })
}

fn hidden(text: &Secret) -> Option<FieldValue> {
    (!text.is_empty()).then(|| FieldValue {
        text: text.clone(),
        secret: true,
    })
}

/// The command that opens a connection in any terminal.
fn ssh_command(ssh: &SshConnection) -> String {
    let port = match ssh.port {
        0 | 22 => String::new(),
        port => format!("-p {port} "),
    };
    format!("ssh {port}{}", address(&ssh.username, &ssh.host, 0, None))
}

impl Login {
    fn field(&self, name: &str, at: Option<usize>) -> Option<FieldValue> {
        match (name, at) {
            ("username", None) => open(&self.username),
            ("password", None) => hidden(&self.password),
            ("url", Some(at)) => open(self.urls.get(at)?),
            ("custom", Some(at)) => {
                let field = self.fields.get(at)?;
                if field.hidden {
                    hidden(&field.value)
                } else {
                    open(field.value.expose())
                }
            }
            ("history", Some(at)) => hidden(&self.history.get(at)?.password),
            _ => None,
        }
    }
}

impl SshConnection {
    fn field(&self, name: &str) -> Option<FieldValue> {
        match (name, &self.auth) {
            ("host", _) => open(&self.host),
            ("port", _) => open(&self.port.to_string()),
            ("username", _) => open(&self.username),
            ("command", _) => open(&ssh_command(self)),
            ("directory", _) => open(&self.directory),
            ("startup_command", _) => open(&self.startup_command),
            ("password", SshAuth::Password { password }) => hidden(password),
            ("key_path", SshAuth::KeyFile { path, .. }) => open(path),
            ("passphrase", SshAuth::KeyFile { passphrase, .. }) => hidden(passphrase),
            _ => None,
        }
    }
}

impl DatabaseConnection {
    fn field(&self, name: &str) -> Option<FieldValue> {
        let file = self.engine == Engine::Sqlite;
        match name {
            "path" if file => open(&self.path),
            "host" if !file => open(&self.host),
            "port" if !file => open(&self.port.to_string()),
            "username" if !file => open(&self.username),
            "password" if !file => hidden(&self.password),
            "database" if !file => open(&self.database),
            _ => None,
        }
    }
}

impl Item {
    /// What makes its one-time code number `at`, the first being 0.
    pub fn code(&self, at: usize) -> Result<Totp, VaultError> {
        let ItemData::Login(login) = &self.data else {
            return Err(VaultError::NotFound("one-time code".to_owned()));
        };
        let key = login
            .codes
            .get(at)
            .ok_or_else(|| VaultError::NotFound("one-time code".to_owned()))?;
        Totp::parse(key.secret.expose())
    }

    /// The text of one field, by the key a [`Field`] carries.
    #[must_use]
    pub fn field(&self, key: &str) -> Option<FieldValue> {
        let (name, at) = match key.split_once(':') {
            Some((name, at)) => (name, Some(at.parse().ok()?)),
            None => (key, None),
        };
        if key == "notes" {
            return open(self.notes.expose());
        }
        match &self.data {
            ItemData::Login(login) => login.field(name, at),
            ItemData::Token(token) => match key {
                "secret" => hidden(&token.secret),
                "url" => open(&token.url),
                "expires_on" => open(&token.expires_on),
                _ => None,
            },
            ItemData::Note => None,
            ItemData::Ssh(ssh) => ssh.field(key),
            ItemData::SshKey(ssh_key) => match key {
                "private_key" => hidden(&ssh_key.private_key),
                "passphrase" => hidden(&ssh_key.passphrase),
                "public_key" => open(&ssh_key.public_key),
                "fingerprint" => open(&ssh_key.fingerprint),
                "algorithm" => open(&ssh_key.algorithm),
                _ => None,
            },
            ItemData::Database(db) => db.field(key),
        }
    }

    /// The keys of the fields an open item shows, in order.
    fn keys(&self) -> Vec<String> {
        let fixed: &[&str] = match &self.data {
            ItemData::Login(login) => {
                let numbered = |name: &str, count: usize| {
                    (0..count)
                        .map(|at| format!("{name}:{at}"))
                        .collect::<Vec<_>>()
                };
                return [
                    vec!["username".to_owned(), "password".to_owned()],
                    numbered("url", login.urls.len()),
                    numbered("custom", login.fields.len()),
                ]
                .concat();
            }
            ItemData::Token(_) => &["secret", "url", "expires_on"],
            ItemData::Note => &[],
            ItemData::Ssh(_) => &[
                "host",
                "port",
                "username",
                "password",
                "key_path",
                "passphrase",
                "directory",
                "startup_command",
                "command",
            ],
            ItemData::SshKey(_) => &[
                "fingerprint",
                "algorithm",
                "public_key",
                "private_key",
                "passphrase",
            ],
            ItemData::Database(_) => &["host", "port", "username", "password", "database", "path"],
        };
        fixed.iter().map(|key| (*key).to_owned()).collect()
    }

    fn fields(&self) -> Vec<Field> {
        self.keys()
            .into_iter()
            .filter_map(|key| {
                let value = self.field(&key)?;
                let label = match (&self.data, key.strip_prefix("custom:")) {
                    (ItemData::Login(login), Some(at)) => {
                        Some(login.fields.get(at.parse::<usize>().ok()?)?.label.clone())
                    }
                    _ => None,
                };
                Some(Field {
                    label,
                    value: (!value.secret).then(|| value.text.expose().to_owned()),
                    key,
                })
            })
            .collect()
    }

    /// What it goes through and signs in with.
    pub(crate) fn needs(&self) -> Vec<&Id> {
        match &self.data {
            ItemData::Ssh(ssh) => {
                let key = match &ssh.auth {
                    SshAuth::Key { key_id } => Some(key_id),
                    _ => None,
                };
                ssh.jump_id.iter().chain(key).collect()
            }
            ItemData::Database(db) => db.ssh_id.iter().collect(),
            _ => Vec::new(),
        }
    }
}

impl VaultData {
    /// An item with everything around it, its secrets left out.
    #[must_use]
    pub fn view(&self, item: &Item) -> ItemView {
        let login = match &item.data {
            ItemData::Login(login) => Some(login),
            _ => None,
        };
        let with_password = login.filter(|l| !l.password.is_empty());
        let same = |other: &&Item| {
            other.id != item.id
                && other.trashed_at.is_none()
                && matches!((&other.data, with_password),
                    (ItemData::Login(other), Some(login)) if other.password == login.password)
        };
        ItemView {
            summary: item.into(),
            fields: item.fields(),
            notes: item.notes.expose().to_owned(),
            strength: with_password.map(|login| {
                let mut about = vec![item.name.as_str(), login.username.as_str()];
                about.extend(login.urls.iter().filter_map(|url| host_of(url)));
                strength(login.password.expose(), &about)
            }),
            history: login.map_or_else(Vec::new, |l| {
                l.history.iter().map(|old| old.replaced_at).collect()
            }),
            same_password: self
                .items
                .iter()
                .filter(same)
                .map(Reference::from)
                .collect(),
            uses: item
                .needs()
                .into_iter()
                .filter_map(|id| self.item(id).ok())
                .map(Reference::from)
                .collect(),
            used_by: self
                .used_by(&item.id)
                .into_iter()
                .filter(|other| other.trashed_at.is_none())
                .map(Reference::from)
                .collect(),
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::model::{CodeKey, CustomField, OldPassword, SshKey, Token};

    fn item(id: &str, data: ItemData) -> Item {
        Item {
            id: id.into(),
            project_id: None,
            folder: String::new(),
            name: format!("Item {id}"),
            favorite: false,
            tags: Vec::new(),
            notes: "call before noon".into(),
            created_at: 1,
            updated_at: 1,
            last_used_at: None,
            trashed_at: None,
            data,
        }
    }

    fn login() -> Login {
        Login {
            username: "jo".into(),
            password: "hunter2-hunter2".into(),
            urls: vec!["https://www.example.com:8443/login?a=b".into()],
            codes: vec![
                CodeKey {
                    label: String::new(),
                    secret: "GEZDGNBVGY3TQOJQ".into(),
                },
                CodeKey {
                    label: "Backup".into(),
                    secret: "GEZDGNBVGY3TQOJQ".into(),
                },
            ],
            fields: vec![
                CustomField {
                    label: "PIN".into(),
                    value: "0000-secret".into(),
                    hidden: true,
                },
                CustomField {
                    label: "Account".into(),
                    value: "42".into(),
                    hidden: false,
                },
            ],
            history: vec![OldPassword {
                password: "old-secret".into(),
                replaced_at: 9,
            }],
        }
    }

    #[test]
    fn addresses_leave_out_what_goes_without_saying() {
        for (user, host, port, default, expected) in [
            (
                "deploy",
                "web.example.com",
                22,
                Some(22),
                "deploy@web.example.com",
            ),
            ("", "web", 2222, Some(22), "web:2222"),
            ("root", "db", 0, Some(3306), "root@db"),
            ("root", "db", 3307, Some(3306), "root@db:3307"),
        ] {
            assert_eq!(address(user, host, port, default), expected);
        }
    }

    #[test]
    fn hosts_of_addresses() {
        for (url, expected) in [
            ("https://www.example.com:8443/a?b#c", Some("example.com")),
            ("example.com/login", Some("example.com")),
            ("HTTP://jo:pw@app.example.com", Some("app.example.com")),
            ("android://hash@com.example.app/", None),
            ("", None),
        ] {
            assert_eq!(host_of(url), expected, "{url}");
        }
    }

    #[test]
    fn a_view_names_secrets_and_never_holds_them() {
        let mut data = VaultData::default();
        data.items.push(item("a", ItemData::Login(login())));
        data.items.push(item(
            "b",
            ItemData::Login(Login {
                history: Vec::new(),
                ..login()
            }),
        ));
        let view = data.view(&data.items[0]);
        let json = serde_json::to_string(&view).unwrap();
        for secret in ["hunter2", "0000-secret", "old-secret", "GEZDGNBV"] {
            assert!(!json.contains(secret), "{json}");
        }
        let keys: Vec<_> = view.fields.iter().map(|f| f.key.as_str()).collect();
        assert_eq!(
            keys,
            ["username", "password", "url:0", "custom:0", "custom:1"]
        );
        assert_eq!(view.fields[3].label.as_deref(), Some("PIN"));
        assert_eq!(view.fields[3].value, None);
        assert_eq!(view.fields[4].value.as_deref(), Some("42"));
        assert_eq!(view.history, [9]);
        assert_eq!(view.same_password[0].id, "b");
        assert!(view.strength.is_some());
        assert_eq!(view.summary.codes, ["", "Backup"]);
    }

    #[test]
    fn fields_are_reached_by_their_key() {
        let a = item("a", ItemData::Login(login()));
        for (key, expected) in [
            ("username", Some(("jo", false))),
            ("password", Some(("hunter2-hunter2", true))),
            (
                "url:0",
                Some(("https://www.example.com:8443/login?a=b", false)),
            ),
            ("custom:0", Some(("0000-secret", true))),
            ("custom:1", Some(("42", false))),
            ("history:0", Some(("old-secret", true))),
            ("notes", Some(("call before noon", false))),
            ("url:1", None),
            ("url", None),
            ("custom:x", None),
            ("private_key", None),
        ] {
            let value = a.field(key);
            assert_eq!(
                value.as_ref().map(|v| (v.text.expose(), v.secret)),
                expected,
                "{key}"
            );
        }
    }

    #[test]
    fn connections_show_how_they_get_there() {
        let mut data = VaultData::default();
        data.items.push(item(
            "key",
            ItemData::SshKey(SshKey {
                private_key: "-----BEGIN".into(),
                fingerprint: "SHA256:x".into(),
                ..SshKey::default()
            }),
        ));
        data.items.push(item(
            "bastion",
            ItemData::Ssh(SshConnection {
                host: "bastion.example.com".into(),
                port: 2222,
                username: "jo".into(),
                auth: SshAuth::Key {
                    key_id: "key".into(),
                },
                ..SshConnection::default()
            }),
        ));
        data.items.push(item(
            "db",
            ItemData::Database(DatabaseConnection {
                engine: Engine::Postgres,
                host: "127.0.0.1".into(),
                port: 5432,
                username: "app".into(),
                password: "db-secret".into(),
                ssh_id: Some("bastion".into()),
                ..DatabaseConnection::default()
            }),
        ));
        let bastion = data.view(&data.items[1]);
        assert_eq!(bastion.uses[0].id, "key");
        assert_eq!(bastion.used_by[0].id, "db");
        assert_eq!(bastion.summary.detail, "jo@bastion.example.com:2222");
        let command = bastion.fields.iter().find(|f| f.key == "command").unwrap();
        assert_eq!(
            command.value.as_deref(),
            Some("ssh -p 2222 jo@bastion.example.com")
        );
        let db = data.view(&data.items[2]);
        assert_eq!(db.uses[0].name, "Item bastion");
        assert_eq!(db.summary.via.as_deref(), Some("bastion"));
        assert_eq!(db.summary.detail, "app@127.0.0.1");
        assert!(!serde_json::to_string(&db).unwrap().contains("db-secret"));
        assert_eq!(data.view(&data.items[0]).used_by[0].id, "bastion");
    }

    #[test]
    fn a_token_says_when_it_expires() {
        let token = item(
            "t",
            ItemData::Token(Token {
                secret: "tok".into(),
                url: String::new(),
                expires_on: "2027-01-31".into(),
            }),
        );
        let view = VaultData::default().view(&token);
        assert_eq!(view.summary.expires_on.as_deref(), Some("2027-01-31"));
        let keys: Vec<_> = view.fields.iter().map(|f| f.key.as_str()).collect();
        assert_eq!(keys, ["secret", "expires_on"]);
    }
}
