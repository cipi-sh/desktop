//! What can be told from the text of a private key without its passphrase.

use base64::engine::general_purpose::{STANDARD as BASE64, STANDARD_NO_PAD};
use base64::Engine as _;
use serde::Serialize;
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::error::VaultError;

/// The public half and the lock of a private key.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct KeyFacts {
    /// The algorithm, e.g. `ssh-ed25519`; empty for the older PEM forms, which
    /// do not say it in the clear.
    pub algorithm: String,
    /// The public key, one `authorized_keys` line; empty like `algorithm`.
    pub public_key: String,
    /// Its fingerprint, as `SHA256:…`; empty like `algorithm`.
    pub fingerprint: String,
    /// Whether it needs a passphrase.
    pub encrypted: bool,
}

const MAGIC: &[u8] = b"openssh-key-v1\0";

/// Takes one length-prefixed string off the front.
fn take<'a>(bytes: &mut &'a [u8]) -> Option<&'a [u8]> {
    let length = u32::from_be_bytes(bytes.get(..4)?.try_into().ok()?);
    let end = 4_usize.checked_add(usize::try_from(length).ok()?)?;
    let part = bytes.get(4..end)?;
    *bytes = bytes.get(end..)?;
    Some(part)
}

fn fingerprint(blob: &[u8]) -> String {
    format!("SHA256:{}", STANDARD_NO_PAD.encode(Sha256::digest(blob)))
}

fn openssh(body: &str) -> Option<KeyFacts> {
    let bytes = Zeroizing::new(BASE64.decode(body).ok()?);
    let mut rest = bytes.strip_prefix(MAGIC)?;
    let cipher = take(&mut rest)?;
    let _kdf = take(&mut rest)?;
    let _kdf_options = take(&mut rest)?;
    rest = rest.get(4..)?;
    let blob = take(&mut rest)?;
    let mut inside = blob;
    let algorithm = String::from_utf8(take(&mut inside)?.to_vec()).ok()?;
    Some(KeyFacts {
        public_key: format!("{algorithm} {}", BASE64.encode(blob)),
        fingerprint: fingerprint(blob),
        algorithm,
        encrypted: cipher != b"none",
    })
}

/// The algorithm and fingerprint of an `authorized_keys` line, for a key whose
/// private half does not say.
#[must_use]
pub fn public_key_facts(line: &str) -> Option<(String, String)> {
    let mut words = line.split_whitespace();
    let (algorithm, blob) = (words.next()?, words.next()?);
    let blob = BASE64.decode(blob).ok()?;
    let mut inside = blob.as_slice();
    (take(&mut inside)? == algorithm.as_bytes()).then(|| (algorithm.to_owned(), fingerprint(&blob)))
}

/// Reads the text of a private key.
pub fn key_facts(text: &str) -> Result<KeyFacts, VaultError> {
    let bad = |why: &str| VaultError::Invalid(why.to_owned());
    let text = text.trim();
    let label = text
        .strip_prefix("-----BEGIN ")
        .and_then(|rest| rest.split_once("-----"))
        .map(|(label, _)| label);
    let Some(label) = label else {
        return Err(bad(if text.starts_with("PuTTY-User-Key-File") {
            "This is a PuTTY key. Export it from PuTTYgen as an OpenSSH key, then paste it here."
        } else if text.starts_with("ssh-") || text.starts_with("ecdsa-") {
            "This is the public half. Paste the private key: it starts with -----BEGIN."
        } else {
            "This is not a private key: it should start with -----BEGIN."
        }));
    };
    if !label.ends_with("PRIVATE KEY") {
        return Err(bad("This is not a private key."));
    }
    let end = format!("-----END {label}-----");
    let body = text
        .strip_prefix(&format!("-----BEGIN {label}-----"))
        .and_then(|rest| rest.strip_suffix(end.as_str()))
        .ok_or_else(|| bad("The end of the key is missing: copy all of it, last line included."))?;
    if label != "OPENSSH PRIVATE KEY" {
        return Ok(KeyFacts {
            encrypted: label.starts_with("ENCRYPTED") || body.contains("Proc-Type: 4,ENCRYPTED"),
            ..KeyFacts::default()
        });
    }
    let body: Zeroizing<String> =
        Zeroizing::new(body.chars().filter(|c| !c.is_whitespace()).collect());
    openssh(&body).ok_or_else(|| bad("The key is damaged: copy it again."))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const KEY: &str = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtz\nc2gtZWQyNTUxOQAAACADoQe/884Qvh1w3RjnS8CZZ+TWMJulDV8d3IZkElUxuAAA\nAIjyiP8a8oj/GgAAAAtzc2gtZWQyNTUxOQAAACADoQe/884Qvh1w3RjnS8CZZ+TW\nMJulDV8d3IZkElUxuAAAAEAAAQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0e\nHwOhB7/zzhC+HXDdGOdLwJln5NYwm6UNXx3chmQSVTG4AAAAAAECAwQF\n-----END OPENSSH PRIVATE KEY-----";
    const PUBLIC: &str =
        "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAOhB7/zzhC+HXDdGOdLwJln5NYwm6UNXx3chmQSVTG4";
    const LOCKED: &str = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAACmFlczI1Ni1jdHIAAAAGYmNyeXB0AAAAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAzAAAAC3NzaC1lZDI1NTE5AAAAIAOhB7/zzhC+HXDdGOdLwJln5NYwm6UNXx3chmQSVTG4AAAAgAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEB\n-----END OPENSSH PRIVATE KEY-----";

    #[test]
    fn an_openssh_key_says_its_public_half() {
        let facts = key_facts(KEY).unwrap();
        assert_eq!(facts.algorithm, "ssh-ed25519");
        assert_eq!(facts.public_key, PUBLIC);
        assert!(facts.fingerprint.starts_with("SHA256:"));
        assert_eq!(facts.fingerprint.len(), 50);
        assert!(!facts.encrypted);
        assert_eq!(
            public_key_facts(&format!("{PUBLIC} me@example.com")),
            Some((facts.algorithm, facts.fingerprint))
        );
        assert!(key_facts(LOCKED).unwrap().encrypted);
    }

    #[test]
    fn older_forms_are_taken_as_they_are() {
        for (text, encrypted) in [
            ("-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----", false),
            ("-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n\nMIIB\n-----END RSA PRIVATE KEY-----", true),
            ("-----BEGIN ENCRYPTED PRIVATE KEY-----\nMIIB\n-----END ENCRYPTED PRIVATE KEY-----\n", true),
        ] {
            let facts = key_facts(text).unwrap();
            assert_eq!(facts.encrypted, encrypted, "{text}");
            assert_eq!(facts.fingerprint, "");
        }
    }

    #[test]
    fn what_is_not_a_private_key_says_what_it_is() {
        for (text, expected) in [
            (PUBLIC, "public half"),
            ("PuTTY-User-Key-File-3: ssh-ed25519", "PuTTY"),
            ("hello", "not a private key"),
            (
                "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----",
                "not a private key",
            ),
            (
                "-----BEGIN OPENSSH PRIVATE KEY-----\nb3Bl",
                "end of the key",
            ),
            (
                "-----BEGIN OPENSSH PRIVATE KEY-----\nb3Bl\n-----END OPENSSH PRIVATE KEY-----",
                "damaged",
            ),
        ] {
            let error = key_facts(text).unwrap_err().to_string();
            assert!(error.contains(expected), "{error}");
        }
    }
}
