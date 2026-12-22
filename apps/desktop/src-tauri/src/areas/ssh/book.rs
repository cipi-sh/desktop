//! What the vault knows about SSH: how to reach a server, the host keys that
//! were accepted, the snippets, and what `~/.ssh/config` has to add.

use std::sync::Arc;

use cipi_ssh::{
    Auth, ConfigHost, HostKey, HostKeys, KeySource, KnownHostsFile, KnownKey, Secret, SshConfig,
    Target,
};
use cipi_vault::{
    Environment, Id, ItemData, ItemDraft, KnownHost, Snippet, SshAuth, SshConnection, VaultData,
    VaultError,
};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::super::{blocking, now, vault, Areas};
use crate::error::GuiError;

/// The most jump hosts in a row. The vault refuses circles; a form that is
/// only being tested has not been through it.
const HOPS: usize = 8;

fn secret(secret: &cipi_vault::Secret) -> Secret {
    Secret::from(secret.expose())
}

fn missing(what: &str) -> VaultError {
    VaultError::Invalid(format!("{what} is not in the vault any more."))
}

/// The SSH connection `id`, out of the trash.
pub(super) fn connection_of<'a>(
    data: &'a VaultData,
    id: &str,
) -> Result<&'a SshConnection, VaultError> {
    match data.items.iter().find(|i| i.id == id) {
        Some(item) if item.trashed_at.is_some() => Err(VaultError::Invalid(format!(
            "{} is in the trash. Restore it to connect.",
            item.name
        ))),
        Some(item) => match &item.data {
            ItemData::Ssh(ssh) => Ok(ssh),
            _ => Err(VaultError::Invalid(format!(
                "{} is not an SSH connection.",
                item.name
            ))),
        },
        None => Err(missing("The SSH connection")),
    }
}

/// How to reach a server, jump hosts and secrets included.
pub(super) fn target(data: &VaultData, ssh: &SshConnection) -> Result<Target, VaultError> {
    let mut hops = vec![one_hop(data, ssh)?];
    let mut next = ssh.jump_id.as_deref();
    while let Some(id) = next {
        if hops.len() > HOPS {
            return Err(VaultError::Invalid(
                "A connection cannot go through itself: choose another jump host.".to_owned(),
            ));
        }
        let hop = connection_of(data, id)?;
        hops.push(one_hop(data, hop)?);
        next = hop.jump_id.as_deref();
    }
    let mut route = hops.into_iter().rev();
    let first = route.next().ok_or_else(|| missing("The SSH connection"))?;
    Ok(route.fold(first, |via, hop| hop.through(via)))
}

fn one_hop(data: &VaultData, ssh: &SshConnection) -> Result<Target, VaultError> {
    let auth = match &ssh.auth {
        SshAuth::Agent => Auth::agent(),
        SshAuth::Password { password } => Auth::Password(secret(password)),
        SshAuth::Key { key_id } => {
            let item = data
                .items
                .iter()
                .find(|i| i.id == *key_id)
                .ok_or_else(|| missing("The SSH key"))?;
            let ItemData::SshKey(key) = &item.data else {
                return Err(missing("The SSH key"));
            };
            Auth::Key {
                name: item.name.clone(),
                private_key: secret(&key.private_key),
                passphrase: secret(&key.passphrase),
            }
        }
        SshAuth::KeyFile { path, passphrase } => Auth::KeyFile {
            path: path.clone(),
            passphrase: secret(passphrase),
        },
    };
    let host = ssh.host.trim();
    if host.is_empty() {
        return Err(VaultError::Invalid("The host is missing.".to_owned()));
    }
    let username = match ssh.username.trim() {
        "" => local_user(),
        name => name.to_owned(),
    };
    let port = if ssh.port == 0 { 22 } else { ssh.port };
    Ok(Target::new(host, port, username, auth))
}

/// Who `ssh` signs in as when nobody says.
fn local_user() -> String {
    std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_default()
}

struct Accepted(Vec<KnownHost>);

impl HostKeys for Accepted {
    fn known(&self, host: &str, port: u16) -> Vec<KnownKey> {
        self.0
            .iter()
            .filter(|k| k.port == port && k.host.eq_ignore_ascii_case(host))
            .map(|k| KnownKey {
                algorithm: k.algorithm.clone(),
                fingerprint: k.fingerprint.clone(),
                revoked: false,
                source: KeySource::Cipi,
            })
            .collect()
    }
}

