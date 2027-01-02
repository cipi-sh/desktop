//! What a Cipi server puts in a link, and how it is encrypted. The other half
//! is `lib/link.sh` of Cipi.
//!
//! A link is `cipi://link/1/` and, in base64url without padding, a salt of 16
//! bytes, a nonce of 12, the data, and a tag of 16. The data is JSON under
//! AES-256-GCM, with the start of the link as additional data. Its key is
//! HKDF-SHA256 of the code, which is never in the link.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use hmac::{Hmac, Mac};
use serde::Deserialize;
use sha2::Sha256;
use zeroize::Zeroizing;

use super::{unreadable, LeftOut};
use crate::error::VaultError;
use crate::model::{Engine, Environment, Secret};

/// The longest link read, in bytes. One with fifty databases is a tenth of it.
pub const MAX_LINK: usize = 256 * 1024;

const LINK: &str = "cipi://link/";
const START: &str = "cipi://link/1/";
const INFO: &[u8] = b"cipi link 1";
const SALT: usize = 16;
const NONCE: usize = 12;
const TAG: usize = 16;
const CODE: usize = 25;

/// A way in over SSH.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Ssh {
    /// What the databases call it.
    pub(super) id: String,
    pub(super) name: String,
    pub(super) host: String,
    pub(super) port: u16,
    pub(super) user: String,
    /// `None` where the server takes a key: a private one is never in a link.
    pub(super) password: Option<Secret>,
}

/// A database, reached through the SSH entry `via`.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Database {
    pub(super) name: String,
    pub(super) engine: String,
    pub(super) host: String,
    pub(super) port: u16,
    pub(super) user: String,
    pub(super) password: Secret,
    /// The one opened first.
    #[serde(rename = "database")]
    pub(super) first: String,
    pub(super) via: String,
}

impl Database {
    pub(super) fn kind(&self) -> Option<Engine> {
        match self.engine.as_str() {
            "mariadb" => Some(Engine::Mariadb),
            "mysql" => Some(Engine::Mysql),
            "postgres" => Some(Engine::Postgres),
            "redis" => Some(Engine::Redis),
            _ => None,
        }
    }
}

/// A password that is not a connection.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Login {
    pub(super) name: String,
    pub(super) url: String,
    pub(super) user: String,
    pub(super) password: Secret,
    pub(super) notes: String,
}

/// The API of the server, and a token for it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct LinkApi {
    /// Its address, always `https`.
    pub url: String,
    /// The token.
    pub token: Secret,
    /// What the server calls the token, to take it back.
    pub name: String,
    /// The day the server stops taking it, as `YYYY-MM-DD`.
    pub expires: Option<String>,
}

/// The server a link is of.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Server {
    pub(super) name: String,
    pub(super) host: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Left {
    name: String,
    reason: String,
}

/// What is in a link. What it does not know it ignores: a later Cipi can add
/// to version 1.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Wire {
    v: u32,
    kind: String,
    name: String,
    made: String,
    server: Server,
    ssh: Vec<Ssh>,
    databases: Vec<Database>,
    logins: Vec<Login>,
    left_out: Vec<Left>,
    domain: String,
    environment: String,
    api: Option<LinkApi>,
}

/// What is in a link, with only what can be saved as it is.
#[derive(Debug)]
pub(super) struct Contents {
    pub(super) is_app: bool,
    pub(super) name: String,
    pub(super) made_at: Option<u64>,
    pub(super) server: Server,
    pub(super) domain: String,
    pub(super) environment: Environment,
    pub(super) ssh: Vec<Ssh>,
    pub(super) databases: Vec<Database>,
    pub(super) logins: Vec<Login>,
    pub(super) api: Option<LinkApi>,
    pub(super) left_out: Vec<LeftOut>,
}

fn without_spaces(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace()).collect()
}

