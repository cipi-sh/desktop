//! The browsers the user let in. Each holds a key of its own; here there is
//! only what it takes to recognise it.

use std::io;
use std::path::{Path, PathBuf};

use rand::{Rng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

/// A browser that may ask for passwords.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pair {
    /// Its id, which is not secret.
    pub id: String,
    /// `Chrome`, `Firefox`…
    pub name: String,
    /// The SHA-256 of its key.
    key: String,
    /// When it was let in, Unix seconds.
    pub since: u64,
    /// When it last asked, Unix seconds.
    #[serde(default)]
    pub used: u64,
}

/// What is kept of the connection, in a file only this user reads.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Kept {
    /// Whether the browsers may ask at all.
    pub on: bool,
    /// Those let in.
    pub pairs: Vec<Pair>,
}

fn random(bytes: usize) -> String {
    let mut out = vec![0_u8; bytes];
    rand::rngs::OsRng.fill_bytes(&mut out);
    hex::encode(out)
}

fn fingerprint(key: &str) -> String {
    hex::encode(Sha256::digest(key.as_bytes()))
}

/// The number shown on both sides while the user decides.
#[must_use]
pub fn number() -> String {
    format!("{:04}", rand::rngs::OsRng.gen_range(0..10_000))
}

impl Kept {
    /// Reads the file; an absent or broken one is as if nobody was let in.
    #[must_use]
    pub fn read(path: &Path) -> Self {
        std::fs::read(path)
            .ok()
            .and_then(|text| serde_json::from_slice(&text).ok())
            .unwrap_or_default()
    }

    /// Writes the file in one go.
    pub fn write(&self, path: &Path) -> io::Result<()> {
        let text = serde_json::to_vec_pretty(self).map_err(io::Error::other)?;
        write_private(path, &text, 0o600)
    }

    /// Lets a browser in, and returns the key to hand it.
    pub fn admit(&mut self, name: &str, now: u64) -> String {
        let key = random(32);
        self.pairs.push(Pair {
            id: random(8),
            name: name.to_owned(),
            key: fingerprint(&key),
            since: now,
            used: now,
        });
        key
    }

    /// The browser that holds `key`.
    #[must_use]
    pub fn holder(&self, key: &str) -> Option<&Pair> {
        let asked = fingerprint(key);
        self.pairs
            .iter()
            .find(|pair| pair.key.as_bytes().ct_eq(asked.as_bytes()).into())
    }

    /// Notes that `id` asked. Returns whether it is worth writing.
    pub fn used(&mut self, id: &str, now: u64) -> bool {
        match self.pairs.iter_mut().find(|pair| pair.id == id) {
            Some(pair) if now >= pair.used + 60 => {
                pair.used = now;
                true
            }
            _ => false,
        }
    }

    /// Shuts a browser out.
    pub fn remove(&mut self, id: &str) {
        self.pairs.retain(|pair| pair.id != id);
    }
}

/// Writes a file whole or not at all, with the permissions `mode`.
pub(crate) fn write_private(path: &Path, text: &[u8], mode: u32) -> io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut beside: PathBuf = path.to_path_buf();
    beside.as_mut_os_string().push(format!(".{}", random(4)));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(mode)
        .open(&beside)?;
    let written = file.write_all(text).and_then(|()| file.sync_all());
    drop(file);
    written
        .and_then(|()| std::fs::rename(&beside, path))
        .inspect_err(|_| {
            let _ = std::fs::remove_file(&beside);
        })
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn a_browser_is_known_by_its_key_and_shut_out_again() {
        let mut kept = Kept::default();
        let key = kept.admit("Chrome", 100);
        let id = kept.holder(&key).unwrap().id.clone();
        assert_eq!(key.len(), 64);
        assert!(kept.holder("").is_none());
        assert!(kept.holder(&key.to_uppercase()).is_none());
        assert!(!serde_json::to_string(&kept).unwrap().contains(&key));
        assert!(!kept.used(&id, 130));
        assert!(kept.used(&id, 200));
        kept.remove(&id);
        assert!(kept.holder(&key).is_none());
    }

    #[test]
    fn the_file_is_of_this_user_alone() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("vault/browsers.json");
        assert_eq!(Kept::read(&path), Kept::default());
        let mut kept = Kept {
            on: true,
            ..Kept::default()
        };
        kept.admit("Firefox", 1);
        kept.write(&path).unwrap();
        kept.write(&path).unwrap();
        assert_eq!(Kept::read(&path), kept);
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(
            std::fs::read_dir(path.parent().unwrap()).unwrap().count(),
            1
        );
        std::fs::write(&path, "{").unwrap();
        assert_eq!(Kept::read(&path), Kept::default());
    }

    #[test]
    fn the_number_has_four_digits() {
        for _ in 0..50 {
            let n = number();
            assert!(n.len() == 4 && n.chars().all(|c| c.is_ascii_digit()), "{n}");
        }
    }
}
