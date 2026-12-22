//! The user's own keys: making them, reading the formats around, and saying
//! what they are.

use std::path::{Path, PathBuf};

use russh::keys::key::safe_rng;
use russh::keys::ssh_key::LineEnding;
use russh::keys::{decode_secret_key, Algorithm, EcdsaCurve, HashAlg, PrivateKey, PublicKey};
use serde::{Deserialize, Serialize};

use crate::error::SshError;
use crate::secret::Secret;

/// The kinds of key to make.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KeyKind {
    /// Small, fast and strong: what to use unless a server is ancient.
    #[default]
    Ed25519,
    /// ECDSA on NIST P-256.
    Ecdsa,
    /// RSA with 4096 bits, for servers that know nothing else.
    Rsa,
}

/// A private key with what can be said of it in public.
#[derive(Debug, Clone)]
pub struct KeyPair {
    /// The private key, in OpenSSH or PEM form, locked if it has a passphrase.
    pub private_key: Secret,
    /// The public key, as a line of `authorized_keys`.
    pub public_key: String,
    /// The SHA-256 fingerprint.
    pub fingerprint: String,
    /// The type, e.g. `ssh-ed25519`.
    pub algorithm: String,
}

impl KeyPair {
    fn new(key: &PrivateKey, private_key: Secret) -> Result<Self, SshError> {
        let public = key.public_key();
        Ok(Self {
            private_key,
            public_key: public.to_openssh().map_err(|e| unreadable(&e))?,
            fingerprint: public.fingerprint(HashAlg::Sha256).to_string(),
            algorithm: public.algorithm().to_string(),
        })
    }
}

fn unreadable(error: &dyn std::fmt::Display) -> SshError {
    SshError::KeyUnreadable(format!("The key can't be used: {error}."))
}

/// Makes a key. RSA takes a few seconds. With a passphrase it is locked.
pub fn generate_key(
    kind: KeyKind,
    comment: &str,
    passphrase: &Secret,
) -> Result<KeyPair, SshError> {
    let algorithm = match kind {
        KeyKind::Ed25519 => Algorithm::Ed25519,
        KeyKind::Ecdsa => Algorithm::Ecdsa {
            curve: EcdsaCurve::NistP256,
        },
        KeyKind::Rsa => Algorithm::Rsa { hash: None },
    };
    let mut key = PrivateKey::random(&mut safe_rng(), algorithm).map_err(|e| unreadable(&e))?;
    key.set_comment(comment.trim());
    let text = write(&key, passphrase)?;
    KeyPair::new(&key, text)
}

fn write(key: &PrivateKey, passphrase: &Secret) -> Result<Secret, SshError> {
    let locked;
    let key = if passphrase.is_empty() {
        key
    } else {
        locked = key
            .encrypt(&mut safe_rng(), passphrase.expose())
            .map_err(|e| unreadable(&e))?;
        &locked
    };
    let text = key.to_openssh(LineEnding::LF).map_err(|e| unreadable(&e))?;
    Ok(Secret::from(text.as_str()))
}

/// Reads a private key in OpenSSH, PEM, PKCS#8 or PPK form. A PPK key is
/// written again in OpenSSH form; the others stay as they are, lock included.
pub fn import_key(text: &str, passphrase: &Secret) -> Result<KeyPair, SshError> {
    let text = tidy(text);
    let key = decode("The key", &text, passphrase)?;
    let private_key = if text.starts_with("PuTTY") {
        write(&key, passphrase)?
    } else {
        Secret::from(text)
    };
    KeyPair::new(&key, private_key)
}

/// The type and fingerprint of a public key line.
pub fn describe_public_key(line: &str) -> Result<(String, String), SshError> {
    let key = parse_public(line)?;
    Ok((
        key.algorithm().to_string(),
        key.fingerprint(HashAlg::Sha256).to_string(),
    ))
}

pub(crate) fn parse_public(line: &str) -> Result<PublicKey, SshError> {
    PublicKey::from_openssh(line.trim())
        .map_err(|_| SshError::KeyUnreadable("That is not a public key.".to_owned()))
}

/// Pasted text with its accidents removed: Windows line ends, spaces around
/// the lines, blank lines at the ends.
fn tidy(text: &str) -> String {
    let mut out: String = text
        .trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
        .lines()
        .map(str::trim)
        .collect::<Vec<_>>()
        .join("\n");
    out.push('\n');
    out
}

/// Whether the text of a key says it is locked.
fn is_locked(text: &str) -> bool {
    if text.contains("BEGIN OPENSSH PRIVATE KEY") {
        return PrivateKey::from_openssh(text).is_ok_and(|k| k.is_encrypted());
    }
    text.contains("BEGIN ENCRYPTED PRIVATE KEY")
        || text.contains("Proc-Type: 4,ENCRYPTED")
        || text
            .lines()
            .find_map(|l| l.strip_prefix("Encryption: "))
            .is_some_and(|cipher| cipher.trim() != "none")
}