/// The link in what was pasted: a terminal breaks it into lines, and the lines
/// around it can come along. An empty line ends it.
pub(super) fn link_in(pasted: &str) -> Result<String, VaultError> {
    if pasted.len() > MAX_LINK {
        return Err(unreadable("This is too long to be a Cipi link."));
    }
    let link = pasted.find(LINK).and_then(|at| pasted.get(at..));
    let Some(link) = link else {
        return Err(unreadable(
            "This is not a Cipi link. It starts with cipi://link/ and the server prints it: cipi link server, or cipi link app and the name of the app.",
        ));
    };
    let link = link.replace('\r', "");
    let end = link
        .match_indices('\n')
        .find(|(at, _)| {
            let rest = link.get(at + 1..).unwrap_or_default();
            rest.split('\n')
                .next()
                .unwrap_or_default()
                .trim()
                .is_empty()
        })
        .map_or(link.len(), |(at, _)| at);
    let link = without_spaces(link.get(..end).unwrap_or_default());
    let version = link
        .strip_prefix(LINK)
        .and_then(|rest| rest.split_once('/'));
    match version.map(|(version, rest)| (version.parse::<u32>(), rest)) {
        Some((Ok(1), rest)) if !rest.is_empty() => Ok(link),
        Some((Ok(version), _)) if version > 1 => Err(unreadable(
            "This link was made by a newer Cipi. Update Cipi for desktop to open it.",
        )),
        _ => Err(unreadable(CUT)),
    }
}

const CUT: &str =
    "A piece of this link is missing. Copy it again, from cipi:// to its last character.";

/// A code as it was before someone typed it: capitals, without the hyphens,
/// and with the digits that letters are taken for.
pub(super) fn code_of(typed: &str) -> String {
    typed
        .chars()
        .filter(|c| !c.is_whitespace() && !matches!(c, '-' | '\u{2010}'..='\u{2015}'))
        .flat_map(char::to_uppercase)
        .map(|c| match c {
            'O' => '0',
            'I' | 'L' => '1',
            other => other,
        })
        .collect()
}

fn hmac(key: &[u8], parts: &[&[u8]]) -> Result<[u8; 32], VaultError> {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).map_err(|_| VaultError::Damaged)?;
    for part in parts {
        mac.update(part);
    }
    Ok(mac.finalize().into_bytes().into())
}

/// HKDF-SHA256 (RFC 5869) for a key as long as its hash, which takes one round.
fn key_of(code: &str, salt: &[u8]) -> Result<Zeroizing<[u8; 32]>, VaultError> {
    let extracted = Zeroizing::new(hmac(salt, &[code.as_bytes()])?);
    Ok(Zeroizing::new(hmac(extracted.as_slice(), &[INFO, &[1]])?))
}

/// Opens a link, as [`link_in`] gives it, with its code.
fn unseal(link: &str, code: &str) -> Result<Zeroizing<Vec<u8>>, VaultError> {
    let code = Zeroizing::new(code_of(code));
    let known = |c: u8| c.is_ascii_digit() || (c.is_ascii_uppercase() && c != b'U');
    if code.len() != CODE || !code.bytes().all(known) {
        return Err(unreadable(
            "The code is 25 letters and digits, in five groups of five.",
        ));
    }
    let sealed = link
        .strip_prefix(START)
        .and_then(|data| URL_SAFE_NO_PAD.decode(data).ok())
        .filter(|sealed| sealed.len() > SALT + NONCE + TAG)
        .ok_or_else(|| unreadable(CUT))?;
    let (salt, rest) = sealed.split_at(SALT);
    let (nonce, data) = rest.split_at(NONCE);
    let key = key_of(&code, salt)?;
    let key = <&Key<Aes256Gcm>>::from(&*key);
    let nonce = <&Nonce<_>>::try_from(nonce).map_err(|_| VaultError::Damaged)?;
    let payload = Payload {
        msg: data,
        aad: START.as_bytes(),
    };
    Aes256Gcm::new(key)
        .decrypt(nonce, payload)
        .map(Zeroizing::new)
        .map_err(|_| {
            unreadable(
                "This code does not open this link. The two are printed together: check that both are of the same one, and that the link was copied to its end.",
            )
        })
}

/// A name as it can be shown: one line, nothing that hides or turns text.
fn shown(text: &str) -> String {
    let turns = |c: char| matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}');
    let clean: String = text
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .filter(|c| !turns(*c))
        .take(300)
        .collect();
    clean.trim().to_owned()
}

/// Whether a host is one: a name or an address, and not an option of `ssh`.
fn is_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && !host.starts_with('-')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':' | '%'))
}

