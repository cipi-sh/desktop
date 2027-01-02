//! A link of `cipi link`: a server, or an app of it, for the vault.
//!
//! What the vault already has for the same account gets the new password, in
//! place of a second item. The preview and the import are one computation.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::link_format::{self as format, is_loopback, Contents, LinkApi};
use super::{unreadable, Action, LeftOut};
use crate::error::VaultError;
use crate::model::{
    CustomField, DatabaseConnection, Engine, Environment, Id, Item, ItemData, Login, Secret,
    SshAuth, SshConnection, VaultData,
};
use crate::ops::ItemDraft;

/// What a link is of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkKind {
    /// A server.
    Server,
    /// One app of a server.
    App,
}

/// What the user decided about a link.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct LinkChoices {
    /// The project new items go in.
    pub project_id: Option<Id>,
    /// What new connections are marked as.
    pub environment: Environment,
    /// Yes or no to single items, by their id in the preview.
    pub taken: HashMap<String, bool>,
    /// How to sign in where the server takes a key, by the same ids. The keys
    /// of this computer, when it is not said.
    pub sign_in: HashMap<String, SshAuth>,
}

/// What an item of the vault gets from a link.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkChange {
    /// Another password.
    Password,
    /// A password, where it signed in another way.
    SignIn,
    /// Another port.
    Port,
}

/// An entry of a link, and what becomes of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkItem {
    /// Its id, to choose it by.
    pub id: String,
    /// The kind of item it is.
    pub kind: &'static str,
    /// Its name; the vault's when it is there already.
    pub name: String,
    /// Who signs in, and where.
    pub detail: String,
    /// The engine of a database.
    pub engine: Option<Engine>,
    /// The database opened first.
    pub database: Option<String>,
    /// The SSH connection a database is reached through.
    pub through: Option<String>,
    /// What taking it does.
    pub action: Action,
    /// What the vault's item gets.
    pub changes: Vec<LinkChange>,
    /// The vault's item changed after the link was made.
    pub older: bool,
    /// Whether it is taken.
    pub taken: bool,
    /// It cannot be taken without this SSH connection, which was left out.
    pub needs: Option<String>,
    /// The server takes a key here, and the user says which.
    pub asks_key: bool,
}

/// The API of a server as it is shown: without its token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkApiView {
    /// Its address.
    pub url: String,
    /// What the server calls the token.
    pub name: String,
    /// The day the server stops taking it.
    pub expires: Option<String>,
}

/// What is in a link, and what it would do to the vault.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkPreview {
    /// What it is of.
    pub kind: LinkKind,
    /// The server, or the app.
    pub name: String,
    /// The server's own name.
    pub server: String,
    /// Its address.
    pub host: String,
    /// The domain of an app.
    pub domain: String,
    /// What the server says an app is.
    pub environment: Environment,
    /// When it was made. It does not expire.
    pub made_at: Option<u64>,
    /// The folder new items go in.
    pub folder: String,
    /// The entries.
    pub items: Vec<LinkItem>,
    /// What the server left out, and why.
    pub left_out: Vec<LeftOut>,
    /// The API that comes with it, which is added on its own.
    pub api: Option<LinkApiView>,
}

/// What an import did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct LinkOutcome {
    /// Items added.
    pub added: usize,
    /// Items that got something new.
    pub updated: usize,
    /// The first SSH connection of the link, to open.
    pub ssh_id: Option<Id>,
    /// Its first database.
    pub database_id: Option<Id>,
}

/// An open link. It stays on this side: the app shows what it says, never a
/// password in it.
pub struct CipiLink {
    link: Zeroizing<String>,
    code: Zeroizing<String>,
    contents: Contents,
}

impl std::fmt::Debug for CipiLink {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("CipiLink(…)")
    }
}

/// Whether text has a link this version can open, as far as one sees without
/// its code. Says what is wrong otherwise.
pub fn check_link(pasted: &str) -> Result<(), VaultError> {
    format::link_in(pasted).map(|_| ())
}

