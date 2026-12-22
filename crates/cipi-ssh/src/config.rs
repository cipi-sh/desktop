//! OpenSSH's `~/.ssh/config`, read to offer the hosts in it. Only what a
//! connection needs is taken; `Match` blocks are skipped, since they depend on
//! the moment.

use std::path::Path;

use serde::Serialize;

use crate::keys::expand_home;
use crate::known_hosts::matches_glob;

/// How deep `Include` lines are followed.
const DEPTH: usize = 4;

/// A host of the file, with the defaults of its patterns applied.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ConfigHost {
    /// What `ssh` calls it.
    pub alias: String,
    /// Its name or address.
    pub host: String,
    /// Its port.
    pub port: u16,
    /// The user; empty when the file does not say.
    pub username: String,
    /// The first key file, as written.
    pub key_file: Option<String>,
    /// The hosts to go through, first to last, as written.
    pub jump: Vec<String>,
}

/// The hosts of a configuration file.
#[derive(Debug, Clone, Default)]
pub struct SshConfig {
    lines: Vec<(String, String)>,
}

impl SshConfig {
    /// The user's own file; a missing one has no hosts.
    #[must_use]
    pub fn of_user() -> Self {
        let mut lines = Vec::new();
        read(&expand_home("~/.ssh/config"), DEPTH, &mut lines);
        Self { lines }
    }

    /// Reads the text of a file, without what it includes.
    #[must_use]
    pub fn parse(text: &str) -> Self {
        Self {
            lines: text.lines().filter_map(setting).collect(),
        }
    }

    /// The hosts with a name of their own, in the order of the file.
    #[must_use]
    pub fn hosts(&self) -> Vec<ConfigHost> {
        let mut aliases: Vec<&str> = Vec::new();
        for (_, value) in self.lines.iter().filter(|(key, _)| key == "host") {
            for name in value.split_ascii_whitespace() {
                if !name.contains(['*', '?', '!']) && !aliases.contains(&name) {
                    aliases.push(name);
                }
            }
        }
        aliases.into_iter().map(|a| self.host(a)).collect()
    }

    /// What the file says about one host. As in OpenSSH, the first value of a
    /// setting counts.
    #[must_use]
    pub fn host(&self, alias: &str) -> ConfigHost {
        let mut applies = true;
        let mut found: Vec<(&str, &str)> = Vec::new();
        for (key, value) in &self.lines {
            match key.as_str() {
                "host" => applies = names(value, alias),
                "match" => applies = false,
                _ if applies && !found.iter().any(|(k, _)| k == key) => {
                    found.push((key, value));
                }
                _ => {}
            }
        }
        let get = |key: &str| found.iter().find(|(k, _)| *k == key).map(|(_, v)| *v);
        ConfigHost {
            alias: alias.to_owned(),
            host: get("hostname").map_or_else(
                || alias.to_owned(),
                |name| name.replace("%h", alias).replace("%%", "%"),
            ),
            port: get("port").and_then(|p| p.parse().ok()).unwrap_or(22),
            username: get("user").unwrap_or_default().to_owned(),
            key_file: get("identityfile")
                .filter(|path| !path.contains('%') && *path != "none")
                .map(ToOwned::to_owned),
            jump: get("proxyjump")
                .filter(|jump| !jump.eq_ignore_ascii_case("none"))
                .map(|jump| jump.split(',').map(|j| j.trim().to_owned()).collect())
                .unwrap_or_default(),
        }
    }
}

/// `Key value`, `Key=value` or `Key "value"`; the key in lower case.
fn setting(line: &str) -> Option<(String, String)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let (key, value) = line.split_once(|c: char| c == '=' || c.is_ascii_whitespace())?;
    let value = value
        .trim_start_matches(|c: char| c == '=' || c.is_ascii_whitespace())
        .trim();
    let value = match value.strip_prefix('"').and_then(|v| v.strip_suffix('"')) {
        Some(quoted) if !quoted.contains('"') => quoted.to_owned(),
        _ => value.replace('"', ""),
    };
    Some((key.to_ascii_lowercase(), value))
}

/// Whether the patterns of a `Host` line name an alias.
fn names(patterns: &str, alias: &str) -> bool {
    let mut found = false;
    for pattern in patterns.split_ascii_whitespace() {
        match pattern.strip_prefix('!') {
            Some(pattern) if matches_glob(pattern, alias) => return false,
            Some(_) => {}
            None => found |= matches_glob(pattern, alias),
        }
    }
    found
}

