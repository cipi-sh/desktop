use std::path::PathBuf;
use std::sync::Arc;

use cipi_secrets::{SecretStore, DESKTOP_SERVICE};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::crypto::{self, KdfParams, Key, Protection, Sealed, Wrapped};
use crate::error::VaultError;
use crate::model::VaultData;
use crate::storage::Storage;

const FORMAT: &str = "cipi-vault";
const VERSION: u32 = 1;
const CONTEXT: &[u8] = b"cipi-vault contents v1";
const KEY_ACCOUNT: &str = "vault-key";
/// The fewest characters of a master password or a backup passphrase.
pub(crate) const MIN_PASSWORD: usize = 8;

/// The file: what opens it in the clear, everything else sealed.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Envelope {
    format: String,
    version: u32,
    /// The key wrapped by the master password; absent when the key is in the
    /// system's secret store.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    password: Option<Wrapped>,
    contents: Sealed,
}

/// Why a vault is locked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LockReason {
    /// The master password is needed.
    Password,
    /// The key is no longer in the system's secret store (a new computer, a
    /// restored disk): only a backup brings the contents back.
    KeyMissing,
    /// The file is damaged or its key does not fit.
    Damaged,
    /// The file was written by a newer Cipi: update the app.
    Newer,
}

/// The vault as the UI needs to know it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum VaultStatus {
    /// Nothing can be read yet.
    Locked {
        /// What is missing.
        reason: LockReason,
    },
    /// Open.
    Open {
        /// What opens it next time.
        protection: Protection,
    },
}

enum State {
    Locked {
        envelope: Option<Envelope>,
        reason: LockReason,
    },
    Open(Box<OpenVault>),
}

struct OpenVault {
    key: Key,
    password: Option<Wrapped>,
    data: VaultData,
}

/// The vault: its lock, its contents and the file they are in.
pub struct Vault {
    storage: Box<dyn Storage>,
    secrets: Arc<dyn SecretStore>,
    kdf: KdfParams,
    state: State,
}

impl std::fmt::Debug for Vault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Vault")
            .field("status", &self.status())
            .finish_non_exhaustive()
    }
}

fn parse(bytes: &[u8]) -> Result<Envelope, VaultError> {
    let envelope: Envelope =
        serde_json::from_slice(bytes).map_err(|e| VaultError::Format(e.to_string()))?;
    if envelope.format != FORMAT {
        return Err(VaultError::Format("it is some other file".to_owned()));
    }
    if envelope.version > VERSION {
        return Err(VaultError::Newer);
    }
    Ok(envelope)
}

fn read_contents(key: &Key, contents: &Sealed) -> Result<VaultData, VaultError> {
    let plain = crypto::open(key, contents, CONTEXT)?;
    serde_json::from_slice(&plain)
        .map_err(|e| VaultError::Format(format!("contents, line {}", e.line())))
}

/// The state a vault file starts in.
fn open_file(bytes: &[u8], secrets: &dyn SecretStore) -> Result<State, VaultError> {
    let locked = |envelope, reason| Ok(State::Locked { envelope, reason });
    let envelope = match parse(bytes) {
        Ok(envelope) => envelope,
        Err(VaultError::Newer) => return locked(None, LockReason::Newer),
        Err(_) => return locked(None, LockReason::Damaged),
    };
    if envelope.password.is_some() {
        return locked(Some(envelope), LockReason::Password);
    }
    let Some(text) = secrets
        .get(DESKTOP_SERVICE, KEY_ACCOUNT)?
        .map(Zeroizing::new)
    else {
        return locked(Some(envelope), LockReason::KeyMissing);
    };
    let opened = Key::from_text(&text).and_then(|key| {
        read_contents(&key, &envelope.contents).map(|data| OpenVault {
            key,
            password: None,
            data,
        })
    });
    match opened {
        Ok(open) => Ok(State::Open(Box::new(open))),
        Err(_) => locked(Some(envelope), LockReason::Damaged),
    }
}

impl Vault {
    /// Reads the vault. Without a file it is a new, empty and open one. With
    /// one whose key is in `secrets` it opens; otherwise it is locked, with the
    /// reason. An error is the system refusing to answer: trying again may do.
    pub fn load(
        storage: Box<dyn Storage>,
        secrets: Arc<dyn SecretStore>,
    ) -> Result<Self, VaultError> {
        let state = match storage.load()? {
            None => State::Open(Box::new(OpenVault {
                key: Key::random(),
                password: None,
                data: VaultData::default(),
            })),
            Some(bytes) => open_file(&bytes, secrets.as_ref())?,
        };
        Ok(Self {
            storage,
            secrets,
            kdf: KdfParams::default(),
            state,
        })
    }