/// An entry of a link against the vault, before anyone chose.
struct Entry<'a> {
    id: String,
    name: &'a str,
    notes: &'a str,
    /// The vault's item for the same account.
    old: Option<&'a Item>,
    /// What is saved: the old item with what changes, or a new one.
    data: ItemData,
    changes: Vec<LinkChange>,
    through: Option<String>,
    needs: Option<String>,
    asks_key: bool,
}

fn live(data: &VaultData) -> impl Iterator<Item = &Item> {
    data.items.iter().filter(|item| item.trashed_at.is_none())
}

fn same_engine(one: Engine, other: Engine) -> bool {
    let family = |engine| match engine {
        Engine::Mariadb => Engine::Mysql,
        other => other,
    };
    family(one) == family(other)
}

fn same_host(one: &str, other: &str) -> bool {
    one.eq_ignore_ascii_case(other) || (is_loopback(one) && is_loopback(other))
}

const SERVER: &str = "Server";

impl CipiLink {
    /// Opens a pasted link with its code. Nothing is asked of anyone.
    pub fn open(pasted: &str, code: &str) -> Result<Self, VaultError> {
        let link = Zeroizing::new(format::link_in(pasted)?);
        let contents = format::read(&link, code)?;
        Ok(Self {
            link,
            code: Zeroizing::new(format::code_of(code)),
            contents,
        })
    }

    /// The API of the server and its token, when the link has one.
    #[must_use]
    pub fn api(&self) -> Option<&LinkApi> {
        self.contents.api.as_ref()
    }

    /// Whether text on the clipboard has the link or its code.
    #[must_use]
    pub fn is_in(&self, text: &str) -> bool {
        let flat: Zeroizing<String> =
            Zeroizing::new(text.chars().filter(|c| !c.is_whitespace()).collect());
        flat.contains(self.link.as_str())
            || Zeroizing::new(format::code_of(text)).contains(self.code.as_str())
    }

    fn folder(&self) -> &str {
        let server = &self.contents.server;
        if server.name.is_empty() {
            &server.host
        } else {
            &server.name
        }
    }

    /// The names the vault may have a host under.
    fn names<'a>(&'a self, host: &'a str) -> Vec<&'a str> {
        let server = &self.contents.server;
        let mut names = vec![host];
        if server.host.eq_ignore_ascii_case(host) && server.name.contains('.') {
            names.push(&server.name);
        }
        names
    }

