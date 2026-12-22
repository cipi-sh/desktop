use serde::Serialize;

use crate::GitError;

/// A remote of a repository.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Remote {
    /// Its name, usually `origin`.
    pub name: String,
    /// Its address, without the credentials it may hold.
    pub url: String,
    /// The address in the one form that can be compared: `github.com/org/shop`.
    pub normalized: String,
}

/// Makes the forms of a repository's address comparable:
/// `git@github.com:org/shop.git` and `https://github.com/org/shop` are both
/// `github.com/org/shop`.
#[must_use]
pub fn normalize_remote(url: &str) -> String {
    let lower = url.trim().to_lowercase();
    let mut rest = lower.trim_end_matches('/');
    rest = rest
        .strip_suffix(".git")
        .unwrap_or(rest)
        .trim_end_matches('/');
    let schemes = ["https://", "http://", "ssh://", "git://", "git+ssh://"];
    let (host, path) = if let Some(address) = schemes.iter().find_map(|s| rest.strip_prefix(s)) {
        let (authority, path) = address.split_once('/').unwrap_or((address, ""));
        let host = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
        (host.split_once(':').map_or(host, |(h, _)| h), path)
    } else {
        let split = rest.split_once(':').filter(|(host, _)| !host.contains('/'));
        let (host, path) = split.or_else(|| rest.split_once('/')).unwrap_or((rest, ""));
        (host.rsplit_once('@').map_or(host, |(_, h)| h), path)
    };
    let path = path.trim_matches('/');
    if path.is_empty() {
        host.to_owned()
    } else {
        format!("{host}/{path}")
    }
}

/// `text` without the credentials in the addresses it holds.
#[must_use]
pub fn redact(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("://") {
        let (before, after) = rest.split_at(at + 3);
        out.push_str(before);
        let end = after
            .find(|c: char| c == '/' || c.is_whitespace() || c == '\'' || c == '"')
            .unwrap_or(after.len());
        let (authority, tail) = after.split_at(end);
        let host = authority.rsplit_once('@').map_or(authority, |(who, host)| {
            // `ssh://git@host` holds no secret, and without its user the
            // address would be another one.
            if who.contains(':') || !before.ends_with("ssh://") {
                host
            } else {
                authority
            }
        });
        out.push_str(host);
        rest = tail;
    }
    out.push_str(rest);
    out
}

/// Whether `url` is an address to clone from. Transports that run a command
/// (`ext::`) and anything git could take for an option are not.
pub fn check_clone_url(url: &str) -> Result<&str, GitError> {
    let url = url.trim();
    if url.is_empty() {
        return Err(GitError::BadUrl("Paste the address of a repository."));
    }
    if url.starts_with('-') || url.contains("::") || url.chars().any(|c| c.is_control() || c == ' ')
    {
        return Err(GitError::BadUrl("This is not the address of a repository."));
    }
    let schemes = ["https://", "http://", "ssh://", "git://", "file://"];
    let with_scheme = schemes.iter().any(|s| {
        url.strip_prefix(s)
            .is_some_and(|rest| !rest.is_empty() && !rest.starts_with('-'))
    });
    let like_ssh = !url.contains("://")
        && url
            .split_once(':')
            .is_some_and(|(host, path)| !host.contains('/') && host.len() > 1 && !path.is_empty());
    if with_scheme || like_ssh || url.starts_with('/') {
        Ok(url)
    } else {
        Err(GitError::BadUrl(
            "Use an address like https://github.com/org/repository or git@github.com:org/repository.git.",
        ))
    }
}

/// The folder a clone of `url` goes in: the last part of its path.
#[must_use]
pub fn folder_name(url: &str) -> String {
    let trimmed = url.trim().trim_end_matches('/');
    let trimmed = trimmed.strip_suffix(".git").unwrap_or(trimmed);
    let last = trimmed.rsplit(['/', ':']).next().unwrap_or_default();
    let name: String = last
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '\\' | '/' | ':'))
        .collect();
    name.trim_start_matches(['.', '-']).to_owned()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn the_forms_of_an_address_are_one() {
        for (url, expected) in [
            (
                "git@github.com:Example-Org/shop.git",
                "github.com/example-org/shop",
            ),
            (
                "https://github.com/example-org/shop",
                "github.com/example-org/shop",
            ),
            (
                "https://github.com/example-org/shop/",
                "github.com/example-org/shop",
            ),
            (
                "ssh://git@gitlab.example.com:2222/a/b.git",
                "gitlab.example.com/a/b",
            ),
            (
                "https://user:tok@git.example.com/a/b.git/",
                "git.example.com/a/b",
            ),
            ("https://git.example.com:8443/a/b", "git.example.com/a/b"),
            (
                "git@git.example.com:group/sub/b.git",
                "git.example.com/group/sub/b",
            ),
            ("git@git.example.com:/srv/b.git", "git.example.com/srv/b"),
            ("host:2222", "host/2222"),
            ("", ""),
        ] {
            assert_eq!(normalize_remote(url), expected, "{url}");
        }
    }

    #[test]
    fn credentials_leave_an_address_and_users_of_ssh_stay() {
        for (text, expected) in [
            (
                "https://me:tok@example.com/a.git",
                "https://example.com/a.git",
            ),
            ("https://ghp_x@github.com/a", "https://github.com/a"),
            ("ssh://git@example.com/a", "ssh://git@example.com/a"),
            (
                "for 'https://a:b@x.example/' and http://c:d@y.example",
                "for 'https://x.example/' and http://y.example",
            ),
            ("git@github.com:a/b.git", "git@github.com:a/b.git"),
        ] {
            assert_eq!(redact(text), expected);
        }
    }

    #[test]
    fn only_addresses_are_cloned() {
        for (url, ok) in [
            ("https://github.com/org/shop", true),
            (" git@github.com:org/shop.git ", true),
            ("ssh://git@example.com:22/a", true),
            ("/srv/repositories/shop.git", true),
            ("ext::sh -c id", false),
            ("ext::id", false),
            ("--upload-pack=id", false),
            ("https://", false),
            ("ssh://-oProxyCommand=id/x", false),
            ("shop", false),
            ("", false),
            ("https://a b", false),
        ] {
            assert_eq!(check_clone_url(url).is_ok(), ok, "{url}");
        }
    }

    #[test]
    fn a_clone_goes_in_a_folder_named_after_it() {
        for (url, expected) in [
            ("https://github.com/org/shop.git", "shop"),
            ("git@github.com:org/shop.git/", "shop"),
            ("git@host:shop", "shop"),
            ("https://example.com/..", ""),
        ] {
            assert_eq!(folder_name(url), expected, "{url}");
        }
    }
}
