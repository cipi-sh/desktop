use super::LeftOut;
use crate::key_text::public_key_facts;
use crate::model::{
    new_id, CodeKey, CustomField, DatabaseConnection, Id, Item, ItemData, Login, OldPassword,
    Project, Secret, SshConnection, SshKey, Token, VaultData,
};
use crate::ops::{folder_of, tags_of};
use crate::totp::{is_link, Totp};
use crate::view::host_of;

/// One entry of another password manager, before it is known what it becomes.
#[derive(Debug, Default)]
pub(super) struct Entry {
    pub(super) name: String,
    /// The project it goes in, by name.
    pub(super) project: String,
    pub(super) urls: Vec<String>,
    pub(super) username: String,
    pub(super) password: Secret,
    pub(super) codes: Vec<CodeKey>,
    pub(super) notes: Secret,
    pub(super) folder: String,
    pub(super) tags: Vec<String>,
    pub(super) favorite: bool,
    pub(super) fields: Vec<CustomField>,
    pub(super) history: Vec<OldPassword>,
    pub(super) created_at: Option<u64>,
    pub(super) updated_at: Option<u64>,
    /// The day a token expires.
    pub(super) expires_on: String,
    pub(super) shape: Shape,
}

/// What the file says an entry is.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) enum Shape {
    /// A login, or a note when all it has is notes.
    #[default]
    Login,
    Token,
    Note,
    Key(SshKey),
    Ssh(SshConnection),
    Database(DatabaseConnection),
}

impl Shape {
    /// An SSH key, with its fingerprint worked out when its public half is
    /// there and otherwise as the file says.
    pub(super) fn key(private_key: Secret, public_key: &str, fingerprint: &str) -> Self {
        let facts = public_key_facts(public_key);
        Self::Key(SshKey {
            private_key,
            passphrase: Secret::default(),
            public_key: public_key.trim().to_owned(),
            fingerprint: facts
                .as_ref()
                .map_or_else(|| fingerprint.to_owned(), |(_, print)| print.clone()),
            algorithm: facts.map(|(algorithm, _)| algorithm).unwrap_or_default(),
        })
    }
}

impl Entry {
    /// A field named by the user, or one Cipi has no place for.
    pub(super) fn add_field(&mut self, label: &str, value: impl Into<Secret>, hidden: bool) {
        let value = value.into();
        if !value.expose().trim().is_empty() {
            self.fields.push(CustomField {
                label: if label.trim().is_empty() {
                    "Field".to_owned()
                } else {
                    label.trim().to_owned()
                },
                value,
                hidden,
            });
        }
    }

    /// The key of a second factor. It is checked when the entry becomes an item.
    pub(super) fn add_code(&mut self, label: &str, secret: impl Into<Secret>) {
        let secret = secret.into();
        if !secret.expose().trim().is_empty() {
            self.codes.push(CodeKey {
                label: label.trim().to_owned(),
                secret,
            });
        }
    }

    /// Settles what is a one-time code. Fields that hold the link of a QR code
    /// are codes: programs with room for one keep the others there. A key that
    /// makes no codes, or that the kind has no place for, becomes a field.
    fn settle_codes(&mut self) {
        let works = |secret: &Secret| Totp::parse(secret.expose()).is_ok();
        let login = self.shape == Shape::Login;
        if login {
            let (links, fields) = std::mem::take(&mut self.fields)
                .into_iter()
                .partition(|field| is_link(field.value.expose()) && works(&field.value));
            self.fields = fields;
            for CustomField { label, value, .. } in links {
                self.add_code(&label, value);
            }
        }
        for CodeKey { label, secret } in std::mem::take(&mut self.codes) {
            if login && works(&secret) {
                self.codes.push(CodeKey { label, secret });
            } else if label.is_empty() {
                self.add_field("Two-factor key", secret, true);
            } else {
                self.add_field(&label, secret, true);
            }
        }
    }

