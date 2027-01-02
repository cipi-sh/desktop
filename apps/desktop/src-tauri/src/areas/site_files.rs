//! The files of a local site, for the editor: listing, reading, writing and
//! searching. Every path is relative to the folder of the site and goes
//! through [`site_env::inside`], so nothing outside it is reached.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use ignore::WalkBuilder;
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};

use super::{blocking, site_env};
use crate::error::GuiError;

/// A text longer than this is not for an editor.
const TEXT: u64 = 4 * 1024 * 1024;
/// An image longer than this is not shown.
const BYTES: u64 = 64 * 1024 * 1024;
/// How many files the "go to file" list holds.
const PATHS: usize = 30_000;
/// How many lines a search finds.
const HITS: usize = 2_000;
/// How much of a line a search shows.
const LINE: usize = 240;

/// Folders a search leaves alone: others wrote what is in them.
const NOT_OURS: [&str; 6] = [".git", "node_modules", "vendor", ".svn", ".hg", ".idea"];

fn err(code: &str, message: impl Into<String>) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.into(),
    }
}

/// What went wrong with the file `name`, in words.
fn wrong(name: &str) -> impl Fn(std::io::Error) -> GuiError + '_ {
    move |e| match e.kind() {
        std::io::ErrorKind::NotFound => err("not_found", format!("{name} is not there any more.")),
        std::io::ErrorKind::PermissionDenied => {
            err("denied", format!("This user may not open {name}."))
        }
        std::io::ErrorKind::AlreadyExists => err("exists", format!("There is already a {name}.")),
        _ => err("internal", format!("{name}: {e}")),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Folder,
    File,
}

/// A row of the tree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    name: String,
    /// From the folder of the site, with `/` between folders.
    path: String,
    kind: Kind,
    size: u64,
}

/// A text, and the stamp to give back when saving it.
#[derive(Debug, Serialize)]
pub struct Text {
    text: String,
    stamp: String,
}

/// Which version of a file this is: another one has another stamp.
fn stamp(meta: &std::fs::Metadata) -> String {
    let at = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_nanos());
    format!("{}-{at}", meta.len())
}

fn joined(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_owned()
    } else {
        format!("{folder}/{name}")
    }
}

fn tidy(path: &str) -> &str {
    path.trim_matches('/')
}

/// What is in `folder`, folders first, as an editor lists them.
fn list(root: &Path, folder: &str) -> Result<Vec<Entry>, GuiError> {
    let folder = tidy(folder);
    let at = site_env::inside(root, folder)?;
    let mut out = Vec::new();
    for found in std::fs::read_dir(at).map_err(wrong(folder))? {
        let Ok(found) = found else { continue };
        let name = found.file_name().to_string_lossy().into_owned();
        if matches!(name.as_str(), ".git" | ".DS_Store") {
            continue;
        }
        // Through links, as the files of a theme are often linked in place.
        let Ok(meta) = std::fs::metadata(found.path()).or_else(|_| found.metadata()) else {
            continue;
        };
        out.push(Entry {
            path: joined(folder, &name),
            kind: if meta.is_dir() {
                Kind::Folder
            } else {
                Kind::File
            },
            size: meta.len(),
            name,
        });
    }
    out.sort_by_cached_key(|e| (e.kind == Kind::File, e.name.to_lowercase()));
    Ok(out)
}

fn is_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8_000).any(|b| *b == 0)
}

fn read(root: &Path, path: &str) -> Result<Text, GuiError> {
    let at = site_env::inside(root, path)?;
    let meta = std::fs::metadata(&at).map_err(wrong(path))?;
    if meta.is_dir() {
        return Err(err("invalid", format!("{path} is a folder.")));
    }
    if meta.len() > TEXT {
        return Err(err("too_big", "This file is too large to edit here."));
    }
    let bytes = std::fs::read(&at).map_err(wrong(path))?;
    if is_binary(&bytes) {
        return Err(err("binary", "This file is not text."));
    }
    let text = String::from_utf8(bytes)
        .map_err(|_| err("binary", "This file is not in UTF-8, so it is left alone."))?;
    Ok(Text {
        text,
        stamp: stamp(&meta),
    })
}