    /// Uses `kdf` for the next master password. Tests use a cheap one.
    #[must_use]
    pub fn with_kdf(mut self, kdf: KdfParams) -> Self {
        self.kdf = kdf;
        self
    }

    /// Whether it is open, and what opens it.
    #[must_use]
    pub fn status(&self) -> VaultStatus {
        match &self.state {
            State::Locked { reason, .. } => VaultStatus::Locked { reason: *reason },
            State::Open(open) => VaultStatus::Open {
                protection: if open.password.is_some() {
                    Protection::Password
                } else {
                    Protection::System
                },
            },
        }
    }

    /// Opens a locked vault with the master password.
    pub fn unlock(&mut self, password: &str) -> Result<(), VaultError> {
        let State::Locked { envelope, .. } = &self.state else {
            return Ok(());
        };
        let Some(envelope) = envelope.clone() else {
            return Err(VaultError::Damaged);
        };
        let Some(wrapped) = envelope.password.clone() else {
            return Err(VaultError::Locked);
        };
        let key = crypto::unwrap(&wrapped, password)?;
        let data = read_contents(&key, &envelope.contents)?;
        self.state = State::Open(Box::new(OpenVault {
            key,
            password: Some(wrapped),
            data,
        }));
        Ok(())
    }

    /// Forgets the contents and the key until the master password is given.
    /// Without a master password there is nothing to ask for, so it stays open.
    pub fn lock(&mut self) -> Result<(), VaultError> {
        let State::Open(open) = &self.state else {
            return Ok(());
        };
        if open.password.is_none() {
            return Ok(());
        }
        if let Some(bytes) = self.storage.load()? {
            self.state = State::Locked {
                envelope: Some(parse(&bytes)?),
                reason: LockReason::Password,
            };
        }
        Ok(())
    }

    /// The contents.
    pub fn data(&self) -> Result<&VaultData, VaultError> {
        match &self.state {
            State::Open(open) => Ok(&open.data),
            State::Locked { .. } => Err(VaultError::Locked),
        }
    }

    /// Changes the contents. The change is made on a copy that replaces the
    /// contents only once it is on disk, so an error changes nothing.
    pub fn update<T>(
        &mut self,
        change: impl FnOnce(&mut VaultData) -> Result<T, VaultError>,
    ) -> Result<T, VaultError> {
        let State::Open(open) = &self.state else {
            return Err(VaultError::Locked);
        };
        let mut data = open.data.clone();
        let out = change(&mut data)?;
        let (key, password) = (open.key.clone(), open.password.clone());
        self.save(key, password, data)?;
        Ok(out)
    }

    /// Protects the vault with a master password, or with `None` puts the key
    /// back in the system's secret store. The contents get a new key, so an
    /// old copy of the file or of the key opens nothing written from now on.
    pub fn set_password(&mut self, password: Option<&str>) -> Result<(), VaultError> {
        let State::Open(open) = &self.state else {
            return Err(VaultError::Locked);
        };
        if password.is_some_and(|p| p.chars().count() < MIN_PASSWORD) {
            return Err(VaultError::WeakPassword { min: MIN_PASSWORD });
        }
        let data = open.data.clone();
        let key = Key::random();
        let wrapped = password
            .map(|p| crypto::wrap(&key, p, self.kdf))
            .transpose()?;
        let protected = wrapped.is_some();
        self.save(key, wrapped, data)?;
        if protected {
            self.secrets.delete(DESKTOP_SERVICE, KEY_ACCOUNT)?;
        }
        Ok(())
    }

    /// Whether `password` is the master password, to confirm an export.
    pub fn check_password(&self, password: &str) -> Result<(), VaultError> {
        match &self.state {
            State::Open(open) => match &open.password {
                Some(wrapped) => crypto::unwrap(wrapped, password).map(|_| ()),
                None => Ok(()),
            },
            State::Locked { .. } => Err(VaultError::Locked),
        }
    }

    /// Starts over with an empty vault, for one nobody can open. The old file
    /// is kept beside it; the path says where.
    pub fn start_over(&mut self, now: u64) -> Result<Option<PathBuf>, VaultError> {
        let aside = self.storage.set_aside(now)?;
        self.state = State::Open(Box::new(OpenVault {
            key: Key::random(),
            password: None,
            data: VaultData::default(),
        }));
        Ok(aside)
    }

