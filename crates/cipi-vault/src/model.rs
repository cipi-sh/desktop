use std::fmt;

use rand::RngCore;
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

/// The id of anything in the vault: 32 hexadecimal digits.
pub type Id = String;

/// A new random id.
#[must_use]
pub fn new_id() -> Id {
    let mut bytes = [0_u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

/// Text that must not end up in a log: `Debug` hides it and dropping it wipes
/// the memory.
#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Secret(String);

impl Secret {
    /// The text itself.
    #[must_use]
    pub fn expose(&self) -> &str {
        &self.0
    }

    /// Whether there is no text.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl From<String> for Secret {
    fn from(text: String) -> Self {
        Self(text)
    }
}

impl From<&str> for Secret {
    fn from(text: &str) -> Self {
        Self(text.to_owned())
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(if self.0.is_empty() {
            "Secret(empty)"
        } else {
            "Secret(…)"
        })
    }
}

impl Drop for Secret {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

/// Everything in the vault, as sealed on disk. Unknown fields are dropped and
/// missing ones default, so older and newer files read alike.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct VaultData {
    /// The projects, in the user's order.
    pub projects: Vec<Project>,
    /// Passwords, keys and connections, trashed ones included.
    pub items: Vec<Item>,
    /// Saved SQL queries and Redis commands.
    pub queries: Vec<SavedQuery>,
    /// Saved shell commands.
    pub snippets: Vec<Snippet>,
    /// Host keys the user has accepted.
    pub known_hosts: Vec<KnownHost>,
    /// How the vault guards itself. In here, and not in a file beside it, so
    /// that nobody without the key can turn the lock off.
    pub settings: Settings,
}

/// How the vault guards itself while the app is open.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Lock after this many minutes without using Cipi; 0 for never. Only a
    /// vault with a master password can lock.
    pub lock_after_minutes: u32,
    /// Lock when the computer sleeps or its screen locks.
    pub lock_on_sleep: bool,
    /// Take a copied secret off the clipboard after this many seconds; 0 for
    /// never.
    pub clear_clipboard_seconds: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            lock_after_minutes: 15,
            lock_on_sleep: true,
            clear_clipboard_seconds: 30,
        }
    }
}

impl Settings {
    /// The settings within what the app can honour.
    #[must_use]
    pub fn within_reason(self) -> Self {
        Self {
            lock_after_minutes: self.lock_after_minutes.min(24 * 60),
            clear_clipboard_seconds: self.clear_clipboard_seconds.min(10 * 60),
            ..self
        }
    }
}

/// What groups items: a client, a product, a team.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Project {
    /// The id.
    pub id: Id,
    /// The name shown.
    pub name: String,
    /// Free text, e.g. who to call.
    #[serde(default)]
    pub notes: String,
    /// When it was created, Unix seconds.
    pub created_at: u64,
    /// When it last changed, Unix seconds.
    pub updated_at: u64,
}

/// One entry of the vault.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Item {
    /// The id.
    pub id: Id,
    /// Its project, if any.
    #[serde(default)]
    pub project_id: Option<Id>,
    /// Its folder in the project, `/`-separated; empty for none.
    #[serde(default)]
    pub folder: String,
    /// The name shown.
    pub name: String,
    /// Pinned to the top.
    #[serde(default)]
    pub favorite: bool,
    /// Free labels.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Free text. It is encrypted like the rest, and may hold secrets.
    #[serde(default)]
    pub notes: Secret,
    /// When it was created, Unix seconds.
    pub created_at: u64,
    /// When it last changed, Unix seconds.
    pub updated_at: u64,
    /// When it was last opened, copied or connected to, Unix seconds.
    #[serde(default)]
    pub last_used_at: Option<u64>,
    /// When it was moved to the trash, Unix seconds.
    #[serde(default)]
    pub trashed_at: Option<u64>,
    /// What it is.
    pub data: ItemData,
}