/// Puts `bytes` in place of the file in one go: a crash leaves the old file or
/// the new one. With a `known` stamp, a file changed since is not overwritten.
fn write(root: &Path, path: &str, bytes: &[u8], known: Option<&str>) -> Result<String, GuiError> {
    let at = site_env::inside(root, path)?;
    let before = std::fs::metadata(&at).ok();
    if let (Some(known), now) = (known, before.as_ref().map(stamp)) {
        if now.as_deref() != Some(known) {
            return Err(err(
                "changed",
                format!("{path} was changed by something else since you opened it."),
            ));
        }
    }
    let name = at
        .file_name()
        .ok_or_else(|| err("invalid", "Give the file a name."))?
        .to_string_lossy()
        .into_owned();
    let part = at.with_file_name(format!(".{name}.cipi-{}", std::process::id()));
    let put = || -> std::io::Result<()> {
        let mut file = std::fs::File::create(&part)?;
        file.write_all(bytes)?;
        if let Some(before) = &before {
            file.set_permissions(before.permissions())?;
        }
        file.sync_all()?;
        std::fs::rename(&part, &at)
    };
    if let Err(e) = put() {
        let _ = std::fs::remove_file(&part);
        return Err(wrong(path)(e));
    }
    let after = std::fs::metadata(&at).map_err(wrong(path))?;
    Ok(stamp(&after))
}

/// A new, empty file or folder, with the folders on the way to it.
fn make(root: &Path, path: &str, kind: Kind) -> Result<(), GuiError> {
    let path = tidy(path);
    let mut folder = String::new();
    let mut parts = path.split('/').peekable();
    while let Some(part) = parts.next() {
        if part.is_empty() || part == "." || part == ".." {
            return Err(err("invalid", "That is not a name for a file."));
        }
        let next = joined(&folder, part);
        let at = site_env::inside(root, &next)?;
        let last = parts.peek().is_none();
        if last && kind == Kind::File {
            std::fs::File::create_new(&at).map_err(wrong(&next))?;
        } else if last || !at.is_dir() {
            std::fs::create_dir(&at).map_err(wrong(&next))?;
        }
        folder = next;
    }
    Ok(())
}

fn rename(root: &Path, from: &str, to: &str) -> Result<(), GuiError> {
    let (from, to) = (tidy(from), tidy(to));
    let old = site_env::inside(root, from)?;
    let new = site_env::inside(root, to)?;
    // Another case of the same name is the same file on most Macs.
    if new.exists() && old.canonicalize().ok() != new.canonicalize().ok() {
        return Err(err("exists", format!("There is already a {to}.")));
    }
    if new != old && new.starts_with(&old) {
        return Err(err("invalid", "A folder cannot go into itself."));
    }
    std::fs::rename(old, new).map_err(wrong(from))
}

/// The files worth opening: not those the project tells Git to ignore, except
/// `.env`, which everybody ignores and everybody edits.
fn paths(root: &Path) -> (Vec<String>, bool) {
    let mut out = Vec::new();
    for found in walker(root, false).build().flatten() {
        if !found.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if out.len() == PATHS {
            return (out, true);
        }
        if let Some(path) = relative(root, found.path()) {
            out.push(path);
        }
    }
    if let Ok(top) = list(root, "") {
        for entry in top {
            if entry.name.starts_with(".env") && !out.contains(&entry.path) {
                out.push(entry.path);
            }
        }
    }
    out.sort();
    (out, false)
}

fn relative(root: &Path, path: &Path) -> Option<String> {
    let parts: Vec<_> = path
        .strip_prefix(root)
        .ok()?
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect();
    Some(parts.join("/"))
}

fn walker(root: &Path, everything: bool) -> WalkBuilder {
    let mut walk = WalkBuilder::new(root);
    walk.hidden(false)
        .follow_links(false)
        .require_git(false)
        .git_ignore(!everything)
        .git_global(!everything)
        .git_exclude(!everything)
        .ignore(!everything)
        .parents(false)
        .filter_entry(move |e| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0
                || !e.file_type().is_some_and(|t| t.is_dir())
                || (name != ".git" && (everything || !NOT_OURS.contains(&name.as_ref())))
        });
    walk
}

/// What to look for in the files.
#[derive(Debug, Clone, Deserialize)]
pub struct Query {
    text: String,
    #[serde(default)]
    regex: bool,
    #[serde(default)]
    case: bool,
    #[serde(default)]
    word: bool,
    /// Only paths with one of these in them: `app/`, `*.vue`.
    #[serde(default)]
    only: Vec<String>,
    /// Also in `vendor`, `node_modules` and what Git ignores.
    #[serde(default)]
    everything: bool,
}

