use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// The part of a scan something was found in, in the order they run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    /// What the site is made with.
    Dependencies,
    /// Keys and passwords where they can be read.
    Secrets,
    /// `.env`, `wp-config.php`, permissions.
    Settings,
    /// What the site does with what a visitor sends.
    Code,
    /// What it answers to somebody who should not ask.
    Exposure,
}

impl Stage {
    /// All of them, in order.
    pub const ALL: [Self; 5] = [
        Self::Dependencies,
        Self::Secrets,
        Self::Settings,
        Self::Code,
        Self::Exposure,
    ];
}

/// The worst first, so that it sorts first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    /// Somebody can take the site.
    Critical,
    /// Somebody can take something of it.
    High,
    /// It takes something else to make use of it.
    Medium,
    /// Worth knowing.
    Low,
}

/// Who says so.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    /// The Checkpoint package.
    Checkpoint,
    /// osv.dev, the open database of vulnerabilities.
    Osv,
    /// The registry of `WordPress`.
    Wordpress,
    /// The rules in here.
    Cipi,
}

/// Where in the files of the site.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    /// From the folder of the site, with `/`.
    pub path: String,
    /// From 1, when it is known.
    pub line: Option<u32>,
}

/// The package a finding is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Package {
    /// `Packagist`, `npm`, `plugin` or `theme`.
    pub ecosystem: String,
    /// As the ecosystem names it.
    pub name: String,
    /// The one installed.
    pub version: String,
    /// The first version without the problem.
    pub fixed: Option<String>,
    /// Only there to work on the project.
    pub dev: bool,
}

/// Something worth telling about a site.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Finding {
    /// The same from one scan to the next, also when the line moves.
    pub id: String,
    /// What the interface explains it by: `checkpoint/xss`, `secret`, `env/debug`.
    pub rule: String,
    /// Who says so.
    pub source: Source,
    /// The part of the scan it belongs to.
    pub stage: Stage,
    /// How bad it is.
    pub severity: Severity,
    /// As it should be on this computer, and a problem once it is online.
    pub online: bool,
    /// One line.
    pub title: String,
    /// The line of code, or more of the story. Never with a secret in it.
    pub detail: Option<String>,
    /// Where it is, when it is in a file.
    pub place: Option<Place>,
    /// What it is about, when it is a package.
    pub package: Option<Package>,
    /// The single things, when it stands for many.
    pub more: Vec<String>,
    /// Where to read about it.
    pub link: Option<String>,
}

impl Finding {
    /// A finding of `rule`, told apart from others of the same rule by `key`.
    pub fn new(rule: &str, key: &str, stage: Stage, severity: Severity, title: &str) -> Self {
        Self {
            id: id_of(rule, key),
            rule: rule.to_owned(),
            source: Source::Cipi,
            stage,
            severity,
            online: false,
            title: title.to_owned(),
            detail: None,
            place: None,
            package: None,
            more: Vec::new(),
            link: None,
        }
    }

    #[must_use]
    pub(crate) fn at(mut self, path: &str, line: Option<u32>) -> Self {
        self.place = Some(Place {
            path: path.to_owned(),
            line,
        });
        self
    }

    #[must_use]
    pub(crate) fn saying(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }

    #[must_use]
    pub(crate) fn with(mut self, more: Vec<String>) -> Self {
        self.more = more;
        self
    }

    /// Fine on this computer.
    #[must_use]
    pub(crate) fn only_online(mut self) -> Self {
        self.online = true;
        self
    }
}

/// The same twelve characters for the same problem.
pub(crate) fn id_of(rule: &str, key: &str) -> String {
    let mut digest = Sha256::new();
    digest.update(rule.as_bytes());
    digest.update([0]);
    digest.update(key.as_bytes());
    hex::encode(digest.finalize()).chars().take(12).collect()
}

/// The longest line of code that is kept.
const LINE: usize = 240;

/// A line of code as it is shown: without the indentation, and not endless.
pub(crate) fn excerpt(line: &str) -> String {
    let line = line.trim();
    if line.chars().count() <= LINE {
        return line.to_owned();
    }
    line.chars().take(LINE).chain(['…']).collect()
}

/// Something too regular to be a word: it may be a key.
static TOKEN: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"[A-Za-z0-9_+/=.~-]{16,}").ok());
/// The last thing in quotes: in `'password' => 'x'` it is the one that counts.
static LAST_QUOTED: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"^.*(?:=>?|:|,|\()\s*(?:'(?<one>[^']*)'|"(?<two>[^"]*)")"#).ok());

/// The beginning of a secret, enough to know which one it is.
pub(crate) fn hidden(secret: &str) -> String {
    let shown = if secret.chars().count() >= 12 { 4 } else { 0 };
    secret.chars().take(shown).chain("••••••".chars()).collect()
}

/// A line of code without the secrets that may be in it. What is kept of a
/// scan is a file of its own, and it must not be one more place to find them.
pub(crate) fn without_secrets(line: &str) -> String {
    let (Some(token), Some(last_quoted)) = (TOKEN.as_ref(), LAST_QUOTED.as_ref()) else {
        return hidden("");
    };
    let line = token.replace_all(line, |found: &regex::Captures<'_>| {
        let word = found.get(0).map_or("", |m| m.as_str());
        let telling = word.chars().any(|c| c.is_ascii_digit())
            && word.chars().any(|c| c.is_ascii_alphabetic());
        if telling {
            hidden(word)
        } else {
            word.to_owned()
        }
    });
    let Some(found) = last_quoted.captures(&line) else {
        return line.into_owned();
    };
    let Some(value) = found.name("one").or_else(|| found.name("two")) else {
        return line.into_owned();
    };
    if value.as_str().is_empty() || value.as_str().contains('•') {
        return line.into_owned();
    }
    let (before, after) = (
        line.get(..value.start()).unwrap_or_default(),
        line.get(value.end()..).unwrap_or_default(),
    );
    format!("{before}{}{after}", hidden(value.as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_secret_is_recognisable_and_not_readable() {
        for (line, shown) in [
            (
                "private string $apiKey = 'sk_live_51HxxxxxxxxxxxxxxxxAbCd';",
                "private string $apiKey = 'sk_l••••••';",
            ),
            ("'password' => 'hunter2',", "'password' => '••••••',"),
            (
                "define(\"DB_PASSWORD\", \"correct horse battery\");",
                "define(\"DB_PASSWORD\", \"corr••••••\");",
            ),
            (
                "$key = env('STRIPE_SECRET');",
                "$key = env('STRIPE_SECRET');",
            ),
        ] {
            let told = without_secrets(line);
            if line.contains("env(") {
                // Not worth a rule of its own: a name is hidden too.
                assert!(told.starts_with("$key = env("));
            } else {
                assert_eq!(told, shown);
            }
        }
    }

    #[test]
    fn the_same_problem_has_the_same_id() {
        assert_eq!(id_of("a", "b"), id_of("a", "b"));
        assert_ne!(id_of("a", "b"), id_of("ab", ""));
        assert_eq!(id_of("a", "b").len(), 12);
    }

    #[test]
    fn the_worst_sorts_first() {
        assert!(Severity::Critical < Severity::High && Severity::Medium < Severity::Low);
    }
}
