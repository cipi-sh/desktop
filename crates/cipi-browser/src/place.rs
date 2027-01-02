//! Whether what is kept for one address may be used on another.
//!
//! A password is offered where it was saved and below it: one of `example.com`
//! on `login.example.com` too. One of `app.example.com` is offered on
//! `login.example.com` as well, but said to be of another address. Never on a
//! site of somebody else, and never on a page that is not encrypted when it
//! was saved for one that is, except on this computer.

use std::net::IpAddr;

/// Where a page is, or what an address saved in the vault is about.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    /// Over HTTPS. `None` for an address written without saying.
    pub secure: Option<bool>,
    /// In lower case, without `www.`.
    pub host: String,
    /// `None` for the usual one.
    pub port: Option<u16>,
}

/// How near a saved address is to a page, the nearest first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Fit {
    /// The same address.
    Same,
    /// The page is below it: `login.example.com` of `example.com`.
    Below,
    /// Both are of the same owner: `app.example.com` and `login.example.com`.
    Near,
}

impl Place {
    /// Reads `https://shop.test:8443/login`, `shop.test` or `10.0.0.3:8006`.
    /// `None` for what is not of the web, such as `androidapp://…`.
    #[must_use]
    pub fn read(url: &str) -> Option<Self> {
        let url = url.trim();
        let (secure, rest) = match url.split_once("://") {
            Some((scheme, rest)) if scheme.eq_ignore_ascii_case("https") => (Some(true), rest),
            Some((scheme, rest)) if scheme.eq_ignore_ascii_case("http") => (Some(false), rest),
            Some(_) => return None,
            None => (None, url),
        };
        let authority = rest.split(['/', '?', '#', '\\']).next()?;
        let authority = authority.rsplit('@').next()?;
        let (host, port) = if let Some(rest) = authority.strip_prefix('[') {
            let (host, after) = rest.split_once(']')?;
            (host, after.strip_prefix(':'))
        } else {
            match authority.split_once(':') {
                Some((host, port)) => (host, Some(port)),
                None => (authority, None),
            }
        };
        let port = match port.filter(|p| !p.is_empty()) {
            Some(text) => Some(text.parse::<u16>().ok()?),
            None => None,
        };
        let usual = matches!(
            (secure, port),
            (Some(true), Some(443)) | (Some(false), Some(80))
        );
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        let host = host.strip_prefix("www.").unwrap_or(&host).to_owned();
        let sound = !host.is_empty()
            && host
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ':'));
        sound.then_some(Self {
            secure,
            host,
            port: if usual { None } else { port },
        })
    }

    /// Of this computer or the network around it, where HTTPS often is not.
    #[must_use]
    pub fn is_local(&self) -> bool {
        if let Ok(ip) = self.host.parse::<IpAddr>() {
            return match ip {
                IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
                IpAddr::V6(ip) => ip.is_loopback(),
            };
        }
        self.host == "localhost"
            || [".localhost", ".test", ".local", ".internal", ".lan"]
                .iter()
                .any(|end| self.host.ends_with(end))
    }

    /// The name somebody bought: `example.co.uk` of `a.b.example.co.uk`.
    fn owner(&self) -> Option<&str> {
        if self.host.parse::<IpAddr>().is_ok() {
            return None;
        }
        psl::domain_str(&self.host)
    }

    /// Whether what was saved for `self` may be used on `page`.
    #[must_use]
    pub fn fits(&self, page: &Self) -> Option<Fit> {
        if self.secure == Some(true) && page.secure == Some(false) && !page.is_local() {
            return None;
        }
        // On an address with a port of its own there is another program.
        let other_port = self.port != page.port;
        if self.host == page.host {
            let same = !other_port || (self.port.is_none() && self.secure.is_none());
            return Some(if same { Fit::Same } else { Fit::Near });
        }
        let owner = self.owner()?;
        if page.owner() != Some(owner) {
            return None;
        }
        let below = page
            .host
            .strip_suffix(&self.host)
            .is_some_and(|rest| rest.ends_with('.'));
        Some(if below && !other_port {
            Fit::Below
        } else {
            Fit::Near
        })
    }
}

