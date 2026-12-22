use std::path::PathBuf;

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use hmac::{Hmac, KeyInit, Mac};
use russh::keys::{HashAlg, PublicKey};
use sha1::Sha1;

use crate::hostkey::{HostKeys, KeySource, KnownKey};

/// OpenSSH's `known_hosts`: hosts by name, pattern or hash, and `@revoked`
/// keys. `@cert-authority` lines are skipped, as certificates are not asked
/// for. The file is only ever read.
#[derive(Debug, Clone, Default)]
pub struct KnownHostsFile {
    path: String,
    lines: Vec<Line>,
}

#[derive(Debug, Clone)]
struct Line {
    number: usize,
    hosts: String,
    algorithm: String,
    fingerprint: String,
    revoked: bool,
}

impl KnownHostsFile {
    /// The user's own file and, after it, nothing: a missing or unreadable
    /// file knows no host.
    #[must_use]
    pub fn of_user() -> Self {
        let Some(path) = Self::user_path() else {
            return Self::default();
        };
        let text = std::fs::read(&path).unwrap_or_default();
        Self::parse(&path.display().to_string(), &String::from_utf8_lossy(&text))
    }

    /// Where the user's file is.
    #[must_use]
    pub fn user_path() -> Option<PathBuf> {
        std::env::home_dir().map(|home| home.join(".ssh").join("known_hosts"))
    }

    /// Reads the text of a file; `path` is what it is called in messages.
    /// Lines that make no sense are skipped, as OpenSSH does.
    #[must_use]
    pub fn parse(path: &str, text: &str) -> Self {
        Self {
            path: path.to_owned(),
            lines: text
                .lines()
                .enumerate()
                .filter_map(|(i, line)| parse_line(i + 1, line))
                .collect(),
        }
    }

    /// How many keys it has.
    #[must_use]
    pub fn len(&self) -> usize {
        self.lines.len()
    }

    /// Whether it has none.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.lines.is_empty()
    }
}

impl HostKeys for KnownHostsFile {
    fn known(&self, host: &str, port: u16) -> Vec<KnownKey> {
        let host = host.to_ascii_lowercase();
        let name = if port == 22 {
            host
        } else {
            format!("[{host}]:{port}")
        };
        self.lines
            .iter()
            .filter(|line| matches_hosts(&line.hosts, &name))
            .map(|line| KnownKey {
                algorithm: line.algorithm.clone(),
                fingerprint: line.fingerprint.clone(),
                revoked: line.revoked,
                source: KeySource::KnownHosts {
                    path: self.path.clone(),
                    line: line.number,
                },
            })
            .collect()
    }
}

fn parse_line(number: usize, line: &str) -> Option<Line> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let mut words = line.split_ascii_whitespace();
    let mut hosts = words.next()?;
    let mut revoked = false;
    match hosts {
        "@revoked" => {
            revoked = true;
            hosts = words.next()?;
        }
        marker if marker.starts_with('@') => return None,
        _ => {}
    }
    let (kind, blob) = (words.next()?, words.next()?);
    let key = PublicKey::from_openssh(&format!("{kind} {blob}")).ok()?;
    Some(Line {
        number,
        hosts: hosts.to_owned(),
        algorithm: key.algorithm().to_string(),
        fingerprint: key.fingerprint(HashAlg::Sha256).to_string(),
        revoked,
    })
}

/// Whether the first field of a line names the host. One negated pattern that
/// matches rules the line out.
fn matches_hosts(field: &str, name: &str) -> bool {
    let mut found = false;
    for pattern in field.split(',') {
        if let Some(hashed) = pattern.strip_prefix("|1|") {
            found |= matches_hash(hashed, name);
        } else if let Some(pattern) = pattern.strip_prefix('!') {
            if matches_glob(&pattern.to_ascii_lowercase(), name) {
                return false;
            }
        } else {
            found |= matches_glob(&pattern.to_ascii_lowercase(), name);
        }
    }
    found
}