impl Query {
    fn pattern(&self) -> Result<Regex, GuiError> {
        let text = if self.regex {
            self.text.clone()
        } else {
            regex::escape(&self.text)
        };
        let text = if self.word {
            format!(r"\b(?:{text})\b")
        } else {
            text
        };
        RegexBuilder::new(&text)
            .case_insensitive(!self.case)
            .multi_line(true)
            .size_limit(4 * 1024 * 1024)
            .build()
            .map_err(|_| err("invalid", "That is not a valid regular expression."))
    }

    fn wants(&self, path: &str) -> bool {
        self.only.is_empty() || self.only.iter().any(|glob| fits(glob.trim(), path))
    }
}

/// Whether `path` is one `glob` means: `*.vue` by its ending, anything else by
/// being in it.
fn fits(glob: &str, path: &str) -> bool {
    match glob.strip_prefix('*') {
        Some(ending) => path.ends_with(ending),
        None => path.contains(glob.trim_start_matches("./").trim_end_matches('*')),
    }
}

/// A line with what was looked for. Columns count characters.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Hit {
    line: usize,
    column: usize,
    length: usize,
    text: String,
    /// Where the match is in `text`, which may be a part of the line.
    at: usize,
}

#[derive(Debug, Serialize)]
pub struct Found {
    files: Vec<FoundIn>,
    hits: usize,
    /// There is more than is listed.
    more: bool,
}

#[derive(Debug, Serialize)]
pub struct FoundIn {
    path: String,
    hits: Vec<Hit>,
}

/// The part of `line` around the match at `from..to`, in bytes.
fn excerpt(number: usize, line: &str, from: usize, to: usize) -> Option<Hit> {
    let before = line.get(..from)?;
    let found = line.get(from..to)?;
    let column = before.chars().count();
    let indent = line.chars().take_while(|c| c.is_whitespace()).count();
    let start = if column > LINE / 2 {
        column - LINE / 4
    } else {
        indent.min(column)
    };
    Some(Hit {
        line: number,
        column: column + 1,
        length: found.chars().count(),
        text: line.chars().skip(start).take(LINE).collect(),
        at: column - start,
    })
}

fn hits_in(pattern: &Regex, text: &str, room: usize) -> Vec<Hit> {
    let mut out = Vec::new();
    for (index, line) in text.lines().enumerate() {
        for found in pattern.find_iter(line) {
            if out.len() == room {
                return out;
            }
            if found.start() == found.end() {
                continue;
            }
            out.extend(excerpt(index + 1, line, found.start(), found.end()));
        }
    }
    out
}

fn search(root: &Path, query: &Query) -> Result<Found, GuiError> {
    let pattern = query.pattern()?;
    let mut out = Found {
        files: Vec::new(),
        hits: 0,
        more: false,
    };
    if query.text.is_empty() {
        return Ok(out);
    }
    for path in candidates(root, query) {
        let Ok(text) = read(root, &path) else {
            continue;
        };
        let hits = hits_in(&pattern, &text.text, HITS + 1 - out.hits);
        if hits.is_empty() {
            continue;
        }
        out.hits += hits.len();
        out.files.push(FoundIn { path, hits });
        if out.hits > HITS {
            out.more = true;
            break;
        }
    }
    out.files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

fn candidates(root: &Path, query: &Query) -> Vec<String> {
    let mut all: Vec<String> = walker(root, query.everything)
        .build()
        .flatten()
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()))
        .filter_map(|e| relative(root, e.path()))
        .filter(|p| query.wants(p))
        .collect();
    if !query.everything && root.join(".env").is_file() && query.wants(".env") {
        all.push(".env".to_owned());
        all.sort();
        all.dedup();
    }
    all
}

/// Puts `with` in place of every match in `files`. Returns how many there were.
fn replace(root: &Path, query: &Query, with: &str, files: &[String]) -> Result<usize, GuiError> {
    let pattern = query.pattern()?;
    let mut count = 0;
    for path in files {
        let Text { text, stamp } = read(root, path)?;
        let here = pattern.find_iter(&text).count();
        if here == 0 {
            continue;
        }
        // `$1` is a group only where the user wrote a pattern.
        let new = if query.regex {
            pattern.replace_all(&text, with)
        } else {
            pattern.replace_all(&text, regex::NoExpand(with))
        };
        write(root, path, new.as_bytes(), Some(&stamp))?;
        count += here;
    }
    Ok(count)
}