/// The kinds of item.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ItemData {
    /// A username and password for a site or an app.
    Login(Login),
    /// An API key, a licence, any single secret.
    Token(Token),
    /// Text only: the item's `notes`.
    Note,
    /// A server reached over SSH.
    Ssh(SshConnection),
    /// A private key SSH connections can use.
    SshKey(SshKey),
    /// A database, remote or not.
    Database(DatabaseConnection),
}

impl ItemData {
    /// The wire name of the kind.
    #[must_use]
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Login(_) => "login",
            Self::Token(_) => "token",
            Self::Note => "note",
            Self::Ssh(_) => "ssh",
            Self::SshKey(_) => "ssh_key",
            Self::Database(_) => "database",
        }
    }
}

/// A username and password.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Login {
    /// The username or email.
    pub username: String,
    /// The password.
    pub password: Secret,
    /// Where it is used; the first is the one opened.
    pub urls: Vec<String>,
    /// What makes its one-time codes: one for each second factor.
    pub codes: Vec<CodeKey>,
    /// Extra fields, e.g. a recovery code.
    pub fields: Vec<CustomField>,
    /// Earlier passwords, newest first.
    pub history: Vec<OldPassword>,
}

/// The key of one second factor: what a site shows, once, as a QR code.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct CodeKey {
    /// What it is for, to tell it from the others; empty when it is alone.
    pub label: String,
    /// The `otpauth://` link, or the Base32 key under the QR code.
    pub secret: Secret,
}

/// An extra field of a login.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CustomField {
    /// Its label.
    pub label: String,
    /// Its value.
    pub value: Secret,
    /// Whether the value is hidden until asked for.
    #[serde(default)]
    pub hidden: bool,
}

/// A password a login used to have.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OldPassword {
    /// The password.
    pub password: Secret,
    /// When it was replaced, Unix seconds.
    pub replaced_at: u64,
}

/// A single secret.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Token {
    /// The secret.
    pub secret: Secret,
    /// Where it is managed.
    pub url: String,
    /// When it expires, as `YYYY-MM-DD`; empty for never.
    pub expires_on: String,
}

/// Which copy of a system this is. Production asks before it changes anything.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Environment {
    /// Not said.
    #[default]
    None,
    /// The real one.
    Production,
    /// The rehearsal.
    Staging,
    /// The one to break.
    Development,
}

/// A server reached over SSH.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SshConnection {
    /// The host name or address.
    pub host: String,
    /// The port, 22 by default.
    pub port: u16,
    /// The user.
    pub username: String,
    /// How to sign in.
    pub auth: SshAuth,
    /// Another SSH item to go through.
    pub jump_id: Option<Id>,
    /// The folder a terminal and the files start in; empty for the home.
    pub directory: String,
    /// A command typed for the user when a terminal opens.
    pub startup_command: String,
    /// Which copy this is.
    pub environment: Environment,
}

/// How an SSH connection signs in.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "method", rename_all = "snake_case")]
pub enum SshAuth {
    /// The keys of the running SSH agent.
    #[default]
    Agent,
    /// A password.
    Password {
        /// The password.
        password: Secret,
    },
    /// A key of the vault.
    Key {
        /// The SSH key item.
        key_id: Id,
    },
    /// A key file on this computer, read when connecting.
    KeyFile {
        /// Its path; `~` is the home.
        path: String,
        /// Its passphrase, if it has one.
        #[serde(default)]
        passphrase: Secret,
    },
}

/// A private key.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SshKey {
    /// The private key, in OpenSSH or PEM form.
    pub private_key: Secret,
    /// Its passphrase, if it has one.
    pub passphrase: Secret,
    /// The public key, one `authorized_keys` line.
    pub public_key: String,
    /// The public key's SHA-256 fingerprint.
    pub fingerprint: String,
    /// The algorithm, e.g. `ssh-ed25519`.
    pub algorithm: String,
}

/// The databases Cipi can talk to.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Engine {
    /// `MySQL`.
    #[default]
    Mysql,
    /// `MariaDB`.
    Mariadb,
    /// `PostgreSQL`.
    Postgres,
    /// `SQLite`, a file on this computer.
    Sqlite,
    /// Redis or Valkey.
    Redis,
}