    fn title(&self) -> String {
        let name = self.name.trim();
        if !name.is_empty() {
            return name.to_owned();
        }
        let from_url = self.urls.iter().find_map(|url| host_of(url));
        match (from_url, self.username.trim()) {
            (Some(host), _) => host.to_owned(),
            (None, "") => "Untitled".to_owned(),
            (None, username) => username.to_owned(),
        }
    }

    fn is_blank(&self) -> bool {
        let empty_shape = match &self.shape {
            Shape::Key(key) => key.private_key.is_empty(),
            Shape::Ssh(ssh) => ssh.host.is_empty(),
            Shape::Database(db) => db.host.is_empty() && db.path.is_empty(),
            Shape::Login | Shape::Token | Shape::Note => true,
        };
        empty_shape
            && self.username.trim().is_empty()
            && self.password.is_empty()
            && self.urls.is_empty()
            && self.codes.is_empty()
            && self.fields.is_empty()
            && self.notes.expose().trim().is_empty()
    }

    /// The notes with the fields written under them, for a kind without fields.
    fn notes_with_fields(&self) -> Secret {
        let mut text = self.notes.expose().trim_end().to_owned();
        for field in &self.fields {
            if !text.is_empty() {
                text.push('\n');
            }
            text.push_str(&field.label);
            text.push_str(": ");
            text.push_str(field.value.expose());
        }
        text.into()
    }

    /// The item it becomes. Nothing in the file is lost without a word.
    pub(super) fn into_item(mut self, now: u64) -> Result<Item, LeftOut> {
        let name = self.title();
        self.urls.retain(|url| !url.trim().is_empty());
        if self.is_blank() {
            return Err(LeftOut {
                name,
                reason: "It is empty.".to_owned(),
            });
        }
        self.settle_codes();
        let only_notes = self.username.is_empty()
            && self.password.is_empty()
            && self.urls.is_empty()
            && self.codes.is_empty()
            && self.fields.is_empty();
        let (notes, data) = match std::mem::take(&mut self.shape) {
            Shape::Note => (self.notes_with_fields(), ItemData::Note),
            Shape::Key(key) => (self.notes_with_fields(), ItemData::SshKey(key)),
            Shape::Ssh(ssh) => (self.notes_with_fields(), ItemData::Ssh(ssh)),
            Shape::Database(db) => (self.notes_with_fields(), ItemData::Database(db)),
            Shape::Login if only_notes => (std::mem::take(&mut self.notes), ItemData::Note),
            Shape::Token => (
                self.notes_with_fields(),
                ItemData::Token(Token {
                    secret: std::mem::take(&mut self.password),
                    url: self.urls.first().cloned().unwrap_or_default(),
                    expires_on: self.expires_on,
                }),
            ),
            Shape::Login => (
                std::mem::take(&mut self.notes),
                ItemData::Login(Login {
                    username: self.username,
                    password: self.password,
                    urls: self.urls,
                    codes: self.codes,
                    fields: self.fields,
                    history: self.history,
                }),
            ),
        };
        let created_at = self.created_at.or(self.updated_at).unwrap_or(now);
        Ok(Item {
            id: new_id(),
            project_id: None,
            folder: folder_of(&self.folder),
            name,
            favorite: self.favorite,
            tags: tags_of(self.tags),
            notes,
            created_at,
            updated_at: self.updated_at.unwrap_or(created_at),
            last_used_at: None,
            trashed_at: None,
            data,
        })
    }
}

/// The id of the project named `name`, made if there is none.
pub(super) fn project_named(data: &mut VaultData, name: &str, now: u64) -> Option<Id> {
    let name = name.trim();
    if name.is_empty() {
        return None;
    }
    let known = data
        .projects
        .iter()
        .find(|project| project.name.to_lowercase() == name.to_lowercase());
    if let Some(project) = known {
        return Some(project.id.clone());
    }
    let id = new_id();
    data.projects.push(Project {
        id: id.clone(),
        name: name.to_owned(),
        notes: String::new(),
        created_at: now,
        updated_at: now,
    });
    Some(id)
}