/// The keys accepted in Cipi, then the user's `known_hosts`. Reads a file:
/// call it in [`blocking`].
pub(super) fn host_keys(data: &VaultData) -> Arc<dyn HostKeys> {
    let sources: Vec<Box<dyn HostKeys>> = vec![
        Box::new(Accepted(data.known_hosts.clone())),
        Box::new(KnownHostsFile::of_user()),
    ];
    Arc::new(sources)
}

/// How to reach the SSH item `id` and which host keys to trust, for whoever
/// tunnels through it: see [`cipi_ssh::open_tunnel`].
#[allow(dead_code, reason = "the database area calls it for tunnels")]
pub async fn target_of(app: &AppHandle, id: Id) -> Result<(Target, Arc<dyn HostKeys>), GuiError> {
    let app = app.clone();
    blocking(move || {
        app.state::<Areas>().with_vault(|v| {
            let data = v.data()?;
            let ssh = connection_of(data, &id)?;
            Ok((target(data, ssh)?, host_keys(data)))
        })
    })
    .await
}

/// A connection as lists and details show it: how it signs in, not with what.
#[derive(Debug, Serialize)]
pub struct Connection {
    id: Id,
    host: String,
    port: u16,
    username: String,
    method: &'static str,
    key_id: Option<Id>,
    key_path: Option<String>,
    jump_id: Option<Id>,
    directory: String,
    startup_command: String,
    environment: Environment,
}

/// A key with what can be said of it in public.
#[derive(Debug, Serialize)]
pub struct Key {
    id: Id,
    algorithm: String,
    fingerprint: String,
    public_key: String,
    has_passphrase: bool,
    /// The connections that sign in with it.
    used_by: Vec<Id>,
}

/// Everything about SSH the UI lists. Nothing in it is secret.
#[derive(Debug, Serialize)]
pub struct Book {
    connections: Vec<Connection>,
    keys: Vec<Key>,
    known_hosts: Vec<KnownHost>,
    snippets: Vec<Snippet>,
    /// How many keys the user's own `known_hosts` has.
    known_hosts_file: usize,
    /// Who a connection without a user signs in as.
    local_user: String,
}

fn book(data: &VaultData) -> Book {
    let alive = || data.items.iter().filter(|i| i.trashed_at.is_none());
    Book {
        connections: alive()
            .filter_map(|item| match &item.data {
                ItemData::Ssh(ssh) => Some(connection(&item.id, ssh)),
                _ => None,
            })
            .collect(),
        keys: alive()
            .filter_map(|item| match &item.data {
                ItemData::SshKey(key) => Some(Key {
                    id: item.id.clone(),
                    algorithm: key.algorithm.clone(),
                    fingerprint: key.fingerprint.clone(),
                    public_key: key.public_key.clone(),
                    has_passphrase: !key.passphrase.is_empty(),
                    used_by: data
                        .used_by(&item.id)
                        .iter()
                        .filter(|i| i.trashed_at.is_none())
                        .map(|i| i.id.clone())
                        .collect(),
                }),
                _ => None,
            })
            .collect(),
        known_hosts: data.known_hosts.clone(),
        snippets: data.snippets.clone(),
        known_hosts_file: KnownHostsFile::of_user().len(),
        local_user: local_user(),
    }
}

fn connection(id: &str, ssh: &SshConnection) -> Connection {
    let (method, key_id, key_path) = match &ssh.auth {
        SshAuth::Agent => ("agent", None, None),
        SshAuth::Password { .. } => ("password", None, None),
        SshAuth::Key { key_id } => ("key", Some(key_id.clone()), None),
        SshAuth::KeyFile { path, .. } => ("key_file", None, Some(path.clone())),
    };
    Connection {
        id: id.to_owned(),
        host: ssh.host.clone(),
        port: ssh.port,
        username: ssh.username.clone(),
        method,
        key_id,
        key_path,
        jump_id: ssh.jump_id.clone(),
        directory: ssh.directory.clone(),
        startup_command: ssh.startup_command.clone(),
        environment: ssh.environment,
    }
}

#[tauri::command]
pub async fn ssh_book(app: AppHandle) -> Result<Book, GuiError> {
    blocking(move || app.state::<Areas>().with_vault(|v| Ok(book(v.data()?)))).await
}

