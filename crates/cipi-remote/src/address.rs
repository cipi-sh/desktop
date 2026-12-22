use std::fmt;

use url::{Host, Url};

use crate::error::{ErrorKind, RemoteError};

/// The address of a server: `https://host[:port][/path]`, without the slash at
/// the end. Its API is under `/api`.
#[derive(Clone, PartialEq, Eq)]
pub struct Endpoint(Url);

impl fmt::Debug for Endpoint {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Endpoint({})", self.as_str())
    }
}

fn local(host: &Host<&str>) -> bool {
    match host {
        Host::Domain(name) => *name == "localhost" || name.ends_with(".localhost"),
        Host::Ipv4(ip) => ip.is_loopback(),
        Host::Ipv6(ip) => ip.is_loopback(),
    }
}

impl Endpoint {
    /// Reads an address as people paste it: with or without `https://`, with
    /// a slash or `/api` at the end. Plain `http` is refused, except for this
    /// computer, because every call carries the token.
    pub fn parse(raw: &str) -> Result<Self, RemoteError> {
        let raw = raw.trim();
        let bad = |message: &str| RemoteError::invalid("url", message);
        if raw.is_empty() {
            return Err(bad("Enter the address of the server."));
        }
        let with_scheme = if raw.contains("://") {
            raw.to_owned()
        } else {
            format!("https://{raw}")
        };
        let mut url = Url::parse(&with_scheme)
            .map_err(|_| bad("This is not an address. Try https://server.example.com."))?;
        let Some(host) = url.host() else {
            return Err(bad(
                "This is not an address. Try https://server.example.com.",
            ));
        };
        match url.scheme() {
            "https" => {}
            "http" if local(&host) => {}
            "http" => {
                return Err(bad(
                    "Use https://. Over http:// the API token would travel in the clear.",
                ))
            }
            _ => return Err(bad("The address starts with https://.")),
        }
        if !url.username().is_empty() || url.password().is_some() {
            return Err(bad("Leave the user and password out of the address."));
        }
        url.set_query(None);
        url.set_fragment(None);
        let path = url.path().trim_end_matches('/');
        let path = path.strip_suffix("/api").unwrap_or(path).to_owned();
        url.set_path(&path);
        Ok(Self(url))
    }

    /// The address as it is stored and shown.
    #[must_use]
    pub fn as_str(&self) -> &str {
        self.0.as_str().trim_end_matches('/')
    }

    /// Host, port and path: what a list shows.
    #[must_use]
    pub fn label(&self) -> String {
        let text = self.as_str();
        text.split_once("://")
            .map_or(text, |(_, rest)| rest)
            .to_owned()
    }

    /// The URL of `path` under `/api`, with `query` already encoded.
    pub(crate) fn api(&self, path: &str, query: &str) -> Result<Url, RemoteError> {
        let base = format!("{}/api", self.as_str());
        let mut url = Url::parse(&format!("{base}{path}")).map_err(|_| not_a_path(path))?;
        let inside = Url::parse(&base).is_ok_and(|b| {
            b.origin() == url.origin()
                && url
                    .path()
                    .strip_prefix(b.path())
                    .is_some_and(|rest| rest.starts_with('/'))
        });
        if !inside {
            return Err(not_a_path(path));
        }
        url.set_query((!query.is_empty()).then_some(query));
        Ok(url)
    }
}

pub(crate) fn not_a_path(path: &str) -> RemoteError {
    RemoteError::new(
        ErrorKind::Invalid,
        format!("{path:?} is not a path of the API"),
    )
}

/// The token, also when it was pasted as `Bearer 1|abc`.
#[must_use]
pub fn normalize_token(raw: &str) -> String {
    let raw = raw.trim();
    let bare = raw
        .get(..7)
        .filter(|head| head.eq_ignore_ascii_case("bearer "))
        .and_then(|_| raw.get(7..))
        .unwrap_or(raw);
    bare.trim().to_owned()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn reads_addresses_as_people_paste_them() {
        for (raw, stored, label) in [
            (
                "vps.example.com",
                "https://vps.example.com",
                "vps.example.com",
            ),
            (
                " https://VPS.example.com/ ",
                "https://vps.example.com",
                "vps.example.com",
            ),
            (
                "https://vps.example.com/api",
                "https://vps.example.com",
                "vps.example.com",
            ),
            (
                "https://vps.example.com/api/",
                "https://vps.example.com",
                "vps.example.com",
            ),
            (
                "vps.example.com:8443/panel/",
                "https://vps.example.com:8443/panel",
                "vps.example.com:8443/panel",
            ),
            (
                "https://203.0.113.10?x=1#top",
                "https://203.0.113.10",
                "203.0.113.10",
            ),
            (
                "http://localhost:8000",
                "http://localhost:8000",
                "localhost:8000",
            ),
            ("http://127.0.0.1", "http://127.0.0.1", "127.0.0.1"),
            ("http://[::1]:9000", "http://[::1]:9000", "[::1]:9000"),
        ] {
            let endpoint = Endpoint::parse(raw).unwrap();
            assert_eq!(endpoint.as_str(), stored, "{raw}");
            assert_eq!(endpoint.label(), label, "{raw}");
        }
    }

    #[test]
    fn refuses_what_would_leak_or_never_work() {
        for (raw, says) in [
            ("", "Enter the address"),
            ("http://vps.example.com", "Use https://"),
            ("http://localhost.example.com", "Use https://"),
            ("ftp://vps.example.com", "starts with https://"),
            ("https://", "not an address"),
            ("https://user:pw@vps.example.com", "user and password"),
            ("not an address", "not an address"),
        ] {
            let error = Endpoint::parse(raw).unwrap_err();
            assert_eq!(error.kind, ErrorKind::Invalid, "{raw}");
            assert!(error.errors.contains_key("url"), "{raw}");
            assert!(error.message.contains(says), "{raw}: {}", error.message);
        }
    }

    #[test]
    fn calls_stay_under_the_api_of_the_server() {
        let endpoint = Endpoint::parse("vps.example.com/panel").unwrap();
        assert_eq!(
            endpoint.api("/apps/shop", "a=1").unwrap().as_str(),
            "https://vps.example.com/panel/api/apps/shop?a=1"
        );
        for path in [
            "/../../other",
            "/..",
            "@evil.example.com/x",
            ".evil.example.com",
        ] {
            assert!(endpoint.api(path, "").is_err(), "{path}");
        }
    }

    #[test]
    fn takes_the_bearer_prefix_off_a_token() {
        for (raw, token) in [
            ("1|abc", "1|abc"),
            ("  Bearer  1|abc ", "1|abc"),
            ("bearer 1|abc", "1|abc"),
            ("bearer", "bearer"),
            ("", ""),
            ("città|1", "città|1"),
        ] {
            assert_eq!(normalize_token(raw), token);
        }
    }
}