    fn work(
        &self,
        current: &VaultData,
        choices: &LinkChoices,
        now: u64,
    ) -> Result<(VaultData, Vec<LinkItem>, LinkOutcome), VaultError> {
        let mut work = Work {
            data: current.clone(),
            items: Vec::new(),
            outcome: LinkOutcome::default(),
            choices,
            folder: self.folder(),
            made_at: self.contents.made_at,
            now,
        };
        // The vault's SSH item for each of the link's, and its name.
        let mut ways: HashMap<&str, (Option<Id>, String)> = HashMap::new();
        for (n, ssh) in self.contents.ssh.iter().enumerate() {
            let hosts = self.names(&ssh.host);
            let mut same: Vec<(&Item, &SshConnection)> = live(current)
                .filter_map(|item| match &item.data {
                    ItemData::Ssh(old) => Some((item, old)),
                    _ => None,
                })
                .filter(|(_, old)| old.username == ssh.user)
                .filter(|(_, old)| hosts.iter().any(|host| same_host(&old.host, host)))
                .collect();
            same.sort_by_key(|(_, old)| old.port != ssh.port);
            let id = format!("ssh-{n}");
            let old = same.first().copied();
            let mut changes = Vec::new();
            let mut data = old.map_or_else(
                || SshConnection {
                    host: ssh.host.clone(),
                    username: ssh.user.clone(),
                    environment: choices.environment,
                    auth: choices.sign_in.get(&id).cloned().unwrap_or_default(),
                    ..SshConnection::default()
                },
                |(_, old)| old.clone(),
            );
            if old.is_some() && data.port != ssh.port {
                changes.push(LinkChange::Port);
            }
            data.port = ssh.port;
            if let Some(password) = &ssh.password {
                let auth = SshAuth::Password {
                    password: password.clone(),
                };
                if old.is_some() && data.auth != auth {
                    changes.push(match data.auth {
                        SshAuth::Password { .. } => LinkChange::Password,
                        _ => LinkChange::SignIn,
                    });
                }
                data.auth = auth;
            }
            let way = work.put(Entry {
                id,
                name: &ssh.name,
                notes: "",
                old: old.map(|(item, _)| item),
                data: ItemData::Ssh(data),
                changes,
                through: None,
                needs: None,
                asks_key: old.is_none() && ssh.password.is_none(),
            })?;
            work.outcome.ssh_id = work.outcome.ssh_id.take().or_else(|| way.clone());
            let name = old.map_or(&ssh.name, |(item, _)| &item.name);
            ways.insert(&ssh.id, (way, name.clone()));
        }
        for (n, database) in self.contents.databases.iter().enumerate() {
            let entry = self.database(current, choices, &ways, n, database);
            let saved = work.put(entry)?;
            work.outcome.database_id = work.outcome.database_id.take().or(saved);
        }
        for (n, login) in self.contents.logins.iter().enumerate() {
            work.put(self.login(current, n, login))?;
        }
        Ok((work.data, work.items, work.outcome))
    }