/// Reads a file into `lines`, its includes in their place.
fn read(path: &Path, depth: usize, lines: &mut Vec<(String, String)>) {
    let text = std::fs::read(path).unwrap_or_default();
    for (key, value) in String::from_utf8_lossy(&text).lines().filter_map(setting) {
        if key != "include" {
            lines.push((key, value));
        } else if depth > 0 {
            for pattern in value.split_ascii_whitespace() {
                for file in included(path, pattern) {
                    read(&file, depth - 1, lines);
                }
            }
        }
    }
}

/// The files of an `Include`. Wildcards count in the last part of the path,
/// which is where they are used.
fn included(from: &Path, pattern: &str) -> Vec<std::path::PathBuf> {
    let full = from
        .parent()
        .unwrap_or_else(|| Path::new("/"))
        .join(expand_home(pattern));
    let (Some(folder), Some(name)) = (full.parent(), full.file_name().and_then(|n| n.to_str()))
    else {
        return Vec::new();
    };
    if !name.contains(['*', '?']) {
        return vec![full];
    }
    let mut files: Vec<_> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .filter_map(|entry| Some(entry.ok()?.path()))
        .filter(|path| {
            path.is_file()
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| matches_glob(name, n))
        })
        .collect();
    files.sort();
    files
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const FILE: &str = r#"
# Work
Host web web-prod
    HostName web.example.com
    User deploy
    IdentityFile "~/.ssh/work key"
Host db
    HostName=10.0.0.5
    Port 2222
    ProxyJump web, ops@gate.example.com:2200
Match host *.local
    User nobody
Host *.example.com !old.example.com
    User ops
Host *
    User someone
    IdentityFile ~/.ssh/id_ed25519
"#;

    #[test]
    fn hosts_take_their_own_settings_then_the_defaults() {
        let hosts = SshConfig::parse(FILE).hosts();
        let names: Vec<_> = hosts.iter().map(|h| h.alias.as_str()).collect();
        assert_eq!(names, ["web", "web-prod", "db"]);
        assert_eq!(
            hosts.first(),
            Some(&ConfigHost {
                alias: "web".to_owned(),
                host: "web.example.com".to_owned(),
                port: 22,
                username: "deploy".to_owned(),
                key_file: Some("~/.ssh/work key".to_owned()),
                jump: Vec::new(),
            })
        );
        let db = hosts.last().unwrap();
        assert_eq!((db.host.as_str(), db.port), ("10.0.0.5", 2222));
        assert_eq!(db.username, "someone");
        assert_eq!(db.jump, ["web", "ops@gate.example.com:2200"]);
    }

    #[test]
    fn patterns_apply_to_what_they_name() {
        let config = SshConfig::parse(FILE);
        assert_eq!(config.host("new.example.com").username, "ops");
        assert_eq!(config.host("old.example.com").username, "someone");
        assert_eq!(config.host("elsewhere").host, "elsewhere");
    }

    #[test]
    fn included_files_are_read_in_their_place() {
        let dir = tempfile::tempdir().unwrap();
        let more = dir.path().join("config.d");
        std::fs::create_dir(&more).unwrap();
        std::fs::write(more.join("b.conf"), "Host b\n  Port 2").unwrap();
        std::fs::write(more.join("a.conf"), "Host a\n  Port 1").unwrap();
        std::fs::write(more.join("notes.txt"), "Host no").unwrap();
        let main = dir.path().join("config");
        std::fs::write(&main, "Include config.d/*.conf\nHost c\n  Port 3").unwrap();
        let mut lines = Vec::new();
        read(&main, DEPTH, &mut lines);
        let hosts = SshConfig { lines }.hosts();
        let found: Vec<_> = hosts.iter().map(|h| (h.alias.as_str(), h.port)).collect();
        assert_eq!(found, [("a", 1), ("b", 2), ("c", 3)]);
    }

    #[test]
    fn a_missing_file_has_no_hosts() {
        assert!(SshConfig::parse("").hosts().is_empty());
        assert!(SshConfig::parse("garbage\n\n=\nPort").hosts().is_empty());
    }
}
