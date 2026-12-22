//! Where Cipi keeps secrets: API tokens of remote servers and the key of the
//! vault.
//!
//! A secret is one printable line of text under a `(service, account)` pair.
//! [`system`] picks the store of the machine: the login Keychain on macOS, the
//! Secret Service on Linux, and a private file where neither answers.
//!
//! The names are shared with `cipi-cli`, which keeps each server's token under
//! the service `sh.cipi.cli`, so a server added in either is known to both.

mod error;
mod file;
#[cfg(target_os = "macos")]
mod keychain;
mod memory;
#[cfg(target_os = "linux")]
mod secret_service;

use std::path::Path;
use std::sync::Arc;

pub use error::SecretError;
pub use file::FileStore;
#[cfg(target_os = "macos")]
pub use keychain::KeychainStore;
pub use memory::MemoryStore;
#[cfg(target_os = "linux")]
pub use secret_service::SecretServiceStore;

/// The service `cipi-cli` keeps server tokens under; the account is the
/// server's name.
pub const CLI_SERVICE: &str = "sh.cipi.cli";

/// The service of the desktop app's own secrets.
pub const DESKTOP_SERVICE: &str = "sh.cipi.desktop";

/// The kind of store secrets are in, for the UI to say so.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoreKind {
    /// The macOS login Keychain.
    Keychain,
    /// GNOME Keyring, `KWallet` or another Secret Service.
    SecretService,
    /// A file only this user can read.
    File,
    /// Nothing outlives the process (tests).
    Memory,
}

/// Reads and writes secrets. Every call may block on the system (macOS can ask
/// the user to allow it), so call it off the async runtime.
pub trait SecretStore: Send + Sync {
    /// The secret, or `None` when there is none.
    fn get(&self, service: &str, account: &str) -> Result<Option<String>, SecretError>;

    /// Creates or replaces the secret.
    fn set(&self, service: &str, account: &str, secret: &str) -> Result<(), SecretError>;

    /// Removes the secret. One that is not there is not an error.
    fn delete(&self, service: &str, account: &str) -> Result<(), SecretError>;

    /// What this store is.
    fn kind(&self) -> StoreKind;
}

/// The store of this machine. `fallback` is the file used where the system has
/// no secret store that answers (a headless Linux, a minimal desktop).
#[must_use]
pub fn system(fallback: &Path) -> Arc<dyn SecretStore> {
    #[cfg(target_os = "macos")]
    {
        let _ = fallback;
        Arc::new(KeychainStore)
    }
    #[cfg(target_os = "linux")]
    {
        match SecretServiceStore::connect() {
            Ok(store) => Arc::new(store),
            Err(error) => {
                tracing::warn!(%error, "no Secret Service, keeping secrets in a private file");
                Arc::new(FileStore::new(fallback.to_path_buf()))
            }
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        Arc::new(FileStore::new(fallback.to_path_buf()))
    }
}

/// Rejects names and secrets no store could give back as they were.
fn check(service: &str, account: &str, secret: Option<&str>) -> Result<(), SecretError> {
    let safe = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    };
    if !safe(service) || !safe(account) {
        return Err(SecretError::InvalidName {
            service: service.to_owned(),
            account: account.to_owned(),
        });
    }
    if secret.is_some_and(|s| s.is_empty() || s.chars().any(char::is_control)) {
        return Err(SecretError::NotOneLine);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn check_accepts_names_and_one_line_secrets() {
        for (service, account, secret, ok) in [
            ("sh.cipi.cli", "web-1", Some("1|abc"), true),
            ("sh.cipi.cli", "web_1.prod", None, true),
            ("sh.cipi.cli", "web 1", None, false),
            ("sh.cipi.cli", "-s;rm", None, false),
            ("", "web", None, false),
            ("sh.cipi.cli", "", None, false),
            ("sh.cipi.cli", "web", Some("two\nlines"), false),
            ("sh.cipi.cli", "web", Some(""), false),
        ] {
            assert_eq!(
                check(service, account, secret).is_ok(),
                ok,
                "{service} {account} {secret:?}"
            );
        }
    }
}