/// The folders open in the tree and the files open in tabs, as they are now.
#[derive(Debug, Serialize)]
pub struct Look {
    folders: BTreeMap<String, Option<Vec<Entry>>>,
    files: BTreeMap<String, Option<String>>,
}

fn look(root: &Path, folders: Vec<String>, files: Vec<String>) -> Look {
    Look {
        folders: folders
            .into_iter()
            .map(|folder| {
                let entries = list(root, &folder).ok();
                (folder, entries)
            })
            .collect(),
        files: files
            .into_iter()
            .map(|file| {
                let now = site_env::inside(root, &file)
                    .ok()
                    .and_then(|at| std::fs::metadata(at).ok())
                    .map(|meta| stamp(&meta));
                (file, now)
            })
            .collect(),
    }
}

async fn root(site: &str) -> Result<PathBuf, GuiError> {
    Ok(site_env::find(site).await?.root().to_path_buf())
}

/// The editor asks every couple of seconds while it is on screen, so that what
/// Git, a command or an assistant changed shows by itself.
#[tauri::command]
pub async fn site_files_look(
    site: String,
    folders: Vec<String>,
    files: Vec<String>,
) -> Result<Look, GuiError> {
    let root = root(&site).await?;
    blocking(move || Ok(look(&root, folders, files))).await
}

/// Every file worth opening, for "go to file".
#[derive(Debug, Serialize)]
pub struct Every {
    paths: Vec<String>,
    more: bool,
}

#[tauri::command]
pub async fn site_files_all(site: String) -> Result<Every, GuiError> {
    let root = root(&site).await?;
    blocking(move || {
        let (paths, more) = paths(&root);
        Ok(Every { paths, more })
    })
    .await
}

#[tauri::command]
pub async fn site_file_read(site: String, path: String) -> Result<Text, GuiError> {
    let root = root(&site).await?;
    blocking(move || read(&root, &path)).await
}

/// The bytes of a file, for a picture.
#[tauri::command]
pub async fn site_file_bytes(site: String, path: String) -> Result<Response, GuiError> {
    let root = root(&site).await?;
    blocking(move || {
        let at = site_env::inside(&root, &path)?;
        let meta = std::fs::metadata(&at).map_err(wrong(&path))?;
        if !meta.is_file() || meta.len() > BYTES {
            return Err(err("too_big", "This file is too large to show here."));
        }
        Ok(Response::new(std::fs::read(&at).map_err(wrong(&path))?))
    })
    .await
}

/// Saves a text. Without a `stamp` it takes the place of whatever is there.
#[tauri::command]
pub async fn site_file_write(
    site: String,
    path: String,
    text: String,
    stamp: Option<String>,
) -> Result<String, GuiError> {
    let root = root(&site).await?;
    blocking(move || write(&root, &path, text.as_bytes(), stamp.as_deref())).await
}

/// What `site_file_put` says about the bytes it carries.
#[derive(Deserialize)]
struct Put {
    site: String,
    path: String,
    /// Take the place of a file that is there.
    replace: bool,
}

/// Saves bytes, which are the whole body. What they are is JSON in the `put`
/// header, percent-encoded since a header holds no accents.
#[tauri::command]
pub async fn site_file_put(request: Request<'_>) -> Result<String, GuiError> {
    let bad = || err("invalid", "The file did not arrive whole. Try again.");
    let header = request
        .headers()
        .get("put")
        .and_then(|h| h.to_str().ok())
        .and_then(decoded)
        .ok_or_else(bad)?;
    let put: Put = serde_json::from_str(&header).map_err(|_| bad())?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(bad());
    };
    let bytes = bytes.clone();
    let root = root(&put.site).await?;
    blocking(move || {
        if let Some((folder, _)) = put.path.rsplit_once('/') {
            if !root.join(folder).is_dir() {
                make(&root, folder, Kind::Folder)?;
            }
        }
        if !put.replace && site_env::inside(&root, &put.path)?.exists() {
            return Err(err("exists", format!("There is already a {}.", put.path)));
        }
        write(&root, &put.path, &bytes, None)
    })
    .await
}

