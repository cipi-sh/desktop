//! Briefs: what a project should become, written by who wants it, in a
//! `.brief` folder at its root where the assistants find it too.
//!
//! The files themselves are read and written with the commands of
//! [`super::site_files`]. Here is what needs many projects at once, Git, or a
//! brief whose project does not exist yet: that one lives in `~/Briefs`, and is
//! called `brief:<name>` wherever a site is.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use super::{blocking, site_env};
use crate::error::GuiError;

const FOLDER: &str = ".brief";
/// A text longer than this is a document, not a note.
const TEXT: u64 = 256 * 1024;
/// A larger document is not for a folder that goes in Git.
const DOCUMENT: u64 = 100 * 1024 * 1024;
/// More files than this are not a brief.
const PIECES: usize = 2_000;

fn err(code: &str, message: impl Into<String>) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.into(),
    }
}

fn io(e: std::io::Error) -> GuiError {
    GuiError::internal(e.to_string())
}

/// A file of a brief.
#[derive(Debug, Serialize, PartialEq)]
pub struct Piece {
    /// From `.brief`, with `/` between folders.
    path: String,
    size: u64,
    /// Milliseconds since 1970, as the UI counts.
    changed: f64,
    /// What is written in it, for Markdown.
    text: Option<String>,
}

/// Larapilot or Partitura, when they lead the work in this project.
#[derive(Debug, Serialize, PartialEq)]
pub struct Flow {
    kind: &'static str,
    /// Its `backlog.yaml`, which only its own commands write.
    backlog: Option<String>,
    /// It knows what the product is.
    prd: bool,
    /// It was told where the brief is.
    told: bool,
}

#[derive(Debug, Serialize)]
pub struct Brief {
    site: String,
    there: bool,
    pieces: Vec<Piece>,
    flow: Option<Flow>,
}

fn small_text(at: &Path, most: u64) -> Option<String> {
    let meta = std::fs::metadata(at).ok()?;
    (meta.is_file() && meta.len() <= most)
        .then(|| std::fs::read_to_string(at).ok())
        .flatten()
}

/// The files in `folder`, without following links out of it.
fn pieces(folder: &Path) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut waiting = vec![folder.to_path_buf()];
    while let Some(now) = waiting.pop() {
        let Ok(found) = std::fs::read_dir(&now) else {
            continue;
        };
        for entry in found.flatten() {
            let name = entry.file_name();
            if name.to_string_lossy().starts_with('.') {
                continue;
            }
            let path = entry.path();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                waiting.push(path);
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            let Ok(relative) = path.strip_prefix(folder) else {
                continue;
            };
            if !kind.is_file() || out.len() >= PIECES {
                continue;
            }
            let markdown = path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("md"));
            out.push(Piece {
                path: relative
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy())
                    .collect::<Vec<_>>()
                    .join("/"),
                size: meta.len(),
                changed: meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map_or(0.0, |d| d.as_secs_f64() * 1000.0),
                text: markdown.then(|| small_text(&path, TEXT)).flatten(),
            });
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

fn flow(root: &Path) -> Option<Flow> {
    [("larapilot", ".larapilot"), ("partitura", ".partitura")]
        .into_iter()
        .find(|(_, folder)| root.join(folder).join("config.yaml").is_file())
        .map(|(kind, folder)| {
            let at = root.join(folder);
            Flow {
                kind,
                backlog: small_text(&at.join("backlog.yaml"), 8 * 1024 * 1024),
                prd: at.join("docs/PRD.md").is_file(),
                told: at.join("client-materials/brief.md").is_file(),
            }
        })
}

fn read(site: String, root: &Path) -> Brief {
    let folder = root.join(FOLDER);
    Brief {
        site,
        there: folder.is_dir(),
        pieces: pieces(&folder),
        flow: flow(root),
    }
}

/// The briefs of these projects. One that is not there any more is left out.
#[tauri::command]
pub async fn briefs_read(sites: Vec<String>) -> Result<Vec<Brief>, GuiError> {
    let mut roots = Vec::new();
    let known = if sites.iter().all(|s| s.starts_with(site_env::LOOSE)) {
        Vec::new()
    } else {
        site_env::all().await?
    };
    for site in sites {
        let root = if site.starts_with(site_env::LOOSE) {
            site_env::find(&site)
                .await
                .ok()
                .map(|s| s.root().to_path_buf())
        } else {
            known
                .iter()
                .find(|s| s.name() == site)
                .map(|s| s.root().to_path_buf())
        };
        if let Some(root) = root {
            roots.push((site, root));
        }
    }
    blocking(move || Ok(roots.into_iter().map(|(s, root)| read(s, &root)).collect())).await
}