    fn database<'a>(
        &'a self,
        current: &'a VaultData,
        choices: &LinkChoices,
        ways: &HashMap<&str, (Option<Id>, String)>,
        n: usize,
        database: &'a format::Database,
    ) -> Entry<'a> {
        let engine = database.kind().unwrap_or_default();
        let way = ways.get(database.via.as_str());
        // Every server calls itself 127.0.0.1: what tells two of them apart is
        // the SSH connection in between.
        let server = self.contents.ssh.iter().find(|ssh| ssh.id == database.via);
        let hosts = server.map(|ssh| self.names(&ssh.host)).unwrap_or_default();
        let behind = |through: Option<&Id>| {
            !is_loopback(&database.host)
                || live(current).any(|item| match &item.data {
                    ItemData::Ssh(ssh) => {
                        Some(&item.id) == through
                            && hosts.iter().any(|host| same_host(&ssh.host, host))
                    }
                    _ => false,
                })
        };
        let old = live(current).find_map(|item| match &item.data {
            ItemData::Database(old)
                if same_engine(old.engine, engine)
                    && same_host(&old.host, &database.host)
                    && old.port == database.port
                    && old.username == database.user
                    && old.database == database.first
                    && behind(old.ssh_id.as_ref()) =>
            {
                Some((item, old))
            }
            _ => None,
        });
        let mut changes = Vec::new();
        let mut data = old.map_or_else(
            || DatabaseConnection {
                engine,
                host: database.host.clone(),
                port: database.port,
                username: database.user.clone(),
                database: database.first.clone(),
                ssh_id: way.and_then(|(id, _)| id.clone()),
                environment: choices.environment,
                ..DatabaseConnection::default()
            },
            |(_, old)| old.clone(),
        );
        if old.is_some() && data.password != database.password {
            changes.push(LinkChange::Password);
        }
        data.password.clone_from(&database.password);
        let through = match old {
            Some((_, old)) => old
                .ssh_id
                .as_ref()
                .and_then(|id| current.item(id).ok())
                .map(|item| item.name.clone()),
            None => way.map(|(_, name)| name.clone()),
        };
        Entry {
            id: format!("database-{n}"),
            name: &database.name,
            notes: "",
            old: old.map(|(item, _)| item),
            data: ItemData::Database(data),
            changes,
            needs: match way {
                Some((None, name)) if old.is_none() => Some(name.clone()),
                _ => None,
            },
            through,
            asks_key: false,
        }
    }

    fn login<'a>(
        &'a self,
        current: &'a VaultData,
        n: usize,
        login: &'a format::Login,
    ) -> Entry<'a> {
        let host = &self.contents.server.host;
        let old = live(current).find_map(|item| match &item.data {
            ItemData::Login(old)
                if item.name.to_lowercase() == login.name.to_lowercase()
                    && old.username == login.user
                    && old
                        .fields
                        .iter()
                        .filter(|field| field.label == SERVER)
                        .all(|field| field.value.expose() == host) =>
            {
                Some((item, old))
            }
            _ => None,
        });
        let mut changes = Vec::new();
        let data = if let Some((_, old)) = old {
            if old.password != login.password {
                changes.push(LinkChange::Password);
            }
            Login {
                password: login.password.clone(),
                ..old.clone()
            }
        } else {
            let field = |label: &str, value: &str| CustomField {
                label: label.to_owned(),
                value: value.into(),
                hidden: false,
            };
            let mut fields = Vec::new();
            if !host.is_empty() {
                fields.push(field(SERVER, host));
            }
            // An address of the server itself is another thing on this
            // computer, which is not to be offered its password.
            let here = crate::view::host_of(&login.url).is_some_and(is_loopback);
            if here {
                fields.push(field("Address on the server", &login.url));
            }
            Login {
                username: login.user.clone(),
                password: login.password.clone(),
                urls: if here || login.url.is_empty() {
                    Vec::new()
                } else {
                    vec![login.url.clone()]
                },
                fields,
                ..Login::default()
            }
        };
        Entry {
            id: format!("login-{n}"),
            name: &login.name,
            notes: &login.notes,
            old: old.map(|(item, _)| item),
            data: ItemData::Login(data),
            changes,
            through: None,
            needs: None,
            asks_key: false,
        }
    }

    /// What the link holds and what it would do to the vault as it is now.
    pub fn preview(
        &self,
        current: &VaultData,
        choices: &LinkChoices,
        now: u64,
    ) -> Result<LinkPreview, VaultError> {
        let (_, items, _) = self.work(current, choices, now)?;
        let contents = &self.contents;
        Ok(LinkPreview {
            kind: if contents.is_app {
                LinkKind::App
            } else {
                LinkKind::Server
            },
            name: contents.name.clone(),
            server: contents.server.name.clone(),
            host: contents.server.host.clone(),
            domain: contents.domain.clone(),
            environment: contents.environment,
            made_at: contents.made_at,
            folder: self.folder().to_owned(),
            items,
            left_out: contents.left_out.clone(),
            api: self.api().map(|api| LinkApiView {
                url: api.url.clone(),
                name: api.name.clone(),
                expires: api.expires.clone(),
            }),
        })
    }

    /// Changes the vault as the preview said.
    pub fn apply(
        &self,
        current: &mut VaultData,
        choices: &LinkChoices,
        now: u64,
    ) -> Result<LinkOutcome, VaultError> {
        let (data, _, outcome) = self.work(current, choices, now)?;
        *current = data;
        Ok(outcome)
    }
}

/// A vault being put together from the current one and a link.
struct Work<'a> {
    data: VaultData,
    items: Vec<LinkItem>,
    outcome: LinkOutcome,
    choices: &'a LinkChoices,
    folder: &'a str,
    made_at: Option<u64>,
    now: u64,
}