fn is_user(user: &str) -> bool {
    !user.is_empty()
        && user.len() <= 128
        && !user.starts_with('-')
        && !user.chars().any(|c| c.is_control() || c.is_whitespace())
}

/// Whether an address means the computer that reads it.
pub(super) fn is_loopback(host: &str) -> bool {
    let host = host.trim_matches(['[', ']']);
    host.eq_ignore_ascii_case("localhost") || host == "::1" || host.starts_with("127.")
}

/// An `https` address of a host, with nobody's name in it.
fn is_https(url: &str) -> bool {
    url.strip_prefix("https://").is_some_and(|rest| {
        let (host, _) = rest.split_at(rest.find(['/', '?', '#']).unwrap_or(rest.len()));
        let name = match host.rsplit_once(':') {
            Some((name, port)) if port.parse::<u16>().is_ok() => name,
            Some(_) => return false,
            None => host,
        };
        is_host(name) && !url.chars().any(|c| c.is_control() || c.is_whitespace())
    })
}

/// Opens a link and keeps of it what can be used.
pub(super) fn read(link: &str, code: &str) -> Result<Contents, VaultError> {
    let plain = unseal(link, code)?;
    let strange = || {
        unreadable("The code is right, but Cipi cannot read what is in this link. Make a new one on the server.")
    };
    let wire: Wire = serde_json::from_slice(&plain).map_err(|_| strange())?;
    match wire.v {
        0 => return Err(strange()),
        1 => {}
        _ => {
            return Err(unreadable(
                "This link was made by a newer Cipi. Update Cipi for desktop to open it.",
            ))
        }
    }
    Ok(Contents::from(wire))
}

impl From<Wire> for Contents {
    fn from(wire: Wire) -> Self {
        let mut left_out: Vec<LeftOut> = wire
            .left_out
            .iter()
            .map(|left| LeftOut {
                name: shown(&left.name),
                reason: shown(&left.reason),
            })
            .collect();
        let mut leave = |name: &str, reason: &str| {
            left_out.push(LeftOut {
                name: shown(name),
                reason: reason.to_owned(),
            });
        };

        let mut ssh = wire.ssh;
        ssh.retain(|one| {
            let good = is_host(&one.host) && is_user(&one.user) && one.port > 0;
            if !good {
                leave(&one.name, "its host or its user is not a valid one");
            }
            good
        });
        for one in &mut ssh {
            one.name = match shown(&one.name) {
                name if name.is_empty() => format!("{} on {}", one.user, one.host),
                name => name,
            };
            one.password = one.password.take().filter(|password| !password.is_empty());
        }

        let mut databases = wire.databases;
        databases.retain(|one| {
            let problem = if one.kind().is_none() {
                "this version of Cipi for desktop does not know this kind of database"
            } else if !is_host(&one.host) || one.port == 0 {
                "its host or its port is not a valid one"
            } else if is_loopback(&one.host) && !ssh.iter().any(|way| way.id == one.via) {
                "it answers on the server only, and the link has no way in to it"
            } else {
                return true;
            };
            leave(&one.name, problem);
            false
        });
        for one in &mut databases {
            one.name = match shown(&one.name) {
                name if name.is_empty() => format!("{} on {}", one.first, one.host),
                name => name,
            };
            one.user = shown(&one.user);
            one.first = shown(&one.first);
        }

        let mut logins = wire.logins;
        logins.retain(|one| !one.password.is_empty());
        for one in &mut logins {
            one.name = match shown(&one.name) {
                name if name.is_empty() => "Login".to_owned(),
                name => name,
            };
            one.user = shown(&one.user);
            one.url = shown(&one.url);
        }

        let server = Server {
            name: shown(&wire.server.name),
            host: shown(&wire.server.host),
        };
        let api = wire.api.and_then(|api| {
            if !is_https(&api.url) {
                leave(
                    "The API of the server",
                    "its address does not start with https://",
                );
                return None;
            }
            (!api.token.is_empty()).then(|| LinkApi {
                name: shown(&api.name),
                expires: api
                    .expires
                    .map(|day| shown(&day))
                    .filter(|day| !day.is_empty()),
                ..api
            })
        });
        Self {
            is_app: wire.kind == "app",
            name: shown(&wire.name),
            made_at: super::seconds(&wire.made),
            server,
            domain: shown(&wire.domain),
            environment: match wire.environment.as_str() {
                "production" | "prod" => Environment::Production,
                "staging" | "stage" => Environment::Staging,
                "development" | "dev" | "local" | "testing" => Environment::Development,
                _ => Environment::None,
            },
            ssh,
            databases,
            logins,
            api,
            left_out,
        }
    }
}