/// Opens a private key. `name` is what to call it if it can't be.
pub(crate) fn decode(name: &str, text: &str, passphrase: &Secret) -> Result<PrivateKey, SshError> {
    let text = tidy(text);
    let refuse = |why: &str| Err(SshError::KeyUnreadable(format!("{name} {why}")));
    if text.contains(" PUBLIC KEY-----") || PublicKey::from_openssh(text.trim()).is_ok() {
        return refuse(
            "is a public key. The private one is needed, usually the file of the same name without .pub.",
        );
    }
    if !text.contains("PRIVATE KEY-----") && !text.starts_with("PuTTY-User-Key-File-") {
        return refuse("is not a private key: it should start with -----BEGIN … PRIVATE KEY-----.");
    }
    if text.contains("BEGIN DSA PRIVATE KEY") {
        return refuse("is a DSA key, which SSH servers no longer accept. Make a new one.");
    }
    let locked = is_locked(&text);
    if locked && passphrase.is_empty() {
        return Err(SshError::KeyPassphrase {
            key: name.to_owned(),
            wrong: false,
        });
    }
    let old_cipher = text
        .lines()
        .find_map(|l| l.strip_prefix("DEK-Info: "))
        .is_some_and(|dek| !dek.starts_with("AES-128-CBC"));
    if old_cipher || (locked && text.contains("BEGIN EC PRIVATE KEY")) {
        return refuse(
            "is locked in an old way Cipi can't read. Convert it first with: ssh-keygen -p -f <file>",
        );
    }
    match decode_secret_key(&text, locked.then(|| passphrase.expose())) {
        Ok(key) => Ok(key),
        Err(_) if locked => Err(SshError::KeyPassphrase {
            key: name.to_owned(),
            wrong: true,
        }),
        Err(russh::keys::Error::UnsupportedKeyType {
            key_type_string, ..
        }) => refuse(&format!(
            "is of a type Cipi does not support ({key_type_string})."
        )),
        Err(_) => refuse("can't be read: it is damaged or of a type Cipi does not support."),
    }
}

/// `~/x` in the user's home.
pub(crate) fn expand_home(path: &str) -> PathBuf {
    let path = path.trim();
    match (path.strip_prefix("~"), std::env::home_dir()) {
        (Some(""), Some(home)) => home,
        (Some(rest), Some(home)) if rest.starts_with('/') => {
            home.join(rest.trim_start_matches('/'))
        }
        _ => PathBuf::from(path),
    }
}