/// Collects items, their projects and what was left out.
pub(super) fn collect(
    entries: impl IntoIterator<Item = Result<Entry, LeftOut>>,
    now: u64,
) -> super::Incoming {
    let mut incoming = super::Incoming::default();
    for entry in entries {
        let made = entry.and_then(|mut entry| {
            let project = std::mem::take(&mut entry.project);
            entry.into_item(now).map(|item| (project, item))
        });
        match made {
            Ok((project, mut item)) => {
                item.project_id = project_named(&mut incoming.data, &project, now);
                incoming.data.items.push(item);
            }
            Err(left_out) => incoming.left_out.push(left_out),
        }
    }
    incoming
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn an_entry_becomes_what_it_looks_like() {
        let only_notes = Entry {
            name: "Wi-Fi".into(),
            notes: "guest".into(),
            ..Entry::default()
        };
        assert_eq!(only_notes.into_item(9).unwrap().data.kind(), "note");
        let nameless = Entry {
            urls: vec!["https://www.example.com/login".into()],
            password: "pw".into(),
            ..Entry::default()
        };
        let item = nameless.into_item(9).unwrap();
        assert_eq!((item.name.as_str(), item.created_at), ("example.com", 9));
        let empty = Entry {
            name: "Nothing".into(),
            urls: vec![" ".into()],
            ..Entry::default()
        };
        assert_eq!(empty.into_item(9).unwrap_err().name, "Nothing");
    }

    #[test]
    fn a_broken_two_factor_key_is_kept_as_a_field() {
        let mut entry = Entry {
            name: "x".into(),
            ..Entry::default()
        };
        entry.add_code("", "nope!");
        entry.add_code("Backup", "GEZDGNBVGY3TQOJQ");
        let ItemData::Login(login) = entry.into_item(9).unwrap().data else {
            unreachable!()
        };
        assert_eq!(login.codes.len(), 1);
        assert_eq!(login.fields.first().unwrap().value.expose(), "nope!");
    }

    #[test]
    fn the_link_of_a_qr_code_in_a_field_is_a_code() {
        let link = "otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ";
        let mut entry = Entry {
            name: "x".into(),
            ..Entry::default()
        };
        entry.add_code("", "GEZDGNBVGY3TQOJQ");
        entry.add_field("Root user", link, true);
        entry.add_field("Broken", "otpauth://totp/x", true);
        let ItemData::Login(login) = entry.into_item(9).unwrap().data else {
            unreachable!()
        };
        let codes: Vec<_> = login
            .codes
            .iter()
            .map(|code| (code.label.as_str(), code.secret.expose()))
            .collect();
        assert_eq!(codes, [("", "GEZDGNBVGY3TQOJQ"), ("Root user", link)]);
        assert_eq!(login.fields.first().unwrap().label, "Broken");
    }

    #[test]
    fn a_kind_without_codes_keeps_the_key_in_its_notes() {
        let mut entry = Entry {
            name: "Router".into(),
            shape: Shape::Token,
            password: "tok".into(),
            ..Entry::default()
        };
        entry.add_code("", "GEZDGNBVGY3TQOJQ");
        let item = entry.into_item(9).unwrap();
        assert_eq!(item.notes.expose(), "Two-factor key: GEZDGNBVGY3TQOJQ");
    }

    #[test]
    fn a_note_keeps_its_fields_as_lines() {
        let mut entry = Entry {
            name: "Router".into(),
            notes: "Under the stairs\n".into(),
            shape: Shape::Note,
            ..Entry::default()
        };
        entry.add_field("PIN", "1234", true);
        entry.add_field("Empty", " ", true);
        let item = entry.into_item(9).unwrap();
        assert_eq!(item.notes.expose(), "Under the stairs\nPIN: 1234");
    }
}
