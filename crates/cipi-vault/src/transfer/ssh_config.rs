//! The hosts of an OpenSSH client configuration (`ssh_config(5)`).

use std::collections::HashMap;

use super::{Incoming, LeftOut};
use crate::model::{new_id, Id, Item, ItemData, Secret, SshAuth, SshConnection};

/// How deep `Include` goes, so files that include each other end.
const MAX_DEPTH: usize = 8;

/// A `Host` or `Match` section, or what comes before the first.
struct Block {
    patterns: Vec<String>,
    options: Vec<(String, String)>,
}

/// A line's keyword, in lower case, and its arguments with quotes taken off.
fn words(line: &str) -> Option<(String, Vec<String>)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let end = line
        .find(|c: char| c.is_whitespace() || c == '=')
        .unwrap_or(line.len());
    let (keyword, rest) = line.split_at_checked(end)?;
    let rest = rest.trim_start();
    let rest = rest.strip_prefix('=').unwrap_or(rest);
    let mut out = Vec::new();
    let mut word = String::new();
    let (mut quoted, mut any) = (false, false);
    for c in rest.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                any = true;
            }
            c if c.is_whitespace() && !quoted => {
                if any {
                    out.push(std::mem::take(&mut word));
                }
                any = false;
            }
            '#' if !quoted && !any => break,
            c => {
                word.push(c);
                any = true;
            }
        }
    }
    if any {
        out.push(word);
    }
    Some((keyword.to_ascii_lowercase(), out))
}

/// Whether `text` fits a pattern of `*` and `?`. Goes back only to the last
/// `*`, so a pattern of many cannot take for ever.
fn fits(pattern: &str, text: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let text: Vec<char> = text.chars().collect();
    let (mut p, mut t) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while let Some(c) = text.get(t) {
        match pattern.get(p) {
            Some('*') => {
                star = Some((p, t));
                p += 1;
            }
            Some(want) if *want == '?' || want == c => {
                p += 1;
                t += 1;
            }
            _ => {
                let Some((at, from)) = star else {
                    return false;
                };
                star = Some((at, from + 1));
                p = at + 1;
                t = from + 1;
            }
        }
    }
    pattern.iter().skip(p).all(|c| *c == '*')
}

impl Block {
    fn applies_to(&self, alias: &str) -> bool {
        let mut applies = false;
        for pattern in &self.patterns {
            match pattern.strip_prefix('!') {
                Some(pattern) if fits(pattern, alias) => return false,
                Some(_) => {}
                None => applies = applies || fits(pattern, alias),
            }
        }
        applies
    }
}

fn read_blocks(
    text: &str,
    include: &dyn Fn(&str) -> Vec<String>,
    depth: usize,
    blocks: &mut Vec<Block>,
) {
    for line in text.lines() {
        let Some((keyword, arguments)) = words(line) else {
            continue;
        };
        match keyword.as_str() {
            "host" => blocks.push(Block {
                patterns: arguments,
                options: Vec::new(),
            }),
            "match" => blocks.push(Block {
                patterns: if arguments.iter().any(|a| a.eq_ignore_ascii_case("all")) {
                    vec!["*".to_owned()]
                } else {
                    Vec::new()
                },
                options: Vec::new(),
            }),
            "include" if depth < MAX_DEPTH => {
                for file in arguments.iter().flat_map(|pattern| include(pattern)) {
                    read_blocks(&file, include, depth + 1, blocks);
                }
            }
            _ => {
                if let Some(block) = blocks.last_mut() {
                    block.options.push((keyword, arguments.join(" ")));
                }
            }
        }
    }
}

/// The host a `ProxyCommand` like `ssh -W %h:%p bastion` goes through.
fn proxy_host(command: &str) -> Option<String> {
    let mut words = command.split_whitespace();
    if !words.next()?.ends_with("ssh") || !command.contains("-W") {
        return None;
    }
    let (mut host, mut user, mut port) = (None, None, None);
    while let Some(word) = words.next() {
        match word {
            "-W" | "-i" | "-F" | "-o" | "-c" | "-m" => {
                words.next();
            }
            "-l" => user = words.next(),
            "-p" => port = words.next(),
            word if word.starts_with('-') => {}
            word => host = Some(word),
        }
    }
    let user = user.map(|u| format!("{u}@")).unwrap_or_default();
    let port = port.map(|p| format!(":{p}")).unwrap_or_default();
    Some(format!("{user}{}{port}", host?))
}

/// `user@host:port` in its parts.
fn hop_parts(hop: &str) -> (Option<&str>, &str, Option<u16>) {
    let hop = hop.strip_prefix("ssh://").unwrap_or(hop);
    let (user, rest) = match hop.rsplit_once('@') {
        Some((user, rest)) => (Some(user), rest),
        None => (None, hop),
    };
    match rest.rsplit_once(':') {
        Some((host, port)) if !host.contains(':') || host.ends_with(']') => {
            (user, host.trim_matches(['[', ']']), port.parse().ok())
        }
        _ => (user, rest.trim_matches(['[', ']']), None),
    }
}