impl Work<'_> {
    /// Notes what becomes of an entry, and makes it so. Returns the item of
    /// the vault it ends up as, or is already.
    fn put(&mut self, entry: Entry<'_>) -> Result<Option<Id>, VaultError> {
        let old = entry.old;
        let action = match old {
            None => Action::Add,
            Some(_) if entry.changes.is_empty() => Action::Nothing,
            Some(_) => Action::Update,
        };
        let older = action == Action::Update
            && old.is_some_and(|old| self.made_at.is_some_and(|made| old.updated_at > made));
        let chosen = self.choices.taken.get(&entry.id).copied();
        let taken = action != Action::Nothing && entry.needs.is_none() && chosen.unwrap_or(!older);
        let (engine, database) = match &entry.data {
            ItemData::Database(db) => (Some(db.engine), Some(db.database.clone())),
            _ => (None, None),
        };
        self.items.push(LinkItem {
            id: entry.id,
            kind: entry.data.kind(),
            name: old.map_or_else(|| entry.name.to_owned(), |old| old.name.clone()),
            detail: entry.data.detail(),
            engine,
            database: database.filter(|name| !name.is_empty()),
            through: entry.through,
            action,
            changes: entry.changes,
            older,
            taken,
            needs: entry.needs,
            asks_key: entry.asks_key,
        });
        let known = old.map(|old| old.id.clone());
        if !taken {
            return Ok(known);
        }
        if let ItemData::Ssh(SshConnection {
            auth: SshAuth::KeyFile { path, .. },
            ..
        }) = &entry.data
        {
            if path.trim().is_empty() {
                return Err(unreadable("Choose the file of the key."));
            }
        }
        let draft = match old {
            Some(old) => ItemDraft {
                id: Some(old.id.clone()),
                project_id: old.project_id.clone(),
                folder: old.folder.clone(),
                name: old.name.clone(),
                favorite: old.favorite,
                tags: old.tags.clone(),
                notes: old.notes.clone(),
                data: entry.data,
            },
            None => ItemDraft {
                id: None,
                project_id: self.choices.project_id.clone(),
                folder: self.folder.replace('/', "-"),
                name: entry.name.to_owned(),
                favorite: false,
                tags: Vec::new(),
                notes: Secret::from(entry.notes),
                data: entry.data,
            },
        };
        if old.is_some() {
            self.outcome.updated += 1;
        } else {
            self.outcome.added += 1;
        }
        self.data.save_item(draft, self.now).map(Some)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing, clippy::panic)]
mod tests {
    use super::*;
    use crate::model::{SshKey, TlsMode};

    const CODE: &str = "1X5FX-X1801-R0HEY-0AB0M-WWGMH";
    /// 2027-01-02T10:00:00Z, when the links here were made.
    const MADE: u64 = 1_798_884_000;
    const NOW: u64 = MADE + 600;

