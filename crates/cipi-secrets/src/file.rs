use std::collections::BTreeMap;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use crate::{check, SecretError, SecretStore, StoreKind};

type Secrets = BTreeMap<String, BTreeMap<String, String>>;

/// Secrets in one JSON file that only its owner can read. The last resort, for
/// a Linux session without a Secret Service: as safe as an SSH key without a
/// passphrase, and no safer.
#[derive(Debug)]
pub struct FileStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl FileStore {
    /// A store in the file at `path`, created on the first write.
    #[must_use]
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    fn read(&self) -> Result<Secrets, SecretError> {
        match std::fs::read(&self.path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|e| std::io::Error::new(ErrorKind::InvalidData, e).into()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(Secrets::new()),
            Err(e) => Err(e.into()),
        }
    }

    fn write(&self, secrets: &Secrets) -> Result<(), SecretError> {
        let bytes = serde_json::to_vec_pretty(secrets)
            .map_err(|e| std::io::Error::new(ErrorKind::InvalidData, e))?;
        write_private(&self.path, &bytes)?;
        Ok(())
    }
}

/// Replaces `path` through a sibling file created with mode 0600, so a crash
/// leaves the old contents and the new ones are never readable by others.
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let partial = path.with_extension("partial");
    match std::fs::remove_file(&partial) {
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(&partial)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    std::fs::rename(&partial, path)
}

impl SecretStore for FileStore {
    fn get(&self, service: &str, account: &str) -> Result<Option<String>, SecretError> {
        check(service, account, None)?;
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        Ok(self
            .read()?
            .get(service)
            .and_then(|accounts| accounts.get(account))
            .cloned())
    }

    fn set(&self, service: &str, account: &str, secret: &str) -> Result<(), SecretError> {
        check(service, account, Some(secret))?;
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        let mut secrets = self.read()?;
        secrets
            .entry(service.to_owned())
            .or_default()
            .insert(account.to_owned(), secret.to_owned());
        self.write(&secrets)
    }

    fn delete(&self, service: &str, account: &str) -> Result<(), SecretError> {
        check(service, account, None)?;
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        let mut secrets = self.read()?;
        let removed = secrets
            .get_mut(service)
            .and_then(|accounts| accounts.remove(account));
        if removed.is_some() {
            self.write(&secrets)?;
        }
        Ok(())
    }

    fn kind(&self) -> StoreKind {
        StoreKind::File
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn keeps_replaces_and_forgets_across_instances() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested/secrets.json");
        let store = FileStore::new(path.clone());
        assert_eq!(store.get("sh.cipi.cli", "web").unwrap(), None);
        store.delete("sh.cipi.cli", "web").unwrap();
        store.set("sh.cipi.cli", "web", "1|one").unwrap();
        store.set("sh.cipi.cli", "web", "2|two").unwrap();
        store.set("sh.cipi.desktop", "web", "other").unwrap();

        let again = FileStore::new(path);
        assert_eq!(
            again.get("sh.cipi.cli", "web").unwrap().as_deref(),
            Some("2|two")
        );
        again.delete("sh.cipi.cli", "web").unwrap();
        assert_eq!(again.get("sh.cipi.cli", "web").unwrap(), None);
        assert_eq!(
            again.get("sh.cipi.desktop", "web").unwrap().as_deref(),
            Some("other")
        );
    }

    #[cfg(unix)]
    #[test]
    fn only_the_owner_can_read_the_file() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("secrets.json");
        FileStore::new(path.clone()).set("a", "b", "c").unwrap();
        let mode = std::fs::metadata(path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    #[test]
    fn a_damaged_file_is_an_error_not_an_empty_store() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("secrets.json");
        std::fs::write(&path, "{ not json").unwrap();
        let store = FileStore::new(path.clone());
        assert!(store.get("a", "b").is_err());
        assert!(store.set("a", "b", "c").is_err());
        assert_eq!(std::fs::read_to_string(path).unwrap(), "{ not json");
    }
}