struct Reader {
    blocks: Vec<Block>,
    ids: HashMap<String, Id>,
    /// The hosts made for jumps that have no entry of their own.
    hops: HashMap<String, Id>,
    items: Vec<Item>,
    now: u64,
}

impl Reader {
    /// The first value of an option for a host, as OpenSSH picks it.
    fn option(&self, alias: &str, keyword: &str) -> Option<&str> {
        self.blocks
            .iter()
            .filter(|block| block.applies_to(alias))
            .flat_map(|block| &block.options)
            .find(|(name, _)| name == keyword)
            .map(|(_, value)| value.as_str())
    }

    fn connection(&self, alias: &str) -> SshConnection {
        let text = |keyword| self.option(alias, keyword).unwrap_or_default().to_owned();
        let host = text("hostname").replace("%h", alias).replace("%%", "%");
        SshConnection {
            host: if host.is_empty() {
                alias.to_owned()
            } else {
                host
            },
            port: text("port").parse().unwrap_or(22),
            username: text("user"),
            auth: match self.option(alias, "identityfile") {
                Some(path) if !path.is_empty() && !path.eq_ignore_ascii_case("none") => {
                    SshAuth::KeyFile {
                        path: path.to_owned(),
                        passphrase: Secret::default(),
                    }
                }
                _ => SshAuth::Agent,
            },
            ..SshConnection::default()
        }
    }

    fn push(&mut self, id: Id, name: &str, connection: SshConnection) {
        self.items.push(Item {
            id,
            project_id: None,
            folder: String::new(),
            name: name.to_owned(),
            favorite: false,
            tags: Vec::new(),
            notes: Secret::default(),
            created_at: self.now,
            updated_at: self.now,
            last_used_at: None,
            trashed_at: None,
            data: ItemData::Ssh(connection),
        });
    }

    /// The item to jump through for a list of hops, first to last. A hop with
    /// an entry of its own is that entry; the others are made.
    fn jump(&mut self, hops: &str) -> Option<Id> {
        let mut before: Option<Id> = None;
        let mut path = String::new();
        for hop in hops.split(',').map(str::trim).filter(|hop| !hop.is_empty()) {
            let (user, host, port) = hop_parts(hop);
            let own = (user.is_none() && port.is_none() && before.is_none())
                .then(|| self.ids.get(host).cloned())
                .flatten();
            path = if path.is_empty() {
                hop.to_owned()
            } else {
                format!("{path},{hop}")
            };
            let known = own.or_else(|| self.hops.get(&path).cloned());
            before = Some(if let Some(id) = known {
                id
            } else {
                let mut connection = self.connection(host);
                if let Some(user) = user {
                    user.clone_into(&mut connection.username);
                }
                if let Some(port) = port {
                    connection.port = port;
                }
                connection.jump_id = before;
                let id = new_id();
                self.push(id.clone(), host, connection);
                self.hops.insert(path.clone(), id.clone());
                id
            });
        }
        before
    }

    fn jumps_of(&self, alias: &str) -> Option<String> {
        match self.option(alias, "proxyjump") {
            Some(hops) if hops.eq_ignore_ascii_case("none") => None,
            Some(hops) => Some(hops.to_owned()),
            None => self.option(alias, "proxycommand").and_then(proxy_host),
        }
    }
}

