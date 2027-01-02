//! The errors in the logs, each once.

use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use rayon::prelude::*;
use serde::Serialize;

use crate::app::App;
use crate::logs::{self, Entry, Level, Source, Thrown, Whose};

/// The same error, however many times it happened.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Fault {
    /// What makes it the same: for a list, and to hide it.
    pub key: String,
    /// The site it is of.
    pub site: String,
    /// What was thrown, the last time.
    pub thrown: Thrown,
    /// How bad, at its worst.
    pub level: Level,
    /// How many times.
    pub count: u32,
    /// The first time that is in the log.
    pub first: Option<i64>,
    /// The last one.
    pub last: Option<i64>,
    /// When, at most the last fifty times.
    pub times: Vec<i64>,
    /// The log with the last one.
    pub source: PathBuf,
    /// Its name from the top of the site.
    pub source_name: String,
    /// More sites write in that log.
    pub shared: bool,
    /// And where in it.
    pub offset: u64,
}

const TIMES: usize = 50;
/// What is read of the end of each log.
const BYTES: u64 = 1024 * 1024;

/// How a log was when it was read: its size, and when it was written.
type Stamp = (u64, i64);
type Read = HashMap<PathBuf, (Stamp, Arc<Vec<Fault>>)>;

/// The errors of many sites, read again only when a log changed.
#[derive(Debug, Default)]
pub struct Faults {
    read: Mutex<Read>,
}

/// A site to look at.
#[derive(Debug, Clone)]
pub struct Site {
    /// Its name.
    pub name: String,
    /// Its folder.
    pub root: PathBuf,
    /// Folders of Cipi with other logs of it.
    pub beside: Vec<PathBuf>,
}

impl Faults {
    /// The errors of `sites` since `since`, the last to happen first. `shared`
    /// are the logs they write in together.
    #[must_use]
    pub fn of(&self, sites: &[Site], shared: &[Source], since: i64) -> Vec<Fault> {
        let names: Vec<(String, PathBuf)> = sites
            .iter()
            .map(|s| (s.name.clone(), s.root.clone()))
            .collect();
        let logs: Vec<(Option<&Site>, Source)> = sites
            .par_iter()
            .flat_map_iter(|site| {
                let logs = App::of(&site.root).logs(&site.root, &site.beside);
                logs.into_iter().map(move |log| (Some(site), log))
            })
            .chain(shared.par_iter().map(|log| (None, log.clone())))
            .filter(|(_, log)| log.at >= since)
            .collect();
        let read: Vec<Arc<Vec<Fault>>> = logs
            .par_iter()
            .map(|(site, log)| self.in_log(*site, &names, log))
            .collect();
        let mut all: HashMap<String, Fault> = HashMap::new();
        for fault in read.iter().flat_map(|faults| faults.iter()) {
            merge(&mut all, fault.clone());
        }
        let mut found: Vec<Fault> = all
            .into_values()
            .filter(|f| f.last.is_none_or(|at| at >= since))
            .collect();
        for fault in &mut found {
            if since > 0 {
                let all = fault.times.len();
                fault.times.retain(|at| *at >= since);
                // Beyond the times kept there is only how many they were.
                if fault.count as usize <= TIMES || fault.times.len() < all {
                    fault.count = u32::try_from(fault.times.len()).unwrap_or(u32::MAX).max(1);
                }
            }
        }
        found.sort_by(|a, b| (b.last, b.count, &a.key).cmp(&(a.last, a.count, &b.key)));
        found
    }

    fn in_log(
        &self,
        site: Option<&Site>,
        names: &[(String, PathBuf)],
        source: &Source,
    ) -> Arc<Vec<Fault>> {
        let stamp = (source.bytes, source.at);
        let held = || self.read.lock().unwrap_or_else(PoisonError::into_inner);
        // A shared log is read with the sites there are to look at: with
        // others, its entries are of others.
        if let (Some(_), Some((was, faults))) = (site, held().get(&source.path)) {
            if *was == stamp {
                return Arc::clone(faults);
            }
        }
        let whose = site.map_or(Whose::Shared(names), |s| Whose::Of(&s.root));
        let faults = logs::read(whose, &source.path, None, BYTES)
            .map(|log| group(site.map(|s| s.name.as_str()), source, &log.entries))
            .unwrap_or_default();
        let faults = Arc::new(faults);
        if site.is_none() {
            return faults;
        }
        held().insert(source.path.clone(), (stamp, Arc::clone(&faults)));
        faults
    }
}

fn merge(all: &mut HashMap<String, Fault>, one: Fault) {
    let Some(known) = all.get_mut(&one.key) else {
        all.insert(one.key.clone(), one);
        return;
    };
    known.count += one.count;
    known.level = known.level.max(one.level);
    known.first = [known.first, one.first].into_iter().flatten().min();
    known.times.extend(one.times);
    known.times.sort_unstable_by(|a, b| b.cmp(a));
    known.times.truncate(TIMES);
    if one.last > known.last {
        known.last = one.last;
        known.thrown = one.thrown;
        known.source = one.source;
        known.source_name = one.source_name;
        known.shared = one.shared;
        known.offset = one.offset;
    }
}

