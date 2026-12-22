use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use crate::error::{ErrorKind as Kind, RemoteError};

/// The contents of `path`, or `None` when there is no such file.
pub(crate) fn read(path: &Path) -> Result<Option<Vec<u8>>, RemoteError> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(trouble(path, &e.to_string())),
    }
}

/// Replaces `path` through a sibling only its owner can read, so a crash
/// leaves the old contents and other users never see the new ones.
pub(crate) fn write_private(path: &Path, bytes: &[u8]) -> Result<(), RemoteError> {
    let write = || -> std::io::Result<()> {
        if let Some(dir) = path.parent().filter(|dir| !dir.exists()) {
            let mut builder = std::fs::DirBuilder::new();
            builder.recursive(true);
            #[cfg(unix)]
            std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
            builder.create(dir)?;
        }
        let partial = sibling(path, ".partial");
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
        std::fs::rename(partial, path)
    };
    write().map_err(|e| trouble(path, &e.to_string()))
}

pub(crate) fn sibling(path: &Path, extension: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(extension);
    PathBuf::from(name)
}

pub(crate) fn trouble(path: &Path, reason: &str) -> RemoteError {
    RemoteError::new(Kind::Local, format!("{}: {reason}", path.display()))
}