/// Reads the hosts of a configuration. `include` gives the contents of the
/// files an `Include` line names.
#[must_use]
pub fn read_ssh_config(text: &str, include: &dyn Fn(&str) -> Vec<String>, now: u64) -> Incoming {
    let mut blocks = vec![Block {
        patterns: vec!["*".to_owned()],
        options: Vec::new(),
    }];
    read_blocks(text, include, 0, &mut blocks);
    let mut aliases: Vec<String> = Vec::new();
    let mut left_out = Vec::new();
    for pattern in blocks.iter().skip(1).flat_map(|block| &block.patterns) {
        if pattern.starts_with('!') || pattern == "*" {
            continue;
        }
        if pattern.contains(['*', '?']) {
            left_out.push(LeftOut {
                name: pattern.clone(),
                reason:
                    "It is a pattern, not a host. Its settings were given to the hosts that match."
                        .to_owned(),
            });
        } else if !aliases.contains(pattern) {
            aliases.push(pattern.clone());
        }
    }
    let mut reader = Reader {
        blocks,
        ids: HashMap::new(),
        hops: HashMap::new(),
        items: Vec::new(),
        now,
    };
    aliases.retain(|alias| {
        let git = reader.option(alias, "user") == Some("git");
        if git {
            left_out.push(LeftOut {
                name: alias.clone(),
                reason: "It signs in as git, so it hosts repositories and has no shell.".to_owned(),
            });
        }
        !git
    });
    for alias in &aliases {
        reader.ids.insert(alias.clone(), new_id());
    }
    for alias in &aliases {
        let mut connection = reader.connection(alias);
        if let Some(hops) = reader.jumps_of(alias) {
            connection.jump_id = reader.jump(&hops);
        }
        if let Some(id) = reader.ids.get(alias).cloned() {
            reader.push(id, alias, connection);
        }
    }
    let mut incoming = Incoming {
        left_out,
        ..Incoming::default()
    };
    incoming.data.items = reader.items;
    incoming.data.mend_references();
    incoming
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn read(text: &str) -> Incoming {
        read_ssh_config(text, &|_| Vec::new(), 1)
    }

    fn ssh<'a>(incoming: &'a Incoming, name: &str) -> &'a SshConnection {
        let item = incoming.data.items.iter().find(|i| i.name == name);
        match &item.unwrap().data {
            ItemData::Ssh(ssh) => ssh,
            _ => unreachable!(),
        }
    }

    #[test]
    fn hosts_take_the_first_value_that_applies() {
        let incoming = read(
            r#"
# Mine
User fallback
Host web-1 web-2
    HostName %h.example.com
    User=deploy
    Port 2222
Host web-*
    IdentityFile "~/.ssh/my key"
    User ignored
Host * !web-2
    Port 22
    IdentityFile ~/.ssh/id_ed25519
Host bare
"#,
        );
        let web = ssh(&incoming, "web-1");
        assert_eq!(
            (web.host.as_str(), web.port, web.username.as_str()),
            ("web-1.example.com", 2222, "fallback")
        );
        assert_eq!(
            web.auth,
            SshAuth::KeyFile {
                path: "~/.ssh/my key".into(),
                passphrase: Secret::default()
            }
        );
        let bare = ssh(&incoming, "bare");
        assert_eq!((bare.host.as_str(), bare.port), ("bare", 22));
        assert!(matches!(&bare.auth, SshAuth::KeyFile { path, .. } if path == "~/.ssh/id_ed25519"));
        assert_eq!(incoming.data.items.len(), 3);
        assert_eq!(incoming.left_out[0].name, "web-*");
    }

    #[test]
    fn patterns() {
        for (pattern, text, expected) in [
            ("*", "anything", true),
            ("web-?", "web-1", true),
            ("web-?", "web-10", false),
            ("*.example.com", "a.example.com", true),
            ("*.example.com", "example.com", false),
            ("a*b*c", "aXbXbXc", true),
            ("a*b*c", "aXbXbX", false),
            ("", "", true),
        ] {
            assert_eq!(fits(pattern, text), expected, "{pattern} {text}");
        }
        assert!(!fits(&"*a".repeat(40), &"a".repeat(39)));
    }

    #[test]
    fn jumps_lead_to_items() {
        let incoming = read(
            "Host app\n HostName 10.0.0.5\n ProxyJump bastion\n\
             Host bastion\n HostName bastion.example.com\n User jo\n\
             Host deep\n ProxyJump bastion,ops@10.0.0.9:2200\n\
             Host old\n ProxyCommand ssh -q -W %h:%p -p 2022 jo@gate.example.com\n\
             Host direct\n ProxyJump none\n\
             Host deeper\n ProxyJump bastion,ops@10.0.0.9:2200\n",
        );
        let id = |name: &str| {
            let item = incoming.data.items.iter().find(|i| i.name == name);
            item.map(|i| i.id.clone())
        };
        assert_eq!(ssh(&incoming, "app").jump_id, id("bastion"));
        assert_eq!(ssh(&incoming, "bastion").jump_id, None);
        assert_eq!(ssh(&incoming, "direct").jump_id, None);
        let hop = ssh(&incoming, "10.0.0.9");
        assert_eq!((hop.username.as_str(), hop.port), ("ops", 2200));
        assert_eq!(hop.jump_id, id("bastion"));
        assert_eq!(ssh(&incoming, "deep").jump_id, id("10.0.0.9"));
        assert_eq!(ssh(&incoming, "deeper").jump_id, id("10.0.0.9"));
        let gate = ssh(&incoming, "gate.example.com");
        assert_eq!((gate.username.as_str(), gate.port), ("jo", 2022));
        assert_eq!(ssh(&incoming, "old").jump_id, id("gate.example.com"));
        assert_eq!(incoming.data.items.len(), 8);
    }

    #[test]
    fn a_circle_of_jumps_is_opened() {
        let incoming = read("Host a\n ProxyJump b\nHost b\n ProxyJump a\n");
        let jumps = ["a", "b"].map(|name| ssh(&incoming, name).jump_id.is_some());
        assert_eq!(jumps.iter().filter(|jump| **jump).count(), 1);
    }

    #[test]
    fn included_files_count_and_git_hosts_do_not() {
        let include = |pattern: &str| {
            if pattern == "config.d/*" {
                vec!["Host inner\n User x\nInclude config.d/*\n".to_owned()]
            } else {
                Vec::new()
            }
        };
        let incoming = read_ssh_config(
            "Include config.d/*\nHost github.com\n User git\nMatch user root\n Port 1\nMatch all\n Port 2200\n",
            &include,
            1,
        );
        assert_eq!(incoming.data.items.len(), 1);
        assert_eq!(ssh(&incoming, "inner").port, 2200);
        assert_eq!(incoming.left_out[0].name, "github.com");
    }
}