    fn server(host: &str, root: &str) -> CipiLink {
        let json = format!(
            r#"{{"v":1,"kind":"server","name":"web1","made":"2027-01-02T10:00:00Z",
              "server":{{"name":"web1","host":"{host}"}},
              "ssh":[{{"id":"cipi","name":"cipi on web1","host":"{host}","port":22,"user":"cipi","auth":"key"}}],
              "databases":[
                {{"name":"MariaDB on web1","engine":"mariadb","host":"127.0.0.1","port":3306,"user":"root","password":"{root}","database":"","via":"cipi"}},
                {{"name":"Valkey on web1","engine":"redis","host":"127.0.0.1","port":6379,"user":"default","password":"v","database":"0","via":"cipi"}}],
              "logins":[
                {{"name":"root on web1","url":"","user":"root","password":"{root}","notes":"su root"}},
                {{"name":"Meilisearch on web1","url":"http://127.0.0.1:7700","user":"","password":"m","notes":""}}],
              "left_out":[{{"name":"x","reason":"y"}}],
              "api":{{"url":"https://panel.example.com","token":"hunter2","name":"desktop-1","expires":"2027-02-01"}}}}"#
        );
        CipiLink::open(&format::seal(&json, CODE), CODE).unwrap()
    }

    fn by_name<'a>(data: &'a VaultData, name: &str) -> &'a Item {
        data.items.iter().find(|i| i.name == name).unwrap()
    }

    fn password(item: &Item) -> &str {
        match &item.data {
            ItemData::Login(login) => login.password.expose(),
            ItemData::Database(db) => db.password.expose(),
            ItemData::Ssh(SshConnection {
                auth: SshAuth::Password { password },
                ..
            }) => password.expose(),
            _ => "",
        }
    }

    #[test]
    fn a_server_comes_in_with_its_databases_behind_its_ssh() {
        let link = server("203.0.113.7", "one");
        let mut vault = VaultData::default();
        let choices = LinkChoices {
            environment: Environment::Production,
            ..LinkChoices::default()
        };
        let preview = link.preview(&vault, &choices, NOW).unwrap();
        assert!(vault.items.is_empty(), "a preview changes nothing");
        assert_eq!(
            (preview.kind, preview.folder.as_str()),
            (LinkKind::Server, "web1")
        );
        assert_eq!(preview.made_at, Some(MADE));
        let rows: Vec<_> = preview
            .items
            .iter()
            .map(|i| {
                (
                    i.name.as_str(),
                    i.detail.as_str(),
                    i.through.as_deref(),
                    i.asks_key,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                ("cipi on web1", "cipi@203.0.113.7", None, true),
                (
                    "MariaDB on web1",
                    "root@127.0.0.1",
                    Some("cipi on web1"),
                    false
                ),
                (
                    "Valkey on web1",
                    "default@127.0.0.1",
                    Some("cipi on web1"),
                    false
                ),
                ("root on web1", "root", None, false),
                ("Meilisearch on web1", "", None, false),
            ]
        );
        assert!(preview
            .items
            .iter()
            .all(|i| i.taken && i.action == Action::Add));
        let api = preview.api.clone().unwrap();
        assert_eq!(api.expires.as_deref(), Some("2027-02-01"));
        let shown = serde_json::to_string(&preview).unwrap() + &format!("{link:?}{preview:?}");
        for secret in ["hunter2", "\"one\"", "\"m\""] {
            assert!(!shown.contains(secret), "{secret}");
        }

        let outcome = link.apply(&mut vault, &choices, NOW).unwrap();
        assert_eq!((outcome.added, outcome.updated), (5, 0));
        let ssh = by_name(&vault, "cipi on web1");
        assert_eq!(outcome.ssh_id.as_ref(), Some(&ssh.id));
        let ItemData::Database(db) = &by_name(&vault, "MariaDB on web1").data else {
            panic!("not a database");
        };
        assert_eq!(db.ssh_id.as_ref(), Some(&ssh.id));
        assert_eq!(db.environment, Environment::Production);
        assert_eq!(ssh.folder, "web1");
        let ItemData::Login(search) = &by_name(&vault, "Meilisearch on web1").data else {
            panic!("not a login");
        };
        assert!(search.urls.is_empty(), "not an address of this computer");
        assert_eq!(search.fields[1].value.expose(), "http://127.0.0.1:7700");
        assert_eq!(by_name(&vault, "root on web1").notes.expose(), "su root");
    }

    #[test]
    fn the_same_link_twice_does_nothing_and_a_later_one_brings_the_new_passwords() {
        let mut vault = VaultData::default();
        let choices = LinkChoices::default();
        server("203.0.113.7", "one")
            .apply(&mut vault, &choices, NOW - 900)
            .unwrap();
        for item in &mut vault.items {
            item.folder = "Mine".into();
            if let ItemData::Database(db) = &mut item.data {
                db.tls = TlsMode::Off;
            }
        }
        let before = vault.clone();
        let again = server("203.0.113.7", "one");
        let preview = again.preview(&vault, &choices, NOW).unwrap();
        assert!(preview
            .items
            .iter()
            .all(|i| i.action == Action::Nothing && !i.taken));
        assert!(
            preview.items.iter().all(|i| !i.asks_key),
            "it knows the way in"
        );
        let outcome = again.apply(&mut vault, &choices, NOW).unwrap();
        assert_eq!((outcome.added, outcome.updated), (0, 0));
        assert!(outcome.ssh_id.is_some() && outcome.database_id.is_some());
        assert_eq!(vault, before);

        let later = server("203.0.113.7", "two");
        let outcome = later.apply(&mut vault, &choices, NOW).unwrap();
        assert_eq!((outcome.added, outcome.updated), (0, 2));
        assert_eq!(vault.items.len(), 5);
        let root = by_name(&vault, "root on web1");
        assert_eq!((password(root), root.folder.as_str()), ("two", "Mine"));
        let ItemData::Login(login) = &root.data else {
            panic!("not a login");
        };
        assert_eq!(
            login.history[0].password.expose(),
            "one",
            "the old one is kept"
        );
        let ItemData::Database(db) = &by_name(&vault, "MariaDB on web1").data else {
            panic!("not a database");
        };
        assert_eq!((db.password.expose(), db.tls), ("two", TlsMode::Off));
    }

    #[test]
    fn an_old_link_does_not_bring_old_passwords_back_by_itself() {
        let mut vault = VaultData::default();
        let none = LinkChoices::default();
        server("203.0.113.7", "new")
            .apply(&mut vault, &none, MADE + 5000)
            .unwrap();
        let old = server("203.0.113.7", "old");
        let preview = old.preview(&vault, &none, MADE + 6000).unwrap();
        let root = preview
            .items
            .iter()
            .find(|i| i.name == "root on web1")
            .unwrap();
        assert!(root.older && !root.taken && root.action == Action::Update);
        old.apply(&mut vault, &none, MADE + 6000).unwrap();
        assert_eq!(password(by_name(&vault, "root on web1")), "new");

        let yes = LinkChoices {
            taken: HashMap::from([(root.id.clone(), true)]),
            ..LinkChoices::default()
        };
        old.apply(&mut vault, &yes, MADE + 6000).unwrap();
        assert_eq!(password(by_name(&vault, "root on web1")), "old");
        assert_eq!(password(by_name(&vault, "MariaDB on web1")), "new");
    }

    #[test]
    fn two_servers_with_one_name_stay_two() {
        let mut vault = VaultData::default();
        let choices = LinkChoices::default();
        server("203.0.113.7", "one")
            .apply(&mut vault, &choices, NOW)
            .unwrap();
        let other = server("203.0.113.8", "two")
            .apply(&mut vault, &choices, NOW)
            .unwrap();
        assert_eq!((other.added, other.updated), (5, 0));
        assert_eq!(vault.items.len(), 10);
    }

    #[test]
    fn a_database_does_not_come_without_its_way_in() {
        let link = server("203.0.113.7", "one");
        let choices = LinkChoices {
            taken: HashMap::from([("ssh-0".to_owned(), false), ("database-0".to_owned(), true)]),
            ..LinkChoices::default()
        };
        let mut vault = VaultData::default();
        let preview = link.preview(&vault, &choices, NOW).unwrap();
        assert_eq!(preview.items[1].needs.as_deref(), Some("cipi on web1"));
        assert!(!preview.items[1].taken);
        assert_eq!(link.apply(&mut vault, &choices, NOW).unwrap().added, 2);

        // With the connection in the vault already, they come through that.
        let mut vault = VaultData::default();
        link.apply(&mut vault, &LinkChoices::default(), NOW)
            .unwrap();
        vault.items.retain(|i| i.data.kind() == "ssh");
        assert_eq!(link.apply(&mut vault, &choices, NOW).unwrap().added, 4);
    }

    #[test]
    fn the_user_says_which_key_opens_the_server() {
        let link = server("203.0.113.7", "one");
        let mut vault = VaultData::default();
        let key = vault
            .save_item(
                ItemDraft {
                    id: None,
                    project_id: None,
                    folder: String::new(),
                    name: "My key".into(),
                    favorite: false,
                    tags: Vec::new(),
                    notes: Secret::default(),
                    data: ItemData::SshKey(SshKey::default()),
                },
                1,
            )
            .unwrap();
        let with = |auth: SshAuth| LinkChoices {
            sign_in: HashMap::from([("ssh-0".to_owned(), auth)]),
            ..LinkChoices::default()
        };
        let gone = with(SshAuth::Key { key_id: "x".into() });
        assert!(link.apply(&mut vault, &gone, NOW).is_err());
        let nowhere = with(SshAuth::KeyFile {
            path: " ".into(),
            passphrase: Secret::default(),
        });
        assert!(link.apply(&mut vault, &nowhere, NOW).is_err());
        assert_eq!(vault.items.len(), 1, "a refused import changes nothing");

        let chosen = SshAuth::Key { key_id: key };
        link.apply(&mut vault, &with(chosen.clone()), NOW).unwrap();
        let ItemData::Ssh(ssh) = &by_name(&vault, "cipi on web1").data else {
            panic!("not a connection");
        };
        assert_eq!(ssh.auth, chosen);
        // A later link asks nothing, and leaves the key alone.
        link.apply(&mut vault, &LinkChoices::default(), NOW)
            .unwrap();
        let ItemData::Ssh(ssh) = &by_name(&vault, "cipi on web1").data else {
            panic!("not a connection");
        };
        assert_eq!(ssh.auth, chosen);
    }

    #[test]
    fn a_password_of_an_app_goes_to_the_connection_there_is() {
        let app = |port: u16, rest: &str| {
            let json = format!(
                r#"{{"v":1,"kind":"app","name":"shop","made":"2027-01-02T10:00:00Z","server":{{"name":"web1.example.com","host":"203.0.113.7"}},
                  "ssh":[{{"id":"app","name":"shop on web1","host":"203.0.113.7","port":{port},"user":"shop"{rest}}}]}}"#
            );
            CipiLink::open(&format::seal(&json, CODE), CODE).unwrap()
        };
        let choices = LinkChoices::default();
        let mut vault = VaultData::default();
        app(22, "").apply(&mut vault, &choices, MADE - 50).unwrap();
        // The user calls the server by its name.
        if let ItemData::Ssh(ssh) = &mut vault.items[0].data {
            ssh.host = "WEB1.example.com".into();
        }
        let reset = app(2222, r#","auth":"password","password":"p1""#);
        let preview = reset.preview(&vault, &choices, NOW).unwrap();
        assert_eq!(
            preview.items[0].changes,
            [LinkChange::Port, LinkChange::SignIn]
        );
        reset.apply(&mut vault, &choices, MADE - 40).unwrap();
        assert_eq!((vault.items.len(), password(&vault.items[0])), (1, "p1"));
        // Without a password, what is there stays.
        app(2222, "").apply(&mut vault, &choices, NOW).unwrap();
        assert_eq!(password(&vault.items[0]), "p1");
        let again = app(2222, r#","auth":"password","password":"p2""#);
        let preview = again.preview(&vault, &choices, NOW).unwrap();
        assert_eq!(preview.items[0].changes, [LinkChange::Password]);
    }

    #[test]
    fn the_clipboard_is_known_by_what_is_on_it() {
        let sample: serde_json::Value =
            serde_json::from_str(include_str!("cipi_link_sample.json")).unwrap();
        let text = |key: &str| sample[key].as_str().unwrap().to_owned();
        let (link, code) = (text("link"), text("code"));
        let open = CipiLink::open(&link, &code).unwrap();
        let (one, rest) = link.split_at(60);
        for there in [
            link.clone(),
            format!("{one}\n{rest}\n"),
            code,
            "1x5fx x1801 r0hey 0ab0m wwgmh".into(),
        ] {
            assert!(open.is_in(&there), "{there}");
        }
        for there in ["", "cipi://link/1/other", "something else"] {
            assert!(!open.is_in(there), "{there}");
        }
    }
}