/// A brief whose project does not exist yet.
#[derive(Debug, Serialize, PartialEq)]
pub struct Loose {
    site: String,
    root: PathBuf,
}

fn loose(name: &str, root: PathBuf) -> Loose {
    Loose {
        site: format!("{}{name}", site_env::LOOSE),
        root,
    }
}

fn loose_in(home: &Path) -> Vec<Loose> {
    let mut out: Vec<Loose> = std::fs::read_dir(home)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().join(FOLDER).is_dir())
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            site_env::is_plain(&name).then(|| loose(&name, e.path()))
        })
        .collect();
    out.sort_by(|a, b| a.site.cmp(&b.site));
    out
}

#[tauri::command]
pub async fn briefs_loose() -> Result<Vec<Loose>, GuiError> {
    blocking(|| Ok(loose_in(&site_env::loose_home()))).await
}

/// `Booking for gyms!` becomes `booking-for-gyms`, and takes a number if there
/// is one already.
fn free_name(home: &Path, title: &str) -> String {
    let words: String = title
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                ' '
            }
        })
        .collect();
    let slug = words.split_whitespace().collect::<Vec<_>>().join("-");
    let slug: String = slug.chars().take(40).collect();
    let slug = match slug.trim_matches('-') {
        "" => "brief",
        some => some,
    };
    (1_u32..)
        .map(|n| {
            if n == 1 {
                slug.to_owned()
            } else {
                format!("{slug}-{n}")
            }
        })
        .find(|name| !home.join(name).exists())
        .unwrap_or_else(|| slug.to_owned())
}

#[tauri::command]
pub async fn brief_new(title: String) -> Result<Loose, GuiError> {
    blocking(move || {
        let home = site_env::loose_home();
        let name = free_name(&home, &title);
        let root = home.join(&name);
        std::fs::create_dir_all(root.join(FOLDER)).map_err(io)?;
        Ok(loose(&name, root))
    })
    .await
}

/// Moves a brief into the project it became.
fn give(from: &Path, to: &Path) -> Result<(), GuiError> {
    let (old, new) = (from.join(FOLDER), to.join(FOLDER));
    if new.exists() {
        return Err(err("exists", "That project has a brief already."));
    }
    if std::fs::rename(&old, &new).is_err() {
        // On another disk.
        copy(&old, &new).map_err(|e| {
            let _ = std::fs::remove_dir_all(&new);
            io(e)
        })?;
        std::fs::remove_dir_all(&old).map_err(io)?;
    }
    // Only when nothing else was put there.
    let _ = std::fs::remove_dir(from);
    Ok(())
}

fn copy(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let next = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy(&entry.path(), &next)?;
        } else {
            std::fs::copy(entry.path(), next)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn brief_give(from: String, to: String) -> Result<(), GuiError> {
    if !from.starts_with(site_env::LOOSE) {
        return Err(err("invalid", "This brief has a project already."));
    }
    let from = site_env::find(&from).await?.root().to_path_buf();
    let to = site_env::find(&to).await?.root().to_path_buf();
    blocking(move || give(&from, &to)).await
}

/// A name for a file in `folder` that none has yet: `offer.pdf`, `offer 2.pdf`.
fn free_file(folder: &Path, name: &std::ffi::OsStr) -> PathBuf {
    let whole = Path::new(name);
    let (stem, ending) = (
        whole.file_stem().unwrap_or(name).to_string_lossy(),
        whole.extension().map(|e| e.to_string_lossy()),
    );
    (1_u32..)
        .map(|n| {
            let number = if n == 1 {
                String::new()
            } else {
                format!(" {n}")
            };
            let ending = ending
                .as_ref()
                .map_or_else(String::new, |e| format!(".{e}"));
            folder.join(format!("{stem}{number}{ending}"))
        })
        .find(|at| !at.exists())
        .unwrap_or_else(|| folder.join(name))
}

/// Copies files into the documents of a brief, and says where each one went.
fn take(root: &Path, files: &[PathBuf]) -> Result<Vec<String>, GuiError> {
    // All of them or none: half a drop is hard to understand.
    for file in files {
        let meta = std::fs::metadata(file).map_err(io)?;
        let name = file
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        if !meta.is_file() {
            return Err(err(
                "invalid",
                format!("{name} is a folder. Add its files."),
            ));
        }
        if meta.len() > DOCUMENT {
            return Err(err("too_large", format!("{name} is over 100 MB.")));
        }
    }
    let folder = root.join(FOLDER).join("documents");
    std::fs::create_dir_all(&folder).map_err(io)?;
    let mut out = Vec::new();
    for file in files {
        let Some(name) = file.file_name() else {
            continue;
        };
        let at = free_file(&folder, name);
        std::fs::copy(file, &at).map_err(io)?;
        if let Some(name) = at.file_name() {
            out.push(format!("documents/{}", name.to_string_lossy()));
        }
    }
    Ok(out)
}

/// Adds files of this computer to the documents of a brief.
#[tauri::command]
pub async fn brief_take(site: String, paths: Vec<PathBuf>) -> Result<Vec<String>, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || take(&root, &paths)).await
}

