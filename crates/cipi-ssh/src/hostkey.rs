use russh::keys::{HashAlg, PublicKey};
use serde::{Deserialize, Serialize};

/// The key a server shows, as the user should see it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostKey {
    /// The host.
    pub host: String,
    /// The port.
    pub port: u16,
    /// The key's type, e.g. `ssh-ed25519`.
    pub algorithm: String,
    /// Its SHA-256 fingerprint, `SHA256:…`.
    pub fingerprint: String,
}

impl HostKey {
    pub(crate) fn new(host: &str, port: u16, key: &PublicKey) -> Self {
        Self {
            host: host.to_owned(),
            port,
            algorithm: key.algorithm().to_string(),
            fingerprint: key.fingerprint(HashAlg::Sha256).to_string(),
        }
    }
}

/// Where an accepted key was found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum KeySource {
    /// Accepted in Cipi.
    Cipi,
    /// A line of OpenSSH's `known_hosts`.
    KnownHosts {
        /// The file.
        path: String,
        /// The line, from 1.
        line: usize,
    },
}

/// A key accepted earlier.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KnownKey {
    /// The key's type.
    pub algorithm: String,
    /// Its SHA-256 fingerprint.
    pub fingerprint: String,
    /// Whether it was marked as never to be trusted again.
    pub revoked: bool,
    /// Where it was found.
    pub source: KeySource,
}

/// The host keys the user trusts.
pub trait HostKeys: Send + Sync {
    /// Every key on record for a host, the most telling source only.
    fn known(&self, host: &str, port: u16) -> Vec<KnownKey>;
}

/// No key at all: every host is new.
#[derive(Debug, Clone, Copy, Default)]
pub struct NoHostKeys;

impl HostKeys for NoHostKeys {
    fn known(&self, _: &str, _: u16) -> Vec<KnownKey> {
        Vec::new()
    }
}

/// The first of several that knows the host, so a key accepted in Cipi wins
/// over an old line of `known_hosts`.
impl HostKeys for Vec<Box<dyn HostKeys>> {
    fn known(&self, host: &str, port: u16) -> Vec<KnownKey> {
        self.iter()
            .map(|keys| keys.known(host, port))
            .find(|known| !known.is_empty())
            .unwrap_or_default()
    }
}

/// What to make of the key a host shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    /// It is the one on record.
    Trusted(KnownKey),
    /// The host is new.
    Unknown,
    /// There is another key on record.
    Changed(KnownKey),
    /// The key is on record as revoked.
    Revoked,
}

/// Compares the key a host shows with those on record. A key of another type
/// than the ones on record counts as changed: the connection asks for the
/// known types first, so an honest server shows one of them.
#[must_use]
pub fn judge(presented: &HostKey, known: &[KnownKey]) -> Verdict {
    let same = |k: &&KnownKey| k.fingerprint == presented.fingerprint;
    if known.iter().filter(same).any(|k| k.revoked) {
        return Verdict::Revoked;
    }
    if let Some(key) = known.iter().find(same) {
        return Verdict::Trusted(key.clone());
    }
    let valid = || known.iter().filter(|k| !k.revoked);
    valid()
        .find(|k| k.algorithm == presented.algorithm)
        .or_else(|| valid().next())
        .map_or(Verdict::Unknown, |k| Verdict::Changed(k.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known(algorithm: &str, fingerprint: &str, revoked: bool) -> KnownKey {
        KnownKey {
            algorithm: algorithm.to_owned(),
            fingerprint: fingerprint.to_owned(),
            revoked,
            source: KeySource::Cipi,
        }
    }

    fn shown(algorithm: &str, fingerprint: &str) -> HostKey {
        HostKey {
            host: "web".to_owned(),
            port: 22,
            algorithm: algorithm.to_owned(),
            fingerprint: fingerprint.to_owned(),
        }
    }

    #[test]
    fn a_host_with_nothing_on_record_is_unknown() {
        assert_eq!(judge(&shown("ssh-ed25519", "a"), &[]), Verdict::Unknown);
    }

    #[test]
    fn any_key_on_record_will_do() {
        let keys = [
            known("ssh-rsa", "r", false),
            known("ssh-ed25519", "a", false),
        ];
        assert_eq!(
            judge(&shown("ssh-ed25519", "a"), &keys),
            Verdict::Trusted(known("ssh-ed25519", "a", false))
        );
    }

    #[test]
    fn another_key_is_a_change_even_of_another_type() {
        let keys = [
            known("ssh-rsa", "r", false),
            known("ssh-ed25519", "a", false),
        ];
        assert_eq!(
            judge(&shown("ssh-ed25519", "b"), &keys),
            Verdict::Changed(known("ssh-ed25519", "a", false))
        );
        assert_eq!(
            judge(&shown("ecdsa-sha2-nistp256", "b"), &keys),
            Verdict::Changed(known("ssh-rsa", "r", false))
        );
    }

    #[test]
    fn a_revoked_key_is_refused_and_does_not_pin_the_host() {
        let keys = [known("ssh-ed25519", "a", true)];
        assert_eq!(judge(&shown("ssh-ed25519", "a"), &keys), Verdict::Revoked);
        assert_eq!(judge(&shown("ssh-ed25519", "b"), &keys), Verdict::Unknown);
    }

    #[test]
    fn the_first_source_that_knows_the_host_decides() {
        struct One(KnownKey);
        impl HostKeys for One {
            fn known(&self, _: &str, _: u16) -> Vec<KnownKey> {
                vec![self.0.clone()]
            }
        }
        let layers: Vec<Box<dyn HostKeys>> = vec![
            Box::new(NoHostKeys),
            Box::new(One(known("ssh-ed25519", "new", false))),
            Box::new(One(known("ssh-ed25519", "old", false))),
        ];
        let found = layers.known("web", 22);
        assert_eq!(found.len(), 1);
        assert!(found.iter().all(|k| k.fingerprint == "new"));
    }
}
