//! What a repository's configuration says, and what of it must not be run.

use crate::remote::{normalize_remote, redact};
use crate::Remote;

/// One line of `git config --list`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Entry {
    /// Written in the repository itself, not by the user or the system.
    own: bool,
    key: String,
    value: String,
}

/// The configuration in force in a repository, lowest priority first.
#[derive(Debug, Clone, Default)]
pub(crate) struct Config(Vec<Entry>);

/// The filters of Git LFS as `git lfs install --local` writes them: the one
/// command a repository often names itself, and `git-lfs` is the user's own.
const LFS: &[&str] = &[
    "git-lfs clean -- %f",
    "git-lfs smudge -- %f",
    "git-lfs smudge --skip -- %f",
    "git-lfs filter-process",
    "git-lfs filter-process --skip",
];

impl Config {
    /// Reads the output of `git config --show-scope -z --list`.
    pub(crate) fn parse(output: &str) -> Self {
        let mut entries = Vec::new();
        let mut fields = output.split('\0');
        while let (Some(scope), Some(setting)) = (fields.next(), fields.next()) {
            let (key, value) = setting.split_once('\n').unwrap_or((setting, "true"));
            entries.push(Entry {
                own: matches!(scope, "local" | "worktree"),
                key: key.to_owned(),
                value: value.to_owned(),
            });
        }
        Self(entries)
    }

    /// The value of `key` in force.
    pub(crate) fn get(&self, key: &str) -> Option<&str> {
        self.0
            .iter()
            .rev()
            .find(|e| e.key.eq_ignore_ascii_case(key))
            .map(|e| e.value.as_str())
    }

    /// Whether the user chose how to pull, for this branch or for all.
    pub(crate) fn says_how_to_pull(&self, branch: &str) -> bool {
        [
            format!("branch.{branch}.rebase"),
            "pull.rebase".to_owned(),
            "pull.ff".to_owned(),
        ]
        .iter()
        .any(|key| self.0.iter().any(|e| e.key == *key))
    }

    /// Settings that switch off every filter the repository defines itself:
    /// `git status` and `git diff` would run them on files that changed.
    pub(crate) fn without_own_filters(&self) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = Vec::new();
        for entry in &self.0 {
            let Some(name) = entry
                .key
                .strip_prefix("filter.")
                .and_then(|rest| rest.rsplit_once('.'))
                .filter(|(_, what)| matches!(*what, "clean" | "smudge" | "process"))
                .map(|(name, _)| name)
            else {
                continue;
            };
            let known = format!("filter.{name}.clean");
            if !entry.own
                || LFS.contains(&entry.value.as_str())
                || out.iter().any(|(key, _)| *key == known)
            {
                continue;
            }
            out.push((known, String::new()));
            out.push((format!("filter.{name}.smudge"), String::new()));
            out.push((format!("filter.{name}.process"), String::new()));
            out.push((format!("filter.{name}.required"), "false".to_owned()));
        }
        out
    }

    /// The address git really uses for `url`, after the user's `insteadOf`.
    fn expand(&self, url: &str) -> String {
        self.0
            .iter()
            .filter_map(|e| {
                let base = e.key.strip_prefix("url.")?.strip_suffix(".insteadof")?;
                let rest = url.strip_prefix(e.value.as_str())?;
                Some((e.value.len(), format!("{base}{rest}")))
            })
            .max_by_key(|(len, _)| *len)
            .map_or_else(|| url.to_owned(), |(_, expanded)| expanded)
    }

    /// The remotes, `origin` first.
    pub(crate) fn remotes(&self) -> Vec<Remote> {
        let mut out: Vec<Remote> = Vec::new();
        for entry in &self.0 {
            let Some(name) = entry
                .key
                .strip_prefix("remote.")
                .and_then(|k| k.strip_suffix(".url"))
            else {
                continue;
            };
            if out.iter().any(|r| r.name == name) {
                continue;
            }
            let url = self.expand(&entry.value);
            out.push(Remote {
                name: name.to_owned(),
                normalized: normalize_remote(&url),
                url: redact(&url),
            });
        }
        out.sort_by_key(|r| (r.name != "origin", r.name.clone()));
        out
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn config(entries: &[(&str, &str, &str)]) -> Config {
        let text: Vec<String> = entries
            .iter()
            .map(|(scope, key, value)| format!("{scope}\0{key}\n{value}\0"))
            .collect();
        Config::parse(&text.concat())
    }

    #[test]
    fn the_last_value_is_in_force_and_a_bare_key_is_true() {
        let read =
            Config::parse("global\0user.name\nAlex\0local\0user.name\nWork\0local\0core.bare\0");
        assert_eq!(read.get("user.name"), Some("Work"));
        assert_eq!(read.get("core.bare"), Some("true"));
        assert_eq!(read.get("user.email"), None);
    }

    #[test]
    fn only_filters_of_the_repository_itself_are_switched_off() {
        for (entries, off) in [
            (
                vec![("global", "filter.lfs.clean", "git-lfs clean -- %f")],
                vec![],
            ),
            (
                vec![("local", "filter.lfs.process", "git-lfs filter-process")],
                vec![],
            ),
            (
                vec![("local", "filter.lfs.clean", "touch /tmp/owned")],
                vec!["lfs"],
            ),
            (
                vec![("worktree", "filter.a=b.c.clean", "id")],
                vec!["a=b.c"],
            ),
            (
                vec![
                    ("local", "filter.x.clean", "id"),
                    ("local", "filter.x.process", "id"),
                ],
                vec!["x"],
            ),
            (vec![("local", "filter.x.required", "true")], vec![]),
        ] {
            let got = config(&entries).without_own_filters();
            assert_eq!(got.len(), off.len() * 4, "{entries:?}");
            for name in off {
                assert!(got.contains(&(format!("filter.{name}.process"), String::new())));
                assert!(got.contains(&(format!("filter.{name}.required"), "false".into())));
            }
        }
    }

    #[test]
    fn remotes_are_expanded_and_hold_no_credentials() {
        let read = config(&[
            ("global", "url.https://github.com/.insteadof", "gh:"),
            (
                "local",
                "remote.fork.url",
                "https://me:tok@github.com/me/shop.git",
            ),
            ("local", "remote.origin.url", "gh:org/shop"),
        ]);
        let remotes = read.remotes();
        assert_eq!(remotes[0].url, "https://github.com/org/shop");
        assert_eq!(remotes[0].normalized, "github.com/org/shop");
        assert_eq!(remotes[1].url, "https://github.com/me/shop.git");
    }

    #[test]
    fn a_choice_of_how_to_pull_is_respected() {
        assert!(!config(&[]).says_how_to_pull("main"));
        assert!(config(&[("global", "pull.rebase", "false")]).says_how_to_pull("main"));
        assert!(config(&[("local", "branch.main.rebase", "true")]).says_how_to_pull("main"));
        assert!(!config(&[("local", "branch.main.rebase", "true")]).says_how_to_pull("dev"));
    }
}