/// Encrypts as the server does, for the tests.
#[cfg(test)]
#[allow(clippy::unwrap_used)]
pub(super) fn seal(json: &str, code: &str) -> String {
    let (salt, nonce) = ([7_u8; SALT], [9_u8; NONCE]);
    let key = key_of(&code_of(code), &salt).unwrap();
    let payload = Payload {
        msg: json.as_bytes(),
        aad: START.as_bytes(),
    };
    let data = Aes256Gcm::new(<&Key<Aes256Gcm>>::from(&*key))
        .encrypt(&Nonce::from(nonce), payload)
        .unwrap();
    let sealed: Vec<u8> = [&salt[..], &nonce[..], &data[..]].concat();
    format!("{START}{}", URL_SAFE_NO_PAD.encode(sealed))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    const CODE: &str = "1X5FX-X1801-R0HEY-0AB0M-WWGMH";

    /// A link made by the PHP of Cipi, with its code and what is inside.
    fn sample() -> (String, String, serde_json::Value) {
        let sample: serde_json::Value =
            serde_json::from_str(include_str!("cipi_link_sample.json")).unwrap();
        let text = |key: &str| sample[key].as_str().unwrap().to_owned();
        (text("link"), text("code"), sample["contents"].clone())
    }

    fn says(result: Result<impl Sized, VaultError>) -> String {
        result.err().map(|e| e.to_string()).unwrap_or_default()
    }

    #[test]
    fn a_link_of_the_server_opens_to_what_it_says() {
        let (link, code, inside) = sample();
        let plain = unseal(&link_in(&link).unwrap(), &code).unwrap();
        let json: serde_json::Value = serde_json::from_slice(&plain).unwrap();
        assert_eq!(json, inside);

        let contents = read(&link, &code).unwrap();
        assert!(contents.is_app);
        assert_eq!(contents.environment, Environment::Production);
        assert_eq!(contents.domain, "shop.example.com");
        assert_eq!(contents.ssh[0].user, "shop");
        assert!(contents.ssh[0].password.is_none(), "it takes a key");
        assert_eq!(
            contents.databases[0].password.expose(),
            "example-è-password"
        );
        assert_eq!(contents.left_out.len(), 1);
        assert!(contents.api.is_none());
    }

    #[test]
    fn what_was_pasted_is_cleaned_first() {
        let (link, code, _) = sample();
        let (one, rest) = link.split_at(80);
        for pasted in [
            format!("  {link}\n"),
            format!("{one}\r\n{rest}"),
            format!("{one}\n   {rest}\n\n  Code        {code}\n              They do not expire."),
            format!("paste the link there\n\n{link}\n  \nCode"),
        ] {
            assert_eq!(link_in(&pasted).unwrap(), link, "{pasted}");
        }
        for typed in [
            "1x5fx x1801 r0hey 0ab0m wwgmh",
            "IX5FX-XL8OI-ROHEY-OABOM-WWGMH",
            " 1X5FXX1801R0HEY0AB0MWWGMH\n",
            "1X5FX–X1801–R0HEY–0AB0M–WWGMH",
        ] {
            assert!(read(&link, typed).is_ok(), "{typed}");
        }
    }

    #[test]
    fn what_does_not_open_says_why() {
        let (link, code, _) = sample();
        for (pasted, why) in [
            ("https://example.com", "not a Cipi link"),
            ("", "not a Cipi link"),
            ("cipi://link/", "missing"),
            ("cipi://link/1/", "missing"),
            ("cipi://link/x/abc", "missing"),
            ("cipi://link/0/abc", "missing"),
            ("cipi://link/2/abc", "Update Cipi for desktop"),
        ] {
            assert!(says(link_in(pasted)).contains(why), "{pasted}");
        }
        let long = format!("{link}{}", "A".repeat(MAX_LINK));
        assert!(says(link_in(&long)).contains("too long"));

        for (typed, why) in [
            ("", "25 letters"),
            ("1X5FX-X1801", "25 letters"),
            ("UX5FX-X1801-R0HEY-0AB0M-WWGMH", "25 letters"),
            ("èX5FX-X1801-R0HEY-0AB0M-WWGMH", "25 letters"),
            ("2X5FX-X1801-R0HEY-0AB0M-WWGMH", "does not open"),
        ] {
            assert!(says(read(&link, typed)).contains(why), "{typed}");
        }
        let cut = &link[..link.len() - 7];
        assert!(!says(read(cut, &code)).is_empty());
        for broken in ["cipi://link/1/AAAA", "cipi://link/1/a+b/"] {
            assert!(says(read(broken, &code)).contains("missing"), "{broken}");
        }
        let changed = link.replacen("bNYV", "bNYW", 1);
        assert!(says(read(&changed, &code)).contains("does not open"));
    }

    #[test]
    fn a_later_server_can_say_more_and_not_something_else() {
        let more = seal(
            r#"{"v":1,"kind":"server","name":"web1","news":{"a":[1]},
                "ssh":[{"id":"cipi","host":"h","port":22,"user":"cipi","auth":"key","keys":["x"]}]}"#,
            CODE,
        );
        assert_eq!(read(&more, CODE).unwrap().ssh[0].name, "cipi on h");
        let next = seal(r#"{"v":2}"#, CODE);
        assert!(says(read(&next, CODE)).contains("Update"));
        for json in ["[]", "{\"ssh\":3}", "hunter2"] {
            let error = says(read(&seal(json, CODE), CODE));
            assert!(error.contains("Make a new one"), "{error}");
            assert!(!error.contains("hunter2"));
        }
    }

    #[test]
    fn what_could_do_harm_or_not_work_stays_out() {
        let link = seal(
            r#"{"v":1,"kind":"server","name":"web\u001b[31m1\u202e","server":{"name":"web1","host":"203.0.113.7"},
              "ssh":[
                {"id":"a","name":"option","host":"-oProxyCommand=x","port":22,"user":"cipi"},
                {"id":"b","name":"no user","host":"h","port":22,"user":"a b"},
                {"id":"c","name":"fine","host":"2001:db8::1","port":22,"user":"cipi","password":""}],
              "databases":[
                {"name":"lost","engine":"mariadb","host":"127.0.0.1","port":3306,"user":"u","password":"p","via":"a"},
                {"name":"odd","engine":"oracle","host":"127.0.0.1","port":1,"user":"u","password":"p","via":"c"},
                {"name":"away","engine":"postgres","host":"db.example.com","port":5432,"user":"u","password":"p"},
                {"name":"in","engine":"redis","host":"127.0.0.1","port":6379,"user":"u","password":"p","via":"c"}],
              "logins":[{"name":"empty"},{"password":"p"}],
              "api":{"url":"http://panel.example.com","token":"hunter2"}}"#,
            CODE,
        );
        let contents = read(&link, CODE).unwrap();
        assert_eq!(contents.name, "web [31m1");
        let names = |all: Vec<&String>| all.into_iter().cloned().collect::<Vec<_>>();
        assert_eq!(
            names(contents.ssh.iter().map(|s| &s.name).collect()),
            ["fine"]
        );
        assert!(contents.ssh[0].password.is_none());
        assert_eq!(
            names(contents.databases.iter().map(|d| &d.name).collect()),
            ["away", "in"]
        );
        assert_eq!(contents.logins.len(), 1);
        assert!(contents.api.is_none());
        assert_eq!(
            names(contents.left_out.iter().map(|l| &l.name).collect()),
            ["option", "no user", "lost", "odd", "The API of the server"]
        );
        assert!(!format!("{contents:?}").contains("hunter2"));
    }

    #[test]
    fn an_api_is_reached_over_https_or_not_at_all() {
        for (url, good) in [
            ("https://panel.example.com", true),
            ("https://panel.example.com:8443/", true),
            ("http://panel.example.com", false),
            ("HTTPS//panel", false),
            ("https://", false),
            ("https://a@b.example.com", false),
            ("https://panel.example.com\\@evil.example", false),
            ("https://panel.example.com:x", false),
            ("https:// panel.example.com", false),
        ] {
            assert_eq!(is_https(url), good, "{url}");
        }
    }
}
