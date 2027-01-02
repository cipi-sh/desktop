//! All the files of a site: what is where, and what is tied to what.

use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use ignore::WalkBuilder;
use rayon::prelude::*;

use crate::composer::Composer;
use crate::file::{read, Said};
use crate::lang::{Family, Lang};
use crate::model::{Def, Kind};

/// The folders that hold the work of others.
const NOT_OURS: &[&str] = &[
    ".git",
    "node_modules",
    "vendor",
    ".svn",
    ".hg",
    ".idea",
    "target",
    "dist",
];
/// A site can have more files than anybody reads.
const FILES: usize = 60_000;
/// How long what is known of the disk is believed.
const FRESH: Duration = Duration::from_secs(3);

/// A definition: its file, and which one it is.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Place {
    /// The path from the top of the site.
    pub path: Arc<str>,
    /// The index in the file.
    pub def: usize,
}

/// How a file was when it was read.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Stamp {
    Disk(Option<SystemTime>, u64),
    /// Not saved yet: what is in the editor.
    Open(u64),
}

/// A file that was read.
#[derive(Debug)]
pub struct Entry {
    stamp: Stamp,
    /// What it defines.
    pub defs: Vec<Def>,
    /// The languages it can share with.
    pub family: Family,
    /// Part of the site, and not of what it is made with.
    pub ours: bool,
}

/// A site.
pub struct Project {
    /// Its folder.
    pub root: PathBuf,
    files: HashMap<Arc<str>, Entry>,
    /// Definitions by short name.
    names: HashMap<String, Vec<Place>>,
    /// Classes, functions and constants by full name; of PHP, in small letters.
    full: HashMap<String, Vec<Place>>,
    /// Who is tied to a class, by the last piece of its name in small letters.
    below: HashMap<String, Vec<Place>>,
    /// What Composer knows.
    pub composer: Composer,
    composer_stamp: Option<SystemTime>,
    /// The classes of the packages, once somebody asks for them.
    packages: Option<Arc<Vec<String>>>,
    /// What was looked for outside and is not there.
    missing: HashSet<String>,
    helpers: bool,
    open: HashMap<Arc<str>, String>,
    checked: Option<Instant>,
    said: HashMap<Arc<str>, (Stamp, Arc<Said>)>,
    pool: Option<rayon::ThreadPool>,
    /// The files of a module, once they are found.
    pub(crate) modules: HashMap<(Family, String), Vec<String>>,
    /// There were more files than are read.
    pub cut: bool,
    /// How many classes are being gone down from, one in the other.
    pub(crate) depth: usize,
}

/// The last piece of a name: of PHP, of a module, of a path.
pub fn last(name: &str) -> &str {
    name.rsplit(['\\', '#']).next().unwrap_or(name)
}

fn hash(text: &str) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut hasher);
    hasher.finish()
}

fn stamp(path: &Path) -> Option<Stamp> {
    let about = std::fs::metadata(path)
        .ok()
        .filter(std::fs::Metadata::is_file)?;
    Some(Stamp::Disk(about.modified().ok(), about.len()))
}

impl Project {
    /// A site nobody has read yet.
    pub fn new(root: impl Into<PathBuf>) -> Self {
        // Code that is deep needs room: a text made of a thousand pieces is
        // a tree a thousand levels high.
        let pool = rayon::ThreadPoolBuilder::new()
            .stack_size(32 << 20)
            .thread_name(|n| format!("code-{n}"))
            .build()
            .ok();
        Self {
            root: root.into(),
            files: HashMap::new(),
            names: HashMap::new(),
            full: HashMap::new(),
            below: HashMap::new(),
            composer: Composer::default(),
            composer_stamp: None,
            packages: None,
            missing: HashSet::new(),
            helpers: false,
            open: HashMap::new(),
            checked: None,
            said: HashMap::new(),
            pool,
            modules: HashMap::new(),
            cut: false,
            depth: 0,
        }
    }

    /// Runs where there is room for deep code.
    pub(crate) fn roomy<T: Send>(&self, run: impl FnOnce() -> T + Send) -> T {
        match &self.pool {
            Some(pool) => pool.install(run),
            None => run(),
        }
    }

    // ── What is on the disk ─────────────────────────────────────────────