/// Undoes `encodeURIComponent`.
pub fn decoded(text: &str) -> Option<String> {
    let mut out = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let pair = [bytes.next()?, bytes.next()?];
            out.push(u8::from_str_radix(std::str::from_utf8(&pair).ok()?, 16).ok()?);
        } else {
            out.push(byte);
        }
    }
    String::from_utf8(out).ok()
}

#[tauri::command]
pub async fn site_file_make(site: String, path: String, folder: bool) -> Result<(), GuiError> {
    let root = root(&site).await?;
    let kind = if folder { Kind::Folder } else { Kind::File };
    blocking(move || make(&root, &path, kind)).await
}

#[tauri::command]
pub async fn site_file_rename(site: String, from: String, to: String) -> Result<(), GuiError> {
    let root = root(&site).await?;
    blocking(move || rename(&root, &from, &to)).await
}

/// Moves a file or folder to the trash of the computer.
#[tauri::command]
pub async fn site_file_trash(site: String, path: String) -> Result<(), GuiError> {
    let root = root(&site).await?;
    blocking(move || {
        let path = tidy(&path);
        if path.is_empty() {
            return Err(err("invalid", "That is the whole site."));
        }
        // The link itself, not what it leads to.
        let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
        let at = site_env::inside(&root, folder)?.join(name);
        trash::delete(at).map_err(|e| err("internal", format!("{path} stays where it is: {e}")))
    })
    .await
}

#[tauri::command]
pub async fn site_files_search(site: String, query: Query) -> Result<Found, GuiError> {
    let root = root(&site).await?;
    blocking(move || search(&root, &query)).await
}

