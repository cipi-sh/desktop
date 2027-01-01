//! When to look at which site.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::report::Cause;

const HOUR: u64 = 3600;
/// A change is often followed by another: `composer update`, then a commit.
const QUIET: u64 = 5 * 60;

/// How the user wants to be looked after.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Watch {
    /// Look at the sites without being asked.
    pub on: bool,
    /// Hours between two looks at the same site.
    pub every: u32,
    /// Look also when the packages, the settings or the code change.
    pub changes: bool,
    /// Tell of what is new with a notification.
    pub tell: bool,
    /// The sites to leave out.
    pub skip: Vec<String>,
    /// The public address of a site, to ask that one too.
    pub addresses: BTreeMap<String, String>,
}

impl Default for Watch {
    fn default() -> Self {
        Self {
            on: false,
            every: 6,
            changes: true,
            tell: true,
            skip: Vec::new(),
            addresses: BTreeMap::new(),
        }
    }
}

/// What is known of a site, to choose the next.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Seen {
    /// Its name.
    pub site: String,
    /// What [`mark`] says of it now.
    pub mark: String,
    /// When it was last looked at, and what the mark was. Nothing if never.
    pub last: Option<(u64, String)>,
}

/// The site to look at now: one never looked at, then one that changed, then
/// the one that waits the longest.
pub fn next<'a>(watch: &Watch, sites: &'a [Seen], now: u64) -> Option<(&'a str, Cause)> {
    if !watch.on {
        return None;
    }
    let every = u64::from(watch.every.max(1)) * HOUR;
    let wanted = || sites.iter().filter(|s| !watch.skip.contains(&s.site));
    if let Some(never) = wanted().find(|s| s.last.is_none()) {
        return Some((&never.site, Cause::Time));
    }
    let past = || wanted().filter_map(|s| Some((s, s.last.as_ref()?)));
    if watch.changes {
        let changed = past().find(|(s, (at, mark))| *mark != s.mark && at + QUIET <= now);
        if let Some((site, _)) = changed {
            return Some((&site.site, Cause::Change));
        }
    }
    past()
        .filter(|(_, (at, _))| at + every <= now)
        .min_by_key(|(_, (at, _))| *at)
        .map(|(s, _)| (s.site.as_str(), Cause::Time))
}

/// What tells that a site changed: when its packages, its settings, its
/// plugins or its last commit did. Looks at no content. May block.
pub fn mark(root: &Path) -> String {
    let mut digest = Sha256::new();
    for path in [
        "composer.lock",
        "package-lock.json",
        ".env",
        "wp-config.php",
        "wp-includes/version.php",
        "wp-content/plugins",
        "wp-content/themes",
        "config/checkpoint.php",
        ".git/logs/HEAD",
    ] {
        digest.update(path.as_bytes());
        if let Ok(meta) = std::fs::metadata(root.join(path)) {
            let changed = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            digest.update(changed.to_le_bytes());
            digest.update(meta.len().to_le_bytes());
        }
    }
    hex::encode(digest.finalize()).chars().take(16).collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn seen(site: &str, mark: &str, last: Option<(u64, &str)>) -> Seen {
        Seen {
            site: site.to_owned(),
            mark: mark.to_owned(),
            last: last.map(|(at, mark)| (at, mark.to_owned())),
        }
    }

    #[test]
    fn chooses_what_needs_it_most() {
        let on = Watch {
            on: true,
            ..Watch::default()
        };
        let now = 100 * HOUR;
        let old = seen("old", "a", Some((now - 9 * HOUR, "a")));
        let older = seen("older", "a", Some((now - 20 * HOUR, "a")));
        let changed = seen("changed", "b", Some((now - HOUR, "a")));
        let changing = seen("changing", "b", Some((now - 60, "a")));
        let never = seen("never", "a", None);
        let all = [
            old.clone(),
            older.clone(),
            changed.clone(),
            changing.clone(),
            never.clone(),
        ];
        assert_eq!(next(&Watch::default(), &all, now), None);
        assert_eq!(next(&on, &all, now), Some(("never", Cause::Time)));
        assert_eq!(
            next(&on, all.get(..4).unwrap(), now),
            Some(("changed", Cause::Change))
        );
        let still = Watch {
            changes: false,
            ..on.clone()
        };
        assert_eq!(
            next(&still, all.get(..4).unwrap(), now),
            Some(("older", Cause::Time))
        );
        assert_eq!(next(&on, &[changing], now), None);
        let skips = Watch {
            skip: vec!["never".to_owned()],
            ..on
        };
        assert_eq!(next(&skips, &[never], now), None);
    }

    #[test]
    fn a_change_changes_the_mark() {
        let dir = tempfile::tempdir().unwrap();
        let before = mark(dir.path());
        assert_eq!(before, mark(dir.path()));
        std::fs::write(dir.path().join(".env"), "A=1").unwrap();
        assert_ne!(before, mark(dir.path()));
    }
}