/// Moves the brief of a project to the bin.
#[tauri::command]
pub async fn brief_trash(site: String) -> Result<(), GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || {
        let at = if site.starts_with(site_env::LOOSE) {
            root
        } else {
            root.join(FOLDER)
        };
        trash::delete(at).map_err(|e| err("internal", format!("It stays where it is: {e}")))
    })
    .await
}

/// What Git does with the brief.
#[derive(Debug, Serialize, PartialEq, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum Kept {
    /// There is no Git here.
    Nowhere,
    /// It is committed with the code.
    Shared,
    /// Only this computer has it.
    Private,
}

fn git(root: &Path, args: &[&str]) -> Option<(i32, String)> {
    let out = std::process::Command::new("git")
        .arg("-C")
        .arg(root)
        .args(args)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .output()
        .ok()?;
    Some((
        out.status.code()?,
        String::from_utf8_lossy(&out.stdout).trim_end().to_owned(),
    ))
}

fn kept(root: &Path) -> Kept {
    match git(
        root,
        &["check-ignore", "-q", "--no-index", ".brief/BRIEF.md"],
    ) {
        Some((0, _)) => Kept::Private,
        Some((1, _)) => Kept::Shared,
        _ => Kept::Nowhere,
    }
}

/// The ignore list of this copy only, and the line for the brief in it.
fn own_list(root: &Path) -> Option<(PathBuf, String)> {
    let list = git(root, &["rev-parse", "--git-path", "info/exclude"])?.1;
    let inside = git(root, &["rev-parse", "--show-prefix"])?.1;
    (!list.is_empty()).then(|| (root.join(list), format!("/{inside}{FOLDER}/")))
}

fn keep(root: &Path, private: bool) -> Result<Kept, GuiError> {
    let (list, line) =
        own_list(root).ok_or_else(|| err("invalid", "This project is not in Git."))?;
    let before = std::fs::read_to_string(&list).unwrap_or_default();
    let mut lines: Vec<&str> = before.lines().filter(|l| l.trim() != line).collect();
    if private {
        lines.push(&line);
    }
    let mut after = lines.join("\n");
    if !after.is_empty() {
        after.push('\n');
    }
    if let Some(folder) = list.parent() {
        std::fs::create_dir_all(folder).map_err(io)?;
    }
    std::fs::write(&list, after).map_err(io)?;
    Ok(kept(root))
}

#[tauri::command]
pub async fn brief_git(site: String) -> Result<Kept, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || Ok(kept(&root))).await
}