impl Engine {
    /// The port it listens on unless told otherwise; none for a file.
    #[must_use]
    pub fn default_port(self) -> Option<u16> {
        match self {
            Self::Mysql | Self::Mariadb => Some(3306),
            Self::Postgres => Some(5432),
            Self::Redis => Some(6379),
            Self::Sqlite => None,
        }
    }
}

/// How a database connection is encrypted.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TlsMode {
    /// TLS when the server offers it, without checking who answers.
    #[default]
    Prefer,
    /// Never. Fine through an SSH tunnel.
    Off,
    /// Always, checking the certificate and the host name.
    Verify,
}

/// A database.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct DatabaseConnection {
    /// The engine.
    pub engine: Engine,
    /// The host, as the SSH server sees it when there is a tunnel.
    pub host: String,
    /// The port.
    pub port: u16,
    /// The user.
    pub username: String,
    /// The password.
    pub password: Secret,
    /// The database opened first, or the Redis database number.
    pub database: String,
    /// The file, for `SQLite`.
    pub path: String,
    /// How the connection is encrypted.
    pub tls: TlsMode,
    /// The SSH item to tunnel through.
    pub ssh_id: Option<Id>,
    /// Refuse anything that writes.
    pub read_only: bool,
    /// Which copy this is.
    pub environment: Environment,
}

/// A saved query or Redis command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedQuery {
    /// The id.
    pub id: Id,
    /// The database item it belongs to; `None` for all.
    #[serde(default)]
    pub connection_id: Option<Id>,
    /// The name shown.
    pub name: String,
    /// The text.
    pub text: String,
    /// When it last changed, Unix seconds.
    pub updated_at: u64,
}

/// A saved shell command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Snippet {
    /// The id.
    pub id: Id,
    /// The SSH item it belongs to; `None` for all.
    #[serde(default)]
    pub connection_id: Option<Id>,
    /// The name shown.
    pub name: String,
    /// The command.
    pub command: String,
    /// When it last changed, Unix seconds.
    pub updated_at: u64,
}

/// A host key the user accepted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KnownHost {
    /// The host.
    pub host: String,
    /// The port.
    pub port: u16,
    /// The key's algorithm.
    pub algorithm: String,
    /// The key's SHA-256 fingerprint, as `SHA256:…`.
    pub fingerprint: String,
    /// When it was accepted, Unix seconds.
    pub added_at: u64,
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn debug_never_shows_a_secret() {
        let login = Login {
            password: "hunter2".into(),
            ..Login::default()
        };
        let shown = format!("{login:?}");
        assert!(!shown.contains("hunter2"), "{shown}");
    }

    #[test]
    fn ids_are_unique_and_hex() {
        let (a, b) = (new_id(), new_id());
        assert_ne!(a, b);
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn items_read_with_only_what_every_version_writes() {
        let item: Item = serde_json::from_str(
            r#"{"id":"1","name":"web","created_at":1,"updated_at":1,
                "data":{"kind":"ssh","host":"example.com","port":22,"username":"deploy",
                        "auth":{"method":"key","key_id":"k"},"from_the_future":true}}"#,
        )
        .unwrap();
        assert_eq!(item.data.kind(), "ssh");
        assert!(matches!(
            item.data,
            ItemData::Ssh(SshConnection { auth: SshAuth::Key { ref key_id }, .. }) if key_id == "k"
        ));
    }

    #[test]
    fn a_kind_round_trips_under_its_wire_name() {
        for data in [
            ItemData::Login(Login::default()),
            ItemData::Token(Token::default()),
            ItemData::Note,
            ItemData::Ssh(SshConnection::default()),
            ItemData::SshKey(SshKey::default()),
            ItemData::Database(DatabaseConnection::default()),
        ] {
            let json = serde_json::to_value(&data).unwrap();
            assert_eq!(json.get("kind").and_then(|k| k.as_str()), Some(data.kind()));
            assert_eq!(serde_json::from_value::<ItemData>(json).unwrap(), data);
        }
    }
}