    /// What is in the editor and not on the disk.
    pub fn open(&mut self, open: HashMap<String, String>) {
        let open: HashMap<Arc<str>, String> =
            open.into_iter().map(|(p, t)| (Arc::from(p), t)).collect();
        if open == self.open {
            return;
        }
        let changed: Vec<Arc<str>> = open
            .iter()
            .filter(|(p, t)| self.open.get(*p) != Some(t))
            .map(|(p, _)| p.clone())
            .chain(self.open.keys().filter(|p| !open.contains_key(*p)).cloned())
            .collect();
        self.open = open;
        if self.checked.is_none() {
            return;
        }
        // Only these are another thing now: the rest is as it was.
        for path in changed {
            let now = match self.open.get(&path) {
                Some(text) => Some(Stamp::Open(hash(text))),
                None => stamp(&self.root.join(path.as_ref())),
            };
            let ours = !path.starts_with("vendor/") && !path.contains("node_modules/");
            let ours = self.files.get(&path).map_or(ours, |f| f.ours);
            let entry = now.and_then(|now| self.roomy(|| self.entry(&path, now, ours)));
            match entry {
                Some(entry) => self.files.insert(path, entry),
                None => self.files.remove(&path),
            };
        }
        self.index();
    }

    /// The text of a file, as the editor has it.
    pub fn text(&self, path: &str) -> Option<String> {
        if let Some(text) = self.open.get(path) {
            return Some(text.clone());
        }
        let bytes = std::fs::read(self.root.join(path)).ok()?;
        Some(String::from_utf8(bytes).unwrap_or_else(|e| {
            // As long as it was, so that places stay where they are.
            let bytes = e.into_bytes();
            bytes
                .iter()
                .map(|b| if b.is_ascii() { char::from(*b) } else { '?' })
                .collect()
        }))
    }