/// Keeps the brief out of Git on this computer, or lets it be committed.
/// `.gitignore`, which everybody shares, is not touched.
#[tauri::command]
pub async fn brief_git_set(site: String, private: bool) -> Result<Kept, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || keep(&root, private)).await
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn with(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        }
        dir
    }

    #[test]
    fn reads_what_is_written_and_lists_the_rest() {
        let dir = with(&[
            (".brief/BRIEF.md", "# Shop"),
            (".brief/tasks/001-cart.md", "# Cart"),
            (".brief/documents/offer.pdf", "%PDF"),
            (".brief/.DS_Store", "x"),
            ("README.md", "not of the brief"),
        ]);
        let brief = read("shop".into(), dir.path());
        assert!(brief.there && brief.flow.is_none());
        let seen: Vec<_> = brief
            .pieces
            .iter()
            .map(|p| (p.path.as_str(), p.text.as_deref()))
            .collect();
        assert_eq!(
            seen,
            [
                ("BRIEF.md", Some("# Shop")),
                ("documents/offer.pdf", None),
                ("tasks/001-cart.md", Some("# Cart")),
            ]
        );
        assert!(!read("x".into(), &dir.path().join("none")).there);
    }

    #[test]
    fn sees_larapilot_and_partitura() {
        let dir = with(&[
            (".larapilot/config.yaml", ""),
            (".larapilot/backlog.yaml", "specs: []"),
            (".larapilot/docs/PRD.md", "# PRD"),
        ]);
        let found = flow(dir.path()).unwrap();
        assert_eq!(
            (found.kind, found.backlog.as_deref(), found.prd, found.told),
            ("larapilot", Some("specs: []"), true, false)
        );
        let dir = with(&[
            (".partitura/config.yaml", ""),
            (".partitura/client-materials/brief.md", ""),
        ]);
        let found = flow(dir.path()).unwrap();
        assert_eq!(
            (found.kind, found.prd, found.told),
            ("partitura", false, true)
        );
    }

    #[test]
    fn names_a_brief_after_its_title() {
        let dir = with(&[("booking-for-gyms/.brief/BRIEF.md", "")]);
        assert_eq!(
            free_name(dir.path(), "Booking for gyms!"),
            "booking-for-gyms-2"
        );
        assert_eq!(free_name(dir.path(), "../../etc"), "etc");
        assert_eq!(free_name(dir.path(), "予約"), "brief");
        assert_eq!(
            loose_in(dir.path()),
            [loose(
                "booking-for-gyms",
                dir.path().join("booking-for-gyms")
            )]
        );
    }

    #[test]
    fn documents_are_copied_and_never_replaced() {
        let dir = with(&[
            (".brief/documents/offer.pdf", "first"),
            ("down/offer.pdf", "second"),
            ("down/LICENSE", "x"),
        ]);
        let down = dir.path().join("down");
        let went = take(dir.path(), &[down.join("offer.pdf"), down.join("LICENSE")]).unwrap();
        assert_eq!(went, ["documents/offer 2.pdf", "documents/LICENSE"]);
        let at =
            |name: &str| std::fs::read_to_string(dir.path().join(".brief").join(name)).unwrap();
        assert_eq!(at("documents/offer.pdf"), "first");
        assert_eq!(at("documents/offer 2.pdf"), "second");
        assert!(down.join("offer.pdf").is_file());
        // One that cannot be taken stops them all.
        let bad = take(dir.path(), &[down.join("LICENSE"), down.clone()]);
        assert_eq!(bad.unwrap_err().code, "invalid");
        assert!(!dir.path().join(".brief/documents/LICENSE 2").exists());
    }

    #[test]
    fn a_brief_moves_into_its_project_once() {
        let from = with(&[("gym/.brief/notes/a.md", "a")]);
        let to = tempfile::tempdir().unwrap();
        let old = from.path().join("gym");
        give(&old, to.path()).unwrap();
        assert!(to.path().join(".brief/notes/a.md").is_file() && !old.exists());
        std::fs::create_dir_all(old.join(".brief")).unwrap();
        assert_eq!(give(&old, to.path()).unwrap_err().code, "exists");
    }

    #[test]
    fn stays_out_of_git_without_touching_gitignore() {
        let dir = with(&[("app/.brief/BRIEF.md", "x"), (".gitignore", "/vendor\n")]);
        let root = dir.path().join("app");
        assert_eq!(kept(&root), Kept::Nowhere);
        assert!(git(dir.path(), &["init", "-q"]).is_some_and(|(code, _)| code == 0));
        assert_eq!(kept(&root), Kept::Shared);
        assert_eq!(keep(&root, true).unwrap(), Kept::Private);
        assert_eq!(keep(&root, true).unwrap(), Kept::Private);
        let list = std::fs::read_to_string(dir.path().join(".git/info/exclude")).unwrap();
        assert_eq!(list.matches("/app/.brief/").count(), 1);
        assert_eq!(keep(&root, false).unwrap(), Kept::Shared);
        assert_eq!(
            std::fs::read_to_string(dir.path().join(".gitignore")).unwrap(),
            "/vendor\n"
        );
    }
}