/// `salt|hash`, both Base64: the hash is HMAC-SHA1 of the name with the salt.
fn matches_hash(hashed: &str, name: &str) -> bool {
    let Some((salt, hash)) = hashed.split_once('|') else {
        return false;
    };
    let (Ok(salt), Ok(hash)) = (STANDARD.decode(salt), STANDARD.decode(hash)) else {
        return false;
    };
    Hmac::<Sha1>::new_from_slice(&salt)
        .is_ok_and(|mac| mac.chain_update(name).verify_slice(&hash).is_ok())
}

/// `*` and `?` as in OpenSSH: brackets are literal, because `[host]:port` is.
fn matches_glob(pattern: &str, name: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let name: Vec<char> = name.chars().collect();
    let (mut p, mut n) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while n < name.len() {
        match pattern.get(p) {
            Some('*') => {
                star = Some((p, n));
                p += 1;
            }
            Some(c) if *c == '?' || Some(c) == name.get(n) => {
                p += 1;
                n += 1;
            }
            _ => match star {
                Some((at, taken)) => {
                    star = Some((at, taken + 1));
                    p = at + 1;
                    n = taken + 1;
                }
                None => return false,
            },
        }
    }
    pattern.iter().skip(p).all(|c| *c == '*')
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    const KEY: &str =
        "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJdD7y3aLq454yWBdwLWbieU1ebz9/cu7/QEXn9OIeZJ";
    const FINGERPRINT: &str = "SHA256:T7SvZ2cslqpPj6nKzitCBHHlpVF3r3MvLwmFL0fk0IE";

    fn file(text: &str) -> KnownHostsFile {
        KnownHostsFile::parse("known_hosts", text)
    }

    fn knows(text: &str, host: &str, port: u16) -> bool {
        !file(text).known(host, port).is_empty()
    }

    #[test]
    fn a_key_is_found_by_name_with_its_line() {
        let text = format!("# mine\n\nweb.example.com,203.0.113.7 {KEY} a comment\n");
        let found = file(&text).known("WEB.example.com", 22);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].algorithm, "ssh-ed25519");
        assert_eq!(found[0].fingerprint, FINGERPRINT);
        assert_eq!(
            found[0].source,
            KeySource::KnownHosts {
                path: "known_hosts".to_owned(),
                line: 3
            }
        );
        assert!(knows(&text, "203.0.113.7", 22));
        assert!(!knows(&text, "db.example.com", 22));
    }

    #[test]
    fn another_port_is_another_host() {
        let text = format!("[web.example.com]:2222 {KEY}\n");
        assert!(knows(&text, "web.example.com", 2222));
        assert!(!knows(&text, "web.example.com", 22));
        assert!(!knows(
            &format!("web.example.com {KEY}"),
            "web.example.com",
            2222
        ));
    }

    #[test]
    fn hashed_hosts_are_recognised() {
        let text = format!("|1|O33ESRMWPVkMYIwJ1Uw+n877jTo=|nuuC5vEqXlEZ/8BXQR7m619W6Ak= {KEY}");
        assert!(knows(&text, "example.com", 22), "OpenSSH's own test vector");
        assert!(!knows(&text, "example.org", 22));
    }

    #[test]
    fn patterns_and_exceptions() {
        let text = format!("*.example.com,!old.example.com {KEY}");
        assert!(knows(&text, "web.example.com", 22));
        assert!(!knows(&text, "old.example.com", 22));
        assert!(!knows(&text, "example.com", 22));
        assert!(matches_glob("web-?", "web-1"));
        assert!(!matches_glob("web-?", "web-10"));
        assert!(matches_glob("*", ""));
    }

    #[test]
    fn markers() {
        let text = format!("@revoked web {KEY}\n@cert-authority * {KEY}\n");
        let found = file(&text).known("web", 22);
        assert_eq!(found.len(), 1);
        assert!(found[0].revoked);
    }

    #[test]
    fn nonsense_is_skipped() {
        let known = file("web\nweb ssh-ed25519\nweb ssh-ed25519 !!!!\n\u{0}\n");
        assert!(known.is_empty());
        assert_eq!(known.len(), 0);
    }
}