    fn walk(&self) -> (Vec<(String, bool)>, bool) {
        let wordpress = self.root.join("wp-includes").is_dir();
        let mut out: Vec<(String, bool)> = Vec::new();
        let mut known = HashSet::new();
        for everything in [false, true] {
            if everything && !wordpress {
                break;
            }
            let mut walk = WalkBuilder::new(&self.root);
            walk.hidden(true)
                .follow_links(false)
                .require_git(false)
                .git_ignore(!everything)
                .git_global(!everything)
                .git_exclude(!everything)
                .ignore(!everything)
                .parents(false)
                .filter_entry(|e| {
                    e.depth() == 0
                        || !e.file_type().is_some_and(|t| t.is_dir())
                        || !NOT_OURS.contains(&e.file_name().to_string_lossy().as_ref())
                });
            for found in walk.build().flatten() {
                if out.len() == FILES {
                    return (out, true);
                }
                if !found.file_type().is_some_and(|t| t.is_file()) {
                    continue;
                }
                let Ok(path) = found.path().strip_prefix(&self.root) else {
                    continue;
                };
                let path = path
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy())
                    .collect::<Vec<_>>()
                    .join("/");
                // Of what WordPress is made of only the PHP is asked for.
                let core = path.starts_with("wp-includes/") || path.starts_with("wp-admin/");
                let wanted = match Lang::of(&path) {
                    Some(lang) => !(core || everything) || lang == Lang::Php,
                    None => false,
                };
                if wanted && known.insert(path.clone()) {
                    out.push((path, !(everything || core)));
                }
            }
        }
        (out, false)
    }

    /// Reads what changed since the last time.
    pub fn refresh(&mut self) {
        if self.checked.is_some_and(|t| t.elapsed() < FRESH) {
            return;
        }
        let lock = self.root.join("vendor/composer/autoload_psr4.php");
        let json = self.root.join("composer.json");
        let when = |p: &Path| std::fs::metadata(p).and_then(|m| m.modified()).ok();
        let now = when(&lock).max(when(&json));
        if now != self.composer_stamp || self.checked.is_none() {
            self.composer = Composer::read(&self.root);
            self.composer_stamp = now;
            self.packages = None;
            self.missing.clear();
        }
        let (mut wanted, cut) = self.walk();
        self.cut = cut;
        // What was loaded from outside is looked at again too.
        let inside: HashSet<&str> = wanted.iter().map(|(p, _)| p.as_str()).collect();
        let outside: Vec<_> = self
            .files
            .iter()
            .filter(|(p, e)| !e.ours && !inside.contains(p.as_ref()))
            .map(|(p, _)| (p.to_string(), false))
            .collect();
        let unsaved: Vec<_> = self
            .open
            .keys()
            .filter(|p| !inside.contains(p.as_ref()) && Lang::of(p).is_some())
            .map(|p| {
                let ours = !p.starts_with("vendor/") && !p.contains("node_modules/");
                (p.to_string(), ours)
            })
            .collect();
        wanted.extend(unsaved);
        wanted.extend(outside);

        let read: Vec<_> = self.roomy(|| {
            wanted
                .par_iter()
                .filter_map(|(path, ours)| {
                    let now = match self.open.get(path.as_str()) {
                        Some(text) => Stamp::Open(hash(text)),
                        None => stamp(&self.root.join(path))?,
                    };
                    if self
                        .files
                        .get(path.as_str())
                        .is_some_and(|f| f.stamp == now)
                    {
                        return None;
                    }
                    Some((
                        Arc::<str>::from(path.as_str()),
                        self.entry(path, now, *ours)?,
                    ))
                })
                .collect()
        });
        let wanted: HashSet<&str> = wanted.iter().map(|(p, _)| p.as_str()).collect();
        let before = self.files.len();
        let root = &self.root;
        let open = &self.open;
        self.files.retain(|p, _| {
            wanted.contains(p.as_ref()) && (open.contains_key(p) || root.join(p.as_ref()).is_file())
        });
        if before != self.files.len() || !read.is_empty() {
            self.files.extend(read);
            self.index();
        }
        self.checked = Some(Instant::now());
    }

    /// Looks at the disk again at the next question.
    pub fn stale(&mut self) {
        self.checked = None;
    }

    fn entry(&self, path: &str, stamp: Stamp, ours: bool) -> Option<Entry> {
        let family = Lang::of(path)?.family();
        let text = self.text(path)?;
        Some(Entry {
            stamp,
            defs: read(path, &text, false).defs,
            family,
            ours,
        })
    }

    fn index(&mut self) {
        self.names.clear();
        self.full.clear();
        self.below.clear();
        self.missing.clear();
        self.modules.clear();
        let paths: Vec<Arc<str>> = self.files.keys().cloned().collect();
        for path in paths {
            self.enter(&path);
        }
    }

    fn enter(&mut self, path: &Arc<str>) {
        let Some(entry) = self.files.get(path) else {
            return;
        };
        for (index, def) in entry.defs.iter().enumerate() {
            let place = Place {
                path: path.clone(),
                def: index,
            };
            if !def.at.is_empty() {
                self.names
                    .entry(def.name.clone())
                    .or_default()
                    .push(place.clone());
            }
            if !def.full.is_empty() {
                let key = key(entry.family, &def.full);
                self.full.entry(key).or_default().push(place.clone());
            }
            for parent in &def.parents {
                let key = last(&parent.name).to_lowercase();
                self.below.entry(key).or_default().push(place.clone());
            }
        }
    }

    // ── What is known ───────────────────────────────────────────────────

    /// A file that was read.
    pub fn file(&self, path: &str) -> Option<&Entry> {
        self.files.get(path)
    }

    /// Every file, with what it defines.
    pub fn files(&self) -> impl Iterator<Item = (&Arc<str>, &Entry)> {
        self.files.iter()
    }

    /// A definition.
    pub fn def(&self, place: &Place) -> Option<&Def> {
        self.files.get(&place.path)?.defs.get(place.def)
    }

    /// The class a member is of.
    pub fn owner(&self, place: &Place) -> Option<Place> {
        self.def(place)?.inside.map(|def| Place {
            path: place.path.clone(),
            def,
        })
    }

    /// The members of a class, as it is written in one place.
    pub fn members(&self, class: &Place) -> Vec<Place> {
        let defs = self.files.get(&class.path).map(|f| f.defs.as_slice());
        defs.unwrap_or_default()
            .iter()
            .enumerate()
            .filter(|(_, d)| d.inside == Some(class.def))
            .map(|(def, _)| Place {
                path: class.path.clone(),
                def,
            })
            .collect()
    }

    /// Everything with a short name, in the languages of a family.
    pub fn named(&self, name: &str, family: Family) -> Vec<Place> {
        let all = self.names.get(name).map(Vec::as_slice).unwrap_or_default();
        all.iter()
            .filter(|p| self.files.get(&p.path).is_some_and(|f| f.family == family))
            .cloned()
            .collect()
    }

    /// Who may be tied to something with this name.
    pub fn below(&self, name: &str) -> Vec<Place> {
        let key = last(name).to_lowercase();
        self.below.get(&key).cloned().unwrap_or_default()
    }

    /// The parts of what has a full name, in languages that are not PHP.
    pub fn parts(&self, full: &str, family: Family) -> Vec<Place> {
        let all = self.full.get(&key(family, full));
        all.into_iter()
            .flatten()
            .filter(|p| self.files.get(&p.path).is_some_and(|f| f.family == family))
            .cloned()
            .collect()
    }

    /// The classes of the packages.
    pub fn packages(&mut self) -> Arc<Vec<String>> {
        if let Some(known) = &self.packages {
            return known.clone();
        }
        let found = Arc::new(self.composer.packages(&self.root));
        self.packages = Some(found.clone());
        found
    }

    /// What PHP would find under a full name: in the site, or where Composer
    /// says it is.
    pub fn php(&mut self, full: &str, wanted: fn(Kind) -> bool) -> Vec<Place> {
        let key = key(Family::Php, full);
        let find = |me: &Self| -> Vec<Place> {
            let all = me.full.get(&key).into_iter().flatten();
            let mut all: Vec<_> = all
                .filter(|p| me.def(p).is_some_and(|d| wanted(d.kind)))
                .filter(|p| {
                    me.files
                        .get(&p.path)
                        .is_some_and(|f| f.family == Family::Php)
                })
                .cloned()
                .collect();
            all.sort_by_key(|p| (me.files.get(&p.path).is_none_or(|f| !f.ours), p.path.len()));
            all
        };
        let found = find(self);
        if !found.is_empty() || self.missing.contains(&key) {
            return found;
        }
        if wanted(Kind::Class) {
            for path in self.composer.places(full) {
                self.load(&path);
            }
        } else if !self.helpers {
            self.helpers = true;
            for path in self.composer.files.clone() {
                self.load(&path);
            }
        }
        let found = find(self);
        if found.is_empty() {
            self.missing.insert(key);
        }
        found
    }

    /// Reads one file from outside of the site.
    pub fn load(&mut self, path: &str) {
        if self.files.contains_key(path) {
            return;
        }
        let Some(now) = stamp(&self.root.join(path)) else {
            return;
        };
        let ours = !path.starts_with("vendor/") && !path.contains("node_modules/");
        let entry = self.roomy(|| self.entry(path, now, ours));
        if let Some(entry) = entry {
            let path: Arc<str> = Arc::from(path);
            self.files.insert(path.clone(), entry);
            self.enter(&path);
            self.modules.clear();
        }
    }

    /// Everything a file says.
    pub fn said(&mut self, path: &str) -> Option<Arc<Said>> {
        let now = match self.open.get(path) {
            Some(text) => Stamp::Open(hash(text)),
            None => stamp(&self.root.join(path))?,
        };
        if let Some((_, said)) = self.said.get(path).filter(|(s, _)| *s == now) {
            return Some(said.clone());
        }
        let text = self.text(path)?;
        let said = Arc::new(self.roomy(|| read(path, &text, true)));
        if self.said.len() > 400 {
            self.said.clear();
        }
        self.said.insert(Arc::from(path), (now, said.clone()));
        Some(said)
    }

    /// The files of the site that have a word in them, and everything those
    /// say. `all` takes what the site is made with too.
    pub fn with(&mut self, words: &[String], families: &[Family]) -> Vec<Arc<str>> {
        let found: Vec<(Arc<str>, Stamp, Arc<Said>)> = self.roomy(|| {
            self.files
                .par_iter()
                .filter(|(_, f)| f.ours && families.contains(&f.family))
                .filter_map(|(path, file)| {
                    let text = self.text(path)?;
                    let has = words
                        .iter()
                        .any(|w| memchr::memmem::find(text.as_bytes(), w.as_bytes()).is_some());
                    if !has {
                        return None;
                    }
                    let known = self.said.get(path).filter(|(s, _)| *s == file.stamp);
                    let said = known.map_or_else(
                        || Arc::new(read(path, &text, true)),
                        |(_, said)| said.clone(),
                    );
                    Some((path.clone(), file.stamp.clone(), said))
                })
                .collect()
        });
        let mut paths: Vec<_> = found.iter().map(|(p, _, _)| p.clone()).collect();
        if self.said.len() > 2000 {
            self.said.clear();
        }
        for (path, stamp, said) in found {
            self.said.insert(path, (stamp, said));
        }
        paths.sort();
        paths
    }
}

fn key(family: Family, full: &str) -> String {
    if family == Family::Php {
        full.trim_start_matches('\\').to_lowercase()
    } else {
        full.to_owned()
    }
}
