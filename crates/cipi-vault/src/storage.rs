use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

/// Where the sealed vault is kept.
pub trait Storage: Send {
    /// The sealed bytes, or `None` before the first save.
    fn load(&self) -> std::io::Result<Option<Vec<u8>>>;
    /// Replaces them. After an error the old ones are still there.
    fn save(&mut self, bytes: &[u8]) -> std::io::Result<()>;
    /// Puts the current ones aside and starts over, for a vault nobody can
    /// open any more. Returns where they went.
    fn set_aside(&mut self, now: u64) -> std::io::Result<Option<PathBuf>>;
}

/// The vault in a file only its owner can read, with the version before the
/// last save beside it (`.previous`).
#[derive(Debug, Clone)]
pub struct FileStorage(PathBuf);

impl FileStorage {
    /// The file at `path`.
    #[must_use]
    pub fn new(path: PathBuf) -> Self {
        Self(path)
    }

    fn sibling(&self, extension: &str) -> PathBuf {
        let mut name = self.0.as_os_str().to_owned();
        name.push(extension);
        PathBuf::from(name)
    }
}

fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

/// Writes a file only its owner can read, for an export: whole or not at all,
/// and without passing through a file others could open.
pub fn save_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut partial = path.as_os_str().to_owned();
    partial.push(".partial");
    let partial = PathBuf::from(partial);
    write_private(&partial, bytes)?;
    std::fs::rename(partial, path)
}

impl Storage for FileStorage {
    fn load(&self) -> std::io::Result<Option<Vec<u8>>> {
        match std::fs::read(&self.0) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn save(&mut self, bytes: &[u8]) -> std::io::Result<()> {
        if let Some(dir) = self.0.parent() {
            std::fs::create_dir_all(dir)?;
        }
        if let Some(current) = self.load()? {
            write_private(&self.sibling(".previous"), &current)?;
        }
        save_private(&self.0, bytes)
    }

    fn set_aside(&mut self, now: u64) -> std::io::Result<Option<PathBuf>> {
        let aside = self.sibling(&format!(".locked-{now}"));
        match std::fs::rename(&self.0, &aside) {
            Ok(()) => Ok(Some(aside)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }
}

/// The vault in memory, for tests.
#[derive(Debug, Clone, Default)]
pub struct MemoryStorage {
    bytes: std::sync::Arc<std::sync::Mutex<Option<Vec<u8>>>>,
    /// Makes every save fail, as a full disk would.
    pub broken: bool,
}

impl MemoryStorage {
    fn guard(&self) -> std::sync::MutexGuard<'_, Option<Vec<u8>>> {
        self.bytes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

impl Storage for MemoryStorage {
    fn load(&self) -> std::io::Result<Option<Vec<u8>>> {
        Ok(self.guard().clone())
    }

    fn save(&mut self, bytes: &[u8]) -> std::io::Result<()> {
        if self.broken {
            return Err(std::io::Error::other("disk full"));
        }
        *self.guard() = Some(bytes.to_vec());
        Ok(())
    }

    fn set_aside(&mut self, _now: u64) -> std::io::Result<Option<PathBuf>> {
        Ok(self.guard().take().map(|_| PathBuf::from("aside")))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_version_before_the_last_save() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("deep/vault.json");
        let mut storage = FileStorage::new(path.clone());
        assert_eq!(storage.load().unwrap(), None);
        storage.save(b"one").unwrap();
        storage.save(b"two").unwrap();
        assert_eq!(storage.load().unwrap().unwrap(), b"two");
        assert_eq!(std::fs::read(storage.sibling(".previous")).unwrap(), b"one");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(&path), 0o600);
            assert_eq!(mode(&storage.sibling(".previous")), 0o600);
        }
        let aside = storage.set_aside(7).unwrap().unwrap();
        assert_eq!(std::fs::read(aside).unwrap(), b"two");
        assert_eq!(storage.load().unwrap(), None);
        assert_eq!(storage.set_aside(8).unwrap(), None);
    }
}