    /// Seals and writes. A key for the secret store goes there first: a file
    /// without its key could never be opened again, while a key without its
    /// file is only a leftover. If the write then fails the old key goes back.
    fn save(
        &mut self,
        key: Key,
        password: Option<Wrapped>,
        data: VaultData,
    ) -> Result<(), VaultError> {
        let plain = Zeroizing::new(
            serde_json::to_vec(&data).map_err(|e| VaultError::Format(e.to_string()))?,
        );
        let envelope = Envelope {
            format: FORMAT.to_owned(),
            version: VERSION,
            password: password.clone(),
            contents: crypto::seal(&key, &plain, CONTEXT)?,
        };
        let bytes =
            serde_json::to_vec_pretty(&envelope).map_err(|e| VaultError::Format(e.to_string()))?;
        let mut before = None;
        let text = key.to_text();
        if password.is_none() {
            before = self
                .secrets
                .get(DESKTOP_SERVICE, KEY_ACCOUNT)?
                .map(Zeroizing::new);
            if before.as_deref().map(String::as_str) != Some(text.as_str()) {
                self.secrets.set(DESKTOP_SERVICE, KEY_ACCOUNT, &text)?;
            }
        }
        if let Err(error) = self.storage.save(&bytes) {
            if let Some(old) = before {
                self.secrets.set(DESKTOP_SERVICE, KEY_ACCOUNT, &old)?;
            }
            return Err(error.into());
        }
        self.state = State::Open(Box::new(OpenVault {
            key,
            password,
            data,
        }));
        Ok(())
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use cipi_secrets::MemoryStore;

    use super::*;
    use crate::model::{KnownHost, Snippet};
    use crate::storage::MemoryStorage;

    const CHEAP: KdfParams = KdfParams {
        memory_kib: 64,
        passes: 1,
        lanes: 1,
    };

    fn snippet(name: &str) -> Snippet {
        Snippet {
            id: name.to_owned(),
            connection_id: None,
            name: name.to_owned(),
            command: "uptime".to_owned(),
            updated_at: 1,
        }
    }

    fn add(vault: &mut Vault, name: &str) -> Result<(), VaultError> {
        vault.update(|data| {
            data.snippets.push(snippet(name));
            Ok(())
        })
    }

    fn setup() -> (MemoryStorage, Arc<MemoryStore>) {
        (MemoryStorage::default(), Arc::new(MemoryStore::default()))
    }

    fn load(storage: &MemoryStorage, secrets: &Arc<MemoryStore>) -> Vault {
        Vault::load(
            Box::new(storage.clone()),
            Arc::clone(secrets) as Arc<dyn SecretStore>,
        )
        .unwrap()
        .with_kdf(CHEAP)
    }

    fn sealed_text(storage: &MemoryStorage) -> String {
        String::from_utf8(storage.load().unwrap().unwrap()).unwrap()
    }

    #[test]
    fn a_new_vault_is_open_and_writes_nothing_until_used() {
        let (storage, secrets) = setup();
        let vault = load(&storage, &secrets);
        assert_eq!(
            vault.status(),
            VaultStatus::Open {
                protection: Protection::System
            }
        );
        assert_eq!(storage.load().unwrap(), None);
        assert_eq!(secrets.get(DESKTOP_SERVICE, KEY_ACCOUNT).unwrap(), None);
    }

    #[test]
    fn contents_come_back_and_are_not_readable_on_disk() {
        let (storage, secrets) = setup();
        add(&mut load(&storage, &secrets), "restart-php").unwrap();
        assert!(!sealed_text(&storage).contains("restart-php"));
        let again = load(&storage, &secrets);
        assert_eq!(again.data().unwrap().snippets, vec![snippet("restart-php")]);
    }

    #[test]
    fn a_master_password_locks_and_unlocks() {
        let (storage, secrets) = setup();
        let mut vault = load(&storage, &secrets);
        add(&mut vault, "one").unwrap();
        assert!(matches!(
            vault.set_password(Some("short")),
            Err(VaultError::WeakPassword { .. })
        ));
        vault.set_password(Some("correct horse")).unwrap();
        assert_eq!(secrets.get(DESKTOP_SERVICE, KEY_ACCOUNT).unwrap(), None);
        vault.check_password("correct horse").unwrap();
        assert!(vault.check_password("nope nope").is_err());

        let mut again = load(&storage, &secrets);
        assert_eq!(
            again.status(),
            VaultStatus::Locked {
                reason: LockReason::Password
            }
        );
        assert!(matches!(again.data(), Err(VaultError::Locked)));
        assert!(matches!(add(&mut again, "two"), Err(VaultError::Locked)));
        assert!(matches!(
            again.unlock("battery staple"),
            Err(VaultError::WrongPassword)
        ));
        again.unlock("correct horse").unwrap();
        add(&mut again, "two").unwrap();
        again.lock().unwrap();
        assert!(again.data().is_err());
        again.unlock("correct horse").unwrap();
        assert_eq!(again.data().unwrap().snippets.len(), 2);

        again.set_password(None).unwrap();
        assert_eq!(load(&storage, &secrets).data().unwrap().snippets.len(), 2);
    }

    #[test]
    fn a_new_password_changes_the_key_of_the_contents() {
        let (storage, secrets) = setup();
        let mut vault = load(&storage, &secrets);
        add(&mut vault, "one").unwrap();
        let old = secrets.get(DESKTOP_SERVICE, KEY_ACCOUNT).unwrap().unwrap();
        vault.set_password(Some("correct horse")).unwrap();
        let envelope = parse(&storage.load().unwrap().unwrap()).unwrap();
        assert!(read_contents(&Key::from_text(&old).unwrap(), &envelope.contents).is_err());
    }

    #[test]
    fn a_vault_without_its_key_says_so_and_can_start_over() {
        let (storage, secrets) = setup();
        add(&mut load(&storage, &secrets), "one").unwrap();
        secrets.delete(DESKTOP_SERVICE, KEY_ACCOUNT).unwrap();
        let mut vault = load(&storage, &secrets);
        assert_eq!(
            vault.status(),
            VaultStatus::Locked {
                reason: LockReason::KeyMissing
            }
        );
        assert!(vault.unlock("anything").is_err());
        assert!(vault.start_over(1).unwrap().is_some());
        add(&mut vault, "two").unwrap();
        assert_eq!(
            load(&storage, &secrets).data().unwrap().snippets,
            vec![snippet("two")]
        );
    }

    #[test]
    fn a_failed_change_or_save_changes_nothing() {
        let (storage, secrets) = setup();
        add(&mut load(&storage, &secrets), "one").unwrap();
        let mut full = storage.clone();
        full.broken = true;
        let mut vault = load(&full, &secrets);
        assert!(matches!(add(&mut vault, "two"), Err(VaultError::Io(_))));
        assert_eq!(vault.data().unwrap().snippets.len(), 1);
        assert!(vault.set_password(None).is_err());
        assert_eq!(load(&storage, &secrets).data().unwrap().snippets.len(), 1);

        let mut vault = load(&storage, &secrets);
        let refused: Result<(), _> = vault.update(|data| {
            data.known_hosts.push(KnownHost {
                host: "h".into(),
                port: 22,
                algorithm: String::new(),
                fingerprint: String::new(),
                added_at: 0,
            });
            Err(VaultError::Invalid("no".into()))
        });
        assert!(refused.is_err());
        assert!(vault.data().unwrap().known_hosts.is_empty());
    }

    #[test]
    fn a_file_that_does_not_open_locks_the_vault_and_stays_until_the_user_starts_over() {
        for (bytes, reason) in [
            (&b"hello"[..], LockReason::Damaged),
            (
                br#"{"format":"other","version":1,"contents":{"nonce":"","data":""}}"#,
                LockReason::Damaged,
            ),
            (
                br#"{"format":"cipi-vault","version":99,"contents":{"nonce":"","data":""}}"#,
                LockReason::Newer,
            ),
        ] {
            let (mut storage, secrets) = setup();
            storage.save(bytes).unwrap();
            let mut vault = load(&storage, &secrets);
            assert_eq!(vault.status(), VaultStatus::Locked { reason });
            assert!(add(&mut vault, "one").is_err());
            assert!(vault.unlock("anything").is_err());
            assert_eq!(storage.load().unwrap().unwrap(), bytes);
        }

        let (storage, secrets) = setup();
        add(&mut load(&storage, &secrets), "one").unwrap();
        secrets
            .set(DESKTOP_SERVICE, KEY_ACCOUNT, &Key::random().to_text())
            .unwrap();
        let vault = load(&storage, &secrets);
        assert_eq!(
            vault.status(),
            VaultStatus::Locked {
                reason: LockReason::Damaged
            }
        );
    }
}