/// The nearest of the addresses of a password.
#[must_use]
pub fn nearest(saved: &[String], page: &Place) -> Option<Fit> {
    saved
        .iter()
        .filter_map(|url| Place::read(url)?.fits(page))
        .min()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn fit(saved: &str, page: &str) -> Option<Fit> {
        Place::read(saved)?.fits(&Place::read(page).unwrap())
    }

    #[test]
    fn it_is_offered_where_it_was_saved_and_below() {
        assert_eq!(
            fit("https://example.com/login", "https://example.com"),
            Some(Fit::Same)
        );
        assert_eq!(
            fit("www.example.com", "https://example.com"),
            Some(Fit::Same)
        );
        assert_eq!(
            fit("example.com", "https://login.example.com"),
            Some(Fit::Below)
        );
        assert_eq!(
            fit("https://app.example.com", "https://login.example.com"),
            Some(Fit::Near)
        );
        assert_eq!(
            fit("https://login.example.com", "https://example.com"),
            Some(Fit::Near)
        );
    }

    #[test]
    fn never_on_a_site_of_somebody_else() {
        for (saved, page) in [
            ("https://example.com", "https://example.com.evil.net"),
            ("https://example.com", "https://notexample.com"),
            ("https://example.com", "https://evil.net/?example.com"),
            ("https://example.com", "https://example.com@evil.net"),
            ("https://me.github.io", "https://you.github.io"),
            ("https://github.io", "https://you.github.io"),
            ("https://shop.co.uk", "https://other.co.uk"),
            ("https://10.0.0.1", "https://10.0.0.11"),
            ("androidapp://com.example", "https://example.com"),
        ] {
            assert_eq!(fit(saved, page), None, "{saved} on {page}");
        }
    }

    #[test]
    fn what_was_encrypted_stays_so_except_here() {
        assert_eq!(fit("https://example.com", "http://example.com"), None);
        assert_eq!(
            fit("http://example.com", "https://example.com"),
            Some(Fit::Same)
        );
        assert_eq!(fit("example.com", "http://example.com"), Some(Fit::Same));
        assert_eq!(
            fit("https://shop.test", "http://shop.test"),
            Some(Fit::Same)
        );
        assert_eq!(
            fit("https://192.168.1.4", "http://192.168.1.4"),
            Some(Fit::Same)
        );
    }

    #[test]
    fn another_port_is_another_program() {
        assert_eq!(
            fit("http://localhost:8025", "http://localhost:3000"),
            Some(Fit::Near)
        );
        assert_eq!(
            fit("http://localhost:3000", "http://localhost:3000"),
            Some(Fit::Same)
        );
        assert_eq!(
            fit("https://shop.test:443", "https://shop.test"),
            Some(Fit::Same)
        );
        assert_eq!(fit("shop.test", "http://shop.test:8080"), Some(Fit::Same));
    }

    #[test]
    fn what_is_not_an_address_is_nothing() {
        for text in [
            "",
            "  ",
            "https://",
            "My bank",
            "http://a b.com",
            "x:notaport",
        ] {
            assert_eq!(Place::read(text), None, "{text:?}");
        }
        let v6 = Place::read("http://[::1]:8080/x").unwrap();
        assert_eq!((v6.host.as_str(), v6.port), ("::1", Some(8080)));
    }

    #[test]
    fn the_nearest_of_its_addresses_counts() {
        let saved = vec![
            "https://app.example.com".to_owned(),
            "https://example.com".to_owned(),
        ];
        let page = Place::read("https://login.example.com").unwrap();
        assert_eq!(nearest(&saved, &page), Some(Fit::Below));
        assert_eq!(nearest(&[], &page), None);
    }
}