/// The errors among `entries`, which go from the last to the first.
fn group(site: Option<&str>, source: &Source, entries: &[Entry]) -> Vec<Fault> {
    let mut all = HashMap::new();
    for entry in entries {
        let (Some(thrown), Some(site)) = (&entry.thrown, site.or(entry.site.as_deref())) else {
            continue;
        };
        if entry.level < Level::Error {
            continue;
        }
        merge(
            &mut all,
            Fault {
                key: key(site, thrown),
                site: site.to_owned(),
                thrown: thrown.clone(),
                level: entry.level,
                count: 1,
                first: entry.at,
                last: entry.at,
                times: entry.at.into_iter().collect(),
                source: source.path.clone(),
                source_name: source.name.clone(),
                shared: entry.site.is_some(),
                offset: entry.offset,
            },
        );
    }
    all.into_values().collect()
}

/// Two errors are the same when they are of the same class, from the same
/// line, and say the same but for the numbers and what is in quotes.
fn key(site: &str, thrown: &Thrown) -> String {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    site.hash(&mut hash);
    thrown.class.hash(&mut hash);
    thrown.file.hash(&mut hash);
    thrown.line.hash(&mut hash);
    shape(&thrown.message).hash(&mut hash);
    format!("{:016x}", hash.finish())
}

fn shape(message: &str) -> String {
    let mut out = String::new();
    let mut quoted: Option<char> = None;
    for c in message.chars().take(600) {
        if let Some(end) = quoted {
            if c == end {
                quoted = None;
                out.push(c);
            }
            continue;
        }
        match c {
            '"' | '\'' | '`' | '“' => {
                // An apostrophe is not a quote: there is a letter before it.
                let word = c == '\'' && out.chars().last().is_some_and(char::is_alphanumeric);
                out.push(c);
                if !word {
                    quoted = Some(if c == '“' { '”' } else { c });
                }
            }
            '0'..='9' => {
                if !out.ends_with('0') {
                    out.push('0');
                }
            }
            _ => out.push(c),
        }
    }
    out
}

/// One entry of a log, as [`Fault::offset`] names it.
///
/// # Errors
/// The file could not be read.
pub fn at(whose: Whose<'_>, path: &Path, offset: u64) -> std::io::Result<Option<Entry>> {
    // An entry is at most what a page of a log is.
    let log = logs::read(
        whose,
        path,
        Some(offset.saturating_add(256 * 1024)),
        256 * 1024 + 1,
    )?;
    Ok(log.entries.into_iter().find(|e| e.offset == offset))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    fn site(log: &str) -> (tempfile::TempDir, Site) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("artisan"), "").unwrap();
        let logs = dir.path().join("storage/logs");
        std::fs::create_dir_all(&logs).unwrap();
        std::fs::write(logs.join("laravel.log"), log).unwrap();
        let root = dir.path().to_owned();
        let site = Site {
            name: "shop".to_owned(),
            root,
            beside: Vec::new(),
        };
        (dir, site)
    }

    fn line(hour: u32, order: u32, at: &str) -> String {
        format!(
            "[2020-01-02 {hour:02}:00:00] local.ERROR: Payment refused for order {order} {{\"exception\":\"[object] (App\\\\Refused(code: 0): Payment refused for order {order} at {at}:18)\"}} \n"
        )
    }

    #[test]
    fn the_same_error_is_one() {
        let text = [
            line(9, 12, "app/Pay.php"),
            line(10, 13, "app/Pay.php"),
            line(11, 14, "app/Other.php"),
            "[2020-01-02 12:00:00] local.INFO: all good \n".to_owned(),
        ]
        .concat();
        let (_dir, site) = site(&text);
        let faults = Faults::default();
        let found = faults.of(std::slice::from_ref(&site), &[], 0);
        assert_eq!(found.len(), 2);
        let (last, twice) = (found.first().unwrap(), found.get(1).unwrap());
        assert_eq!(last.thrown.file, "app/Other.php");
        assert_eq!((twice.count, twice.times.len()), (2, 2));
        assert_eq!(twice.thrown.class, "App\\Refused");
        assert_eq!(twice.thrown.message, "Payment refused for order 13");
        let entry = at(Whose::Of(&site.root), &twice.source, twice.offset)
            .unwrap()
            .unwrap();
        assert!(entry.message.ends_with("order 13"));
        // Since eleven, only the last is left.
        let since = last.last.unwrap();
        assert_eq!(faults.of(std::slice::from_ref(&site), &[], since).len(), 1);
    }

    #[test]
    fn a_log_is_read_again_when_it_grows() {
        let (_dir, site) = site(&line(9, 1, "app/Pay.php"));
        let faults = Faults::default();
        assert_eq!(faults.of(std::slice::from_ref(&site), &[], 0).len(), 1);
        let path = site.root.join("storage/logs/laravel.log");
        let more = std::fs::read_to_string(&path).unwrap() + &line(10, 1, "app/New.php");
        std::fs::write(path, more).unwrap();
        assert_eq!(faults.of(std::slice::from_ref(&site), &[], 0).len(), 2);
    }

    #[test]
    fn what_changes_each_time_does_not_count() {
        assert_eq!(shape("User 12 not found"), shape("User 7001 not found"));
        assert_eq!(
            shape("No query results for \"a\""),
            shape("No query results for \"bcd\"")
        );
        assert_ne!(shape("Can't read"), shape("Can't write"));
    }
}
