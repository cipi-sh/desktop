use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::Incoming;
use crate::crypto::{self, KdfParams, Key, Sealed, Wrapped};
use crate::error::VaultError;
use crate::model::VaultData;
use crate::vault::MIN_PASSWORD;

const FORMAT: &str = "cipi-backup";
const VERSION: u32 = 1;
const CONTEXT: &[u8] = b"cipi-vault backup v1";

/// A backup file: a key wrapped by its own passphrase, and the contents
/// sealed with that key. It says nothing else about what is inside.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Backup {
    format: String,
    version: u32,
    /// When it was made, Unix seconds.
    pub(super) created_at: u64,
    key: Wrapped,
    contents: Sealed,
}

/// Encrypts contents into a backup file with a passphrase of its own, so it
/// opens on any computer and whatever the vault's own lock is.
pub fn seal_backup(
    data: &VaultData,
    passphrase: &str,
    kdf: KdfParams,
    now: u64,
) -> Result<Vec<u8>, VaultError> {
    if passphrase.chars().count() < MIN_PASSWORD {
        return Err(VaultError::Invalid(format!(
            "Use a passphrase of at least {MIN_PASSWORD} characters."
        )));
    }
    let plain =
        Zeroizing::new(serde_json::to_vec(data).map_err(|e| VaultError::Format(e.to_string()))?);
    let key = Key::random();
    let backup = Backup {
        format: FORMAT.to_owned(),
        version: VERSION,
        created_at: now,
        key: crypto::wrap(&key, passphrase, kdf)?,
        contents: crypto::seal(&key, &plain, CONTEXT)?,
    };
    serde_json::to_vec_pretty(&backup).map_err(|e| VaultError::Format(e.to_string()))
}

/// Reads the outside of a backup from parsed JSON.
pub(super) fn read_backup(json: serde_json::Value) -> Result<Backup, VaultError> {
    let version = json.get("version").and_then(serde_json::Value::as_u64);
    if version > Some(u64::from(VERSION)) {
        return Err(VaultError::Invalid(
            "This backup was made by a newer version of Cipi. Update the app to open it."
                .to_owned(),
        ));
    }
    serde_json::from_value(json)
        .map_err(|_| VaultError::Invalid("This backup is damaged and cannot be read.".to_owned()))
}

pub(super) fn is_backup(json: &serde_json::Value) -> bool {
    json.get("format").and_then(serde_json::Value::as_str) == Some(FORMAT)
}

impl Backup {
    /// Decrypts the contents.
    pub(super) fn open(&self, passphrase: &str) -> Result<Incoming, VaultError> {
        let key = crypto::unwrap(&self.key, passphrase).map_err(|e| match e {
            VaultError::WrongPassword => {
                VaultError::Invalid("That passphrase does not open this backup.".to_owned())
            }
            other => other,
        })?;
        let plain = crypto::open(&key, &self.contents, CONTEXT)?;
        let data = serde_json::from_slice(&plain).map_err(|_| {
            VaultError::Invalid("This backup is damaged and cannot be read.".to_owned())
        })?;
        Ok(Incoming {
            data,
            left_out: Vec::new(),
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
pub(super) mod tests {
    use super::*;
    use crate::model::{Item, ItemData, Login, Secret};

    pub(in crate::transfer) const CHEAP: KdfParams = KdfParams {
        memory_kib: 64,
        passes: 1,
        lanes: 1,
    };

    pub(in crate::transfer) fn sample() -> VaultData {
        VaultData {
            items: vec![Item {
                id: "a".repeat(32),
                project_id: None,
                folder: String::new(),
                name: "Mail".into(),
                favorite: true,
                tags: vec!["x".into()],
                notes: Secret::default(),
                created_at: 1,
                updated_at: 2,
                last_used_at: Some(3),
                trashed_at: None,
                data: ItemData::Login(Login {
                    username: "jo".into(),
                    password: "hunter2".into(),
                    ..Login::default()
                }),
            }],
            ..VaultData::default()
        }
    }

    #[test]
    fn a_backup_opens_with_its_passphrase_only() {
        let bytes = seal_backup(&sample(), "correct horse", CHEAP, 7).unwrap();
        let text = String::from_utf8(bytes.clone()).unwrap();
        assert!(!text.contains("Mail") && !text.contains("hunter2"));
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert!(is_backup(&json));
        let backup = read_backup(json).unwrap();
        assert_eq!(backup.created_at, 7);
        assert_eq!(backup.open("correct horse").unwrap().data, sample());
        let wrong = backup.open("battery staple").unwrap_err().to_string();
        assert!(wrong.contains("does not open"), "{wrong}");
    }

    #[test]
    fn a_short_passphrase_is_refused() {
        assert!(seal_backup(&sample(), "short", CHEAP, 7).is_err());
    }

    #[test]
    fn the_vault_file_is_no_backup_and_a_backup_is_no_vault_file() {
        let bytes = seal_backup(&sample(), "correct horse", CHEAP, 7).unwrap();
        let mut json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        if let Some(version) = json.get_mut("version") {
            *version = 9.into();
        }
        assert!(read_backup(json).unwrap_err().to_string().contains("newer"));
        assert!(!is_backup(&serde_json::json!({"format": "cipi-vault"})));
    }
}
