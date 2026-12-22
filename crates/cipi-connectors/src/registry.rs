use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// An account at a provider, without its credentials.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Account {
    /// Sixteen hex digits. Its credentials are kept under it.
    pub id: String,
    /// The key of its connector.
    pub connector: String,
    /// What the user calls it.
    pub name: String,
    /// What the provider said when it was checked last.
    #[serde(default)]
    pub status: String,
    /// Whether the credentials worked then.
    #[serde(default)]
    pub healthy: bool,
    /// When that was, in Unix seconds.
    #[serde(default)]
    pub checked_at: Option<u64>,
}

/// The accounts, in one file.
#[derive(Debug, Clone)]
pub struct Registry {
    path: PathBuf,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    accounts: Vec<Account>,
    /// The ones of version 2.0 were taken over already.
    imported: bool,
}

impl Registry {
    /// The accounts kept in the file at `path`, created on the first change.
    #[must_use]
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    /// The accounts, by connector and name.
    pub fn accounts(&self) -> std::io::Result<Vec<Account>> {
        let mut accounts = self.read()?.accounts;
        accounts.sort_by_cached_key(|a| (a.connector.clone(), a.name.to_lowercase()));
        Ok(accounts)
    }

    /// Takes the accounts over from the state file of version 2.0, once. Their
    /// credentials are where they were.
    pub fn import(&self, old: &Path) -> std::io::Result<()> {
        let mut saved = self.read()?;
        if saved.imported {
            return Ok(());
        }
        for account in read_old(old).unwrap_or_default() {
            if !saved.accounts.iter().any(|a| a.id == account.id) {
                saved.accounts.push(account);
            }
        }
        saved.imported = true;
        self.write(&saved)
    }

    /// Adds an account, or replaces the one with its id.
    pub(crate) fn put(&self, account: &Account) -> std::io::Result<()> {
        let mut saved = self.read()?;
        match saved.accounts.iter_mut().find(|a| a.id == account.id) {
            Some(known) => known.clone_from(account),
            None => saved.accounts.push(account.clone()),
        }
        self.write(&saved)
    }

    /// Takes an account off the list.
    pub(crate) fn remove(&self, id: &str) -> std::io::Result<()> {
        let mut saved = self.read()?;
        saved.accounts.retain(|a| a.id != id);
        self.write(&saved)
    }

    fn read(&self) -> std::io::Result<Saved> {
        match std::fs::read(&self.path) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Saved::default()),
            Err(e) => Err(e),
        }
    }

    fn write(&self, saved: &Saved) -> std::io::Result<()> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let partial = self.path.with_extension("partial");
        std::fs::write(&partial, serde_json::to_vec_pretty(saved)?)?;
        std::fs::rename(&partial, &self.path)
    }
}

/// The accounts in the state file of version 2.0. The time of their last check
/// is not taken over: they are checked again when they are looked at.
fn read_old(file: &Path) -> Option<Vec<Account>> {
    let state: Value = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    let accounts = state.get("connectors")?.as_array()?;
    Some(
        accounts
            .iter()
            .filter_map(|a| {
                let text = |name: &str| a.get(name).and_then(Value::as_str).map(str::to_owned);
                let id = text("id").filter(|id| is_id(id))?;
                Some(Account {
                    id,
                    connector: text("connector")?,
                    name: text("name")?,
                    status: text("status").unwrap_or_default(),
                    healthy: a.get("healthy").and_then(Value::as_bool).unwrap_or(false),
                    checked_at: None,
                })
            })
            .collect(),
    )
}

/// The id names a secret, so nothing else may stand there.
fn is_id(text: &str) -> bool {
    text.len() == 16 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn account(id: &str, connector: &str, name: &str) -> Account {
        Account {
            id: id.to_owned(),
            connector: connector.to_owned(),
            name: name.to_owned(),
            status: "ok".to_owned(),
            healthy: true,
            checked_at: Some(1),
        }
    }

    #[test]
    fn accounts_are_kept_in_order_and_replaced_by_id() {
        let dir = tempfile::tempdir().unwrap();
        let registry = Registry::new(dir.path().join("areas/connectors.json"));
        assert!(registry.accounts().unwrap().is_empty());
        for a in [
            account("1", "hetzner", "b"),
            account("2", "hetzner", "A"),
            account("3", "aws", "z"),
        ] {
            registry.put(&a).unwrap();
        }
        registry.put(&account("1", "hetzner", "c")).unwrap();
        registry.remove("3").unwrap();
        let names: Vec<_> = registry
            .accounts()
            .unwrap()
            .into_iter()
            .map(|a| a.name)
            .collect();
        assert_eq!(names, ["A", "c"]);
    }

    #[test]
    fn the_accounts_of_the_old_version_are_taken_over_once() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("cipi-desktop.json");
        std::fs::write(
            &old,
            r#"{"connectors":[
                {"id":"0123456789abcdef","connector":"cloudflare","name":"Acme","status":"ok","healthy":true,"checked_at":"2026-01-01T00:00:00Z"},
                {"id":"../../etc","connector":"aws","name":"No"},
                {"connector":"aws"}
            ]}"#,
        )
        .unwrap();
        let registry = Registry::new(dir.path().join("connectors.json"));
        registry.import(&old).unwrap();
        let accounts = registry.accounts().unwrap();
        assert_eq!(accounts.len(), 1);
        assert_eq!(accounts.first().unwrap().name, "Acme");
        registry.remove("0123456789abcdef").unwrap();
        registry.import(&old).unwrap();
        assert!(registry.accounts().unwrap().is_empty());
    }
}