/// Accepts a host key the user has seen, in place of any other of that host.
#[tauri::command]
pub async fn ssh_trust_host(app: AppHandle, key: HostKey) -> Result<(), GuiError> {
    vault::change(app, move |data| {
        data.trust_host(KnownHost {
            host: key.host,
            port: key.port,
            algorithm: key.algorithm,
            fingerprint: key.fingerprint,
            added_at: now(),
        });
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn ssh_forget_host(app: AppHandle, host: String, port: u16) -> Result<(), GuiError> {
    vault::change(app, move |data| {
        data.forget_host(&host, port);
        Ok(())
    })
    .await
}

/// An empty id makes a new snippet.
#[tauri::command]
pub async fn ssh_save_snippet(app: AppHandle, snippet: Snippet) -> Result<Id, GuiError> {
    vault::change(app, move |data| data.save_snippet(snippet, now())).await
}

#[tauri::command]
pub async fn ssh_delete_snippet(app: AppHandle, id: Id) -> Result<(), GuiError> {
    vault::change(app, move |data| {
        data.snippets.retain(|s| s.id != id);
        Ok(())
    })
    .await
}

/// A host of `~/.ssh/config`, and whether the vault has it.
#[derive(Debug, Serialize)]
pub struct Found {
    #[serde(flatten)]
    host: ConfigHost,
    saved: bool,
}

fn saved(data: &VaultData, host: &ConfigHost) -> Option<Id> {
    data.items
        .iter()
        .filter(|i| i.trashed_at.is_none())
        .find(|i| match &i.data {
            ItemData::Ssh(ssh) => {
                ssh.host.eq_ignore_ascii_case(&host.host)
                    && ssh.port == host.port
                    && ssh.username == host.username
            }
            _ => false,
        })
        .map(|i| i.id.clone())
}

#[tauri::command]
pub async fn ssh_config_hosts(app: AppHandle) -> Result<Vec<Found>, GuiError> {
    blocking(move || {
        let hosts = SshConfig::of_user().hosts();
        app.state::<Areas>().with_vault(|v| {
            let data = v.data()?;
            Ok(hosts
                .into_iter()
                .map(|host| Found {
                    saved: saved(data, &host).is_some(),
                    host,
                })
                .collect())
        })
    })
    .await
}

/// Saves hosts of `~/.ssh/config`, with the jump hosts they need, and returns
/// how many connections that made.
#[tauri::command]
pub async fn ssh_config_import(
    app: AppHandle,
    aliases: Vec<String>,
    project_id: Option<Id>,
) -> Result<usize, GuiError> {
    vault::change(app, move |data| {
        let config = SshConfig::of_user();
        let before = data.items.len();
        for alias in &aliases {
            import(
                data,
                &config,
                &config.host(alias),
                project_id.as_ref(),
                HOPS,
            )?;
        }
        Ok(data.items.len() - before)
    })
    .await
}

/// Saves one host unless the vault has it, and returns its id.
fn import(
    data: &mut VaultData,
    config: &SshConfig,
    host: &ConfigHost,
    project_id: Option<&Id>,
    depth: usize,
) -> Result<Id, VaultError> {
    if let Some(id) = saved(data, host) {
        return Ok(id);
    }
    let jump_id = match host.jump.split_last() {
        Some((last, before)) if depth > 0 => {
            let mut hop = jump_host(config, last);
            if !before.is_empty() {
                hop.jump = before.to_vec();
            }
            Some(import(data, config, &hop, project_id, depth - 1)?)
        }
        _ => None,
    };
    let auth = match &host.key_file {
        Some(path) => SshAuth::KeyFile {
            path: path.clone(),
            passphrase: cipi_vault::Secret::default(),
        },
        None => SshAuth::Agent,
    };
    data.save_item(
        ItemDraft {
            id: None,
            project_id: project_id.cloned(),
            folder: String::new(),
            name: host.alias.clone(),
            favorite: false,
            tags: Vec::new(),
            notes: cipi_vault::Secret::default(),
            data: ItemData::Ssh(SshConnection {
                host: host.host.clone(),
                port: host.port,
                username: host.username.clone(),
                auth,
                jump_id,
                ..SshConnection::default()
            }),
        },
        now(),
    )
}

/// `user@host:port` of a `ProxyJump`, where the host may be another alias.
fn jump_host(config: &SshConfig, text: &str) -> ConfigHost {
    let text = text.strip_prefix("ssh://").unwrap_or(text);
    let (username, rest) = match text.rsplit_once('@') {
        Some((user, rest)) => (Some(user), rest),
        None => (None, text),
    };
    let (alias, port) = match rest.rsplit_once(':') {
        Some((alias, port)) if !alias.contains(':') || alias.ends_with(']') => {
            (alias, port.parse().ok())
        }
        _ => (rest, None),
    };
    let mut host = config.host(alias.trim_matches(['[', ']']));
    if let Some(username) = username {
        username.clone_into(&mut host.username);
    }
    host.port = port.unwrap_or(host.port);
    host
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn save(data: &mut VaultData, name: &str, item: ItemData) -> Id {
        data.save_item(
            ItemDraft {
                id: None,
                project_id: None,
                folder: String::new(),
                name: name.to_owned(),
                favorite: false,
                tags: Vec::new(),
                notes: cipi_vault::Secret::default(),
                data: item,
            },
            1,
        )
        .unwrap()
    }

    fn server(host: &str, jump_id: Option<Id>) -> SshConnection {
        SshConnection {
            host: host.to_owned(),
            port: 22,
            username: "deploy".to_owned(),
            jump_id,
            ..SshConnection::default()
        }
    }

    #[test]
    fn a_target_goes_through_the_jump_hosts_in_order() {
        let mut data = VaultData::default();
        let gate = save(&mut data, "gate", ItemData::Ssh(server("gate", None)));
        let middle = save(
            &mut data,
            "middle",
            ItemData::Ssh(server("middle", Some(gate))),
        );
        let target = target(&data, &server("db", Some(middle))).unwrap();
        let route: Vec<_> = target.route().iter().map(|t| t.host.clone()).collect();
        assert_eq!(route, ["gate", "middle", "db"]);
    }

    #[test]
    fn a_key_of_the_vault_is_found_and_a_lost_one_named() {
        let mut data = VaultData::default();
        let key = save(
            &mut data,
            "Laptop",
            ItemData::SshKey(cipi_vault::SshKey {
                private_key: "PRIVATE".into(),
                ..cipi_vault::SshKey::default()
            }),
        );
        let with = |key_id: Id| SshConnection {
            auth: SshAuth::Key { key_id },
            ..server("web", None)
        };
        let found = target(&data, &with(key)).unwrap();
        assert!(matches!(found.auth, Auth::Key { ref name, .. } if name == "Laptop"));
        let error = target(&data, &with("gone".to_owned())).unwrap_err();
        assert!(error.to_string().contains("SSH key"), "{error}");
    }

    #[test]
    fn a_connection_in_the_trash_does_not_connect() {
        let mut data = VaultData::default();
        let id = save(&mut data, "web", ItemData::Ssh(server("web", None)));
        data.trash_items(std::slice::from_ref(&id), 2).unwrap();
        let error = connection_of(&data, &id).unwrap_err();
        assert!(error.to_string().contains("in the trash"), "{error}");
    }

    #[test]
    fn a_book_says_how_not_with_what() {
        let mut data = VaultData::default();
        save(
            &mut data,
            "web",
            ItemData::Ssh(SshConnection {
                auth: SshAuth::Password {
                    password: "hunter2".into(),
                },
                ..server("web", None)
            }),
        );
        let json = serde_json::to_string(&book(&data)).unwrap();
        assert!(json.contains(r#""method":"password""#), "{json}");
        assert!(!json.contains("hunter2"), "{json}");
    }

    #[test]
    fn hosts_of_the_config_are_saved_once_with_their_jump_hosts() {
        let config = SshConfig::parse(
            "Host gate\n HostName gate.example.com\n User ops\n\
             Host db\n HostName 10.0.0.5\n ProxyJump gate,deploy@[10.0.0.1]:2200\n IdentityFile ~/.ssh/db",
        );
        let mut data = VaultData::default();
        let db = import(&mut data, &config, &config.host("db"), None, HOPS).unwrap();
        import(&mut data, &config, &config.host("gate"), None, HOPS).unwrap();
        assert_eq!(data.items.len(), 3);
        let target = target(&data, connection_of(&data, &db).unwrap()).unwrap();
        let route: Vec<_> = target
            .route()
            .iter()
            .map(|t| (t.username.clone(), t.host.clone(), t.port))
            .collect();
        assert_eq!(route.first().unwrap().1, "gate.example.com");
        assert_eq!(
            route.get(1).unwrap(),
            &("deploy".to_owned(), "10.0.0.1".to_owned(), 2200)
        );
        assert!(matches!(target.auth, Auth::KeyFile { ref path, .. } if path == "~/.ssh/db"));
    }
}