/// The other way round, for showing.
pub(crate) fn shorten_home(path: &Path) -> String {
    std::env::home_dir()
        .and_then(|home| {
            path.strip_prefix(home)
                .ok()
                .map(|rest| format!("~/{}", rest.display()))
        })
        .unwrap_or_else(|| path.display().to_string())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn secret(text: &str) -> Secret {
        Secret::from(text)
    }

    #[test]
    fn a_new_key_reads_back_as_itself() {
        for kind in [KeyKind::Ed25519, KeyKind::Ecdsa] {
            let made = generate_key(kind, " laptop ", &Secret::default()).unwrap();
            let read = import_key(made.private_key.expose(), &Secret::default()).unwrap();
            assert_eq!(read.fingerprint, made.fingerprint);
            assert_eq!(read.public_key, made.public_key);
            assert!(made.public_key.ends_with(" laptop"), "{}", made.public_key);
            assert_eq!(
                describe_public_key(&made.public_key).unwrap(),
                (made.algorithm, made.fingerprint)
            );
        }
    }

    #[test]
    fn a_locked_key_asks_for_its_passphrase() {
        let made = generate_key(KeyKind::Ed25519, "laptop", &secret("opensesame")).unwrap();
        let text = made.private_key.expose();
        let missing = import_key(text, &Secret::default()).unwrap_err();
        assert!(matches!(
            missing,
            SshError::KeyPassphrase { wrong: false, .. }
        ));
        let wrong = import_key(text, &secret("nope")).unwrap_err();
        assert!(matches!(wrong, SshError::KeyPassphrase { wrong: true, .. }));
        let read = import_key(text, &secret("opensesame")).unwrap();
        assert_eq!(read.fingerprint, made.fingerprint);
        assert!(
            is_locked(read.private_key.expose()),
            "it stays locked in the vault"
        );
    }

    #[test]
    fn pasted_text_is_tidied() {
        let made = generate_key(KeyKind::Ed25519, "laptop", &Secret::default()).unwrap();
        let mangled = format!(
            "\u{feff}\n  {}",
            made.private_key.expose().replace('\n', "  \r\n   ")
        );
        assert_eq!(
            import_key(&mangled, &Secret::default())
                .unwrap()
                .fingerprint,
            made.fingerprint
        );
    }

    #[test]
    fn what_is_not_a_private_key_is_told_apart() {
        let made = generate_key(KeyKind::Ed25519, "laptop", &Secret::default()).unwrap();
        for (text, says) in [
            (made.public_key.as_str(), "is a public key"),
            ("hello", "is not a private key"),
            (
                "-----BEGIN DSA PRIVATE KEY-----\nAAAA\n-----END DSA PRIVATE KEY-----",
                "is a DSA key",
            ),
            (
                "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----",
                "can't be read",
            ),
        ] {
            let error = import_key(text, &Secret::default())
                .unwrap_err()
                .to_string();
            assert!(error.contains(says), "{error}");
        }
    }

    #[test]
    fn an_old_lock_says_how_to_convert() {
        let text = "-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n\
                    DEK-Info: DES-EDE3-CBC,0011\n\nAAAA\n-----END RSA PRIVATE KEY-----";
        let error = import_key(text, &secret("x")).unwrap_err().to_string();
        assert!(error.contains("ssh-keygen -p"), "{error}");
    }

    /// Made with `puttygen` for this test.
    const PPK: &str = "\
PuTTY-User-Key-File-3: ssh-ed25519
Encryption: aes256-cbc
Comment: from putty
Public-Lines: 2
AAAAC3NzaC1lZDI1NTE5AAAAIGQflPFLZOdTOf0LlM9AffedrMB7yoAaFfRb87rq
+K+A
Key-Derivation: Argon2id
Argon2-Memory: 8192
Argon2-Passes: 13
Argon2-Parallelism: 1
Argon2-Salt: ecca688d5320a7dff9306501c112ccb5
Private-Lines: 1
ntABq78FkbafwTbckKCVJxSAo53cZ+jhpl28MhPTKpNeEwgd/1OYBO9a7Sed2cco
Private-MAC: 68c2e74c47281ce10d804762835cf1337b78cefe91e5eea57da14bfc2244df72
";

    /// The same, in the older form and without a passphrase.
    const OLD_PPK: &str = "\
PuTTY-User-Key-File-2: ecdsa-sha2-nistp256
Encryption: none
Comment: plain
Public-Lines: 3
AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBMymwHQhIdkw
qNmhik3QXn0pTRE6Qd7oRCJPqrCJuQR1NdnppH0sJmne3/H2L9fTnbiUMP0ugpOB
3i0dB1cjgLw=
Private-Lines: 1
AAAAIA4o6K4jkHMMYMjh4+3Bi4FUdricDd66JdoD6zmjHEDZ
Private-MAC: 05d79c85520ea483e0acb1b550585d4b390aa7a5
";

    #[test]
    fn a_putty_key_becomes_an_openssh_one() {
        let missing = import_key(PPK, &Secret::default()).unwrap_err();
        assert!(matches!(
            missing,
            SshError::KeyPassphrase { wrong: false, .. }
        ));
        let wrong = import_key(PPK, &secret("nope")).unwrap_err();
        assert!(matches!(wrong, SshError::KeyPassphrase { wrong: true, .. }));
        for (text, passphrase, fingerprint) in [
            (
                PPK,
                "open sesame",
                "SHA256:imtCWzHqxSLghKlCmueRMr4DICW4ipu1gYpFZ4ZtUGM",
            ),
            (
                OLD_PPK,
                "",
                "SHA256:sb2t/H51gbGCuDuXVc1ZwO09G82M47D5dVwBeQBq1hc",
            ),
        ] {
            let read = import_key(text, &secret(passphrase)).unwrap();
            assert_eq!(read.fingerprint, fingerprint);
            let text = read.private_key.expose();
            assert!(text.starts_with("-----BEGIN OPENSSH PRIVATE KEY-----"));
            assert_eq!(is_locked(text), !passphrase.is_empty());
        }
    }

    #[test]
    fn home_is_expanded_and_shortened() {
        let home = std::env::home_dir().unwrap();
        assert_eq!(expand_home("~/.ssh/id"), home.join(".ssh/id"));
        assert_eq!(expand_home("/etc/id"), PathBuf::from("/etc/id"));
        assert_eq!(expand_home("~other/id"), PathBuf::from("~other/id"));
        assert_eq!(shorten_home(&home.join(".ssh/id")), "~/.ssh/id");
        assert_eq!(shorten_home(Path::new("/etc/id")), "/etc/id");
    }
}