#[tauri::command]
pub async fn site_files_replace(
    site: String,
    query: Query,
    with: String,
    files: Vec<String>,
) -> Result<usize, GuiError> {
    let root = root(&site).await?;
    blocking(move || replace(&root, &query, &with, &files)).await
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let at = std::env::temp_dir().join(format!("cipi-files-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&at);
            std::fs::create_dir_all(&at).unwrap();
            Self(at.canonicalize().unwrap())
        }
        fn put(&self, path: &str, text: &str) {
            let at = self.0.join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn query(text: &str) -> Query {
        Query {
            text: text.to_owned(),
            regex: false,
            case: false,
            word: false,
            only: Vec::new(),
            everything: false,
        }
    }

    #[test]
    fn lists_folders_first_and_hides_git() {
        let at = Folder::new("list");
        at.put("b.php", "");
        at.put("A.php", "");
        at.put("src/x.php", "");
        at.put(".git/HEAD", "");
        at.put(".env", "");
        let names: Vec<_> = list(&at.0, "")
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, ["src", ".env", "A.php", "b.php"]);
        assert_eq!(list(&at.0, "src/").unwrap()[0].path, "src/x.php");
    }

    #[test]
    fn saves_only_over_what_was_read() {
        let at = Folder::new("save");
        at.put("a.php", "one");
        let first = read(&at.0, "a.php").unwrap();
        let second = write(&at.0, "a.php", b"two!", Some(&first.stamp)).unwrap();
        assert_ne!(first.stamp, second);
        let lost = write(&at.0, "a.php", b"three", Some(&first.stamp)).unwrap_err();
        assert_eq!(lost.code, "changed");
        assert_eq!(read(&at.0, "a.php").unwrap().text, "two!");
        write(&at.0, "a.php", b"three", None).unwrap();
        assert_eq!(read(&at.0, "a.php").unwrap().text, "three");
        assert_eq!(std::fs::read_dir(&at.0).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn keeps_a_script_executable() {
        use std::os::unix::fs::PermissionsExt;
        let at = Folder::new("mode");
        at.put("artisan", "a");
        let file = at.0.join("artisan");
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        write(&at.0, "artisan", b"b", None).unwrap();
        assert_eq!(
            std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
            0o755
        );
    }

    #[test]
    fn leaves_what_is_not_text_alone() {
        let at = Folder::new("binary");
        std::fs::write(at.0.join("a.png"), [137, 80, 0, 1]).unwrap();
        std::fs::write(at.0.join("latin.txt"), [0xe8, b'a']).unwrap();
        assert_eq!(read(&at.0, "a.png").unwrap_err().code, "binary");
        assert_eq!(read(&at.0, "latin.txt").unwrap_err().code, "binary");
        assert_eq!(read(&at.0, "gone.txt").unwrap_err().code, "not_found");
    }

    #[test]
    fn makes_and_moves() {
        let at = Folder::new("make");
        make(&at.0, "app/Models/Book.php", Kind::File).unwrap();
        assert!(at.0.join("app/Models/Book.php").is_file());
        assert_eq!(
            make(&at.0, "app/Models/Book.php", Kind::File)
                .unwrap_err()
                .code,
            "exists"
        );
        assert_eq!(make(&at.0, "../x", Kind::File).unwrap_err().code, "invalid");
        at.put("app/User.php", "");
        assert_eq!(
            rename(&at.0, "app/User.php", "app/Models/Book.php")
                .unwrap_err()
                .code,
            "exists"
        );
        assert_eq!(
            rename(&at.0, "app", "app/Models/app").unwrap_err().code,
            "invalid"
        );
        rename(&at.0, "app/User.php", "app/Models/User.php").unwrap();
        assert!(at.0.join("app/Models/User.php").is_file());
    }

    #[test]
    fn finds_in_what_the_project_wrote() {
        let at = Folder::new("search");
        at.put(".gitignore", "/build\n.env\n");
        at.put("app/User.php", "<?php\n    return Book::all();\n// book\n");
        at.put("vendor/x.php", "Book");
        at.put("build/x.js", "Book");
        at.put(".env", "BOOK=1");
        let found = search(&at.0, &query("book")).unwrap();
        let paths: Vec<_> = found.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, [".env", "app/User.php"]);
        assert_eq!(found.hits, 3);
        assert_eq!(
            found.files[1].hits[0],
            Hit {
                line: 2,
                column: 12,
                length: 4,
                text: "return Book::all();".into(),
                at: 7
            }
        );
        let strict = Query {
            case: true,
            word: true,
            only: vec!["*.php".into()],
            ..query("Book")
        };
        assert_eq!(search(&at.0, &strict).unwrap().hits, 1);
        let all = Query {
            everything: true,
            ..query("Book")
        };
        assert_eq!(search(&at.0, &all).unwrap().files.len(), 4);
        let bad = Query {
            regex: true,
            ..query("(")
        };
        assert_eq!(search(&at.0, &bad).unwrap_err().code, "invalid");
        assert_eq!(paths_of(&at.0), [".env", ".gitignore", "app/User.php"]);
    }

    fn paths_of(root: &Path) -> Vec<String> {
        paths(root).0
    }

    #[test]
    fn replaces_as_text_or_with_groups() {
        let at = Folder::new("replace");
        at.put("a.txt", "one $1 one");
        let files = ["a.txt".to_owned()];
        assert_eq!(replace(&at.0, &query("one"), "$1", &files).unwrap(), 2);
        assert_eq!(read(&at.0, "a.txt").unwrap().text, "$1 $1 $1");
        let groups = Query {
            regex: true,
            ..query(r"\$(\d)")
        };
        assert_eq!(replace(&at.0, &groups, "<$1>", &files).unwrap(), 3);
        assert_eq!(read(&at.0, "a.txt").unwrap().text, "<1> <1> <1>");
    }

    #[test]
    fn shows_the_part_of_a_long_line_with_the_match() {
        let line = format!("{}needle{}", "è".repeat(900), "x".repeat(900));
        let hits = hits_in(&Regex::new("needle").unwrap(), &line, 10);
        let shown: String = hits[0].text.chars().skip(hits[0].at).take(6).collect();
        assert_eq!(shown, "needle");
        assert_eq!(hits[0].column, 901);
        assert_eq!(hits[0].text.chars().count(), LINE);
    }

    #[test]
    fn looks_at_what_is_open() {
        let at = Folder::new("look");
        at.put("a.txt", "1");
        let seen = look(
            &at.0,
            vec![String::new(), "gone".into()],
            vec!["a.txt".into(), "b".into()],
        );
        assert!(seen.folders["gone"].is_none());
        assert_eq!(seen.folders[""].as_ref().unwrap().len(), 1);
        assert!(seen.files["a.txt"].is_some() && seen.files["b"].is_none());
    }

    #[test]
    fn reads_an_encoded_header() {
        assert_eq!(
            decoded("%7B%22a%22%3A%22%C3%A8%22%7D").unwrap(),
            r#"{"a":"è"}"#
        );
        assert!(decoded("%7").is_none());
    }
}
