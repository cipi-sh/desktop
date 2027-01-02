//! Docs: what a project is and how it works, for who works on it and for the
//! assistants. Plain Markdown in a `.docs` folder, committed with the code.
//!
//! The pages are read and written with the commands of [`super::site_files`].
//! Here is what needs many projects at once, or Git: who wrote a page and when,
//! what is not committed, and which pages talk about code that changed since.
//! What Larapilot and Partitura document is theirs: it is only read.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use regex::Regex;
use serde::Serialize;

use super::briefs::{pieces, take, Piece};
use super::{blocking, site_env};
use crate::error::GuiError;

const FOLDER: &str = ".docs";
/// The order of the pages of a folder: a name on each line.
const ORDER: &str = ".order";
/// Files of the assistants, which are not pages.
const GUIDES: [&str; 2] = ["AGENTS.md", "CLAUDE.md"];
/// How far back Git is asked.
const COMMITS: &str = "4000";
/// Projects looked at together.
const AT_ONCE: usize = 4;
const FLOWS: [(&str, &str); 2] = [("larapilot", ".larapilot"), ("partitura", ".partitura")];

fn err(code: &str, message: impl Into<String>) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.into(),
    }
}

#[derive(Debug, Serialize)]
pub struct Docs {
    site: String,
    there: bool,
    pages: Vec<Piece>,
    /// For each folder that has one, the names in the order that was chosen.
    orders: BTreeMap<String, Vec<String>>,
    /// Larapilot or Partitura, when they lead the work in this project.
    flow: Option<&'static str>,
    /// They were told where the docs are.
    flow_told: bool,
}

fn orders(folder: &Path, pages: &[Piece]) -> BTreeMap<String, Vec<String>> {
    let folders: HashSet<&str> = pages
        .iter()
        .flat_map(|p| {
            p.path
                .match_indices('/')
                .filter_map(|(i, _)| p.path.get(..i))
        })
        .chain([""])
        .collect();
    folders
        .into_iter()
        .filter_map(|name| {
            let text = std::fs::read_to_string(folder.join(name).join(ORDER)).ok()?;
            let names = text
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .take(1_000)
                .map(str::to_owned)
                .collect();
            Some((name.to_owned(), names))
        })
        .collect()
}

fn read(site: String, root: &Path) -> Docs {
    let folder = root.join(FOLDER);
    let pages = pieces(&folder);
    let flow = FLOWS
        .into_iter()
        .find(|(_, at)| root.join(at).join("config.yaml").is_file());
    Docs {
        site,
        there: folder.is_dir(),
        orders: orders(&folder, &pages),
        pages,
        flow: flow.map(|(kind, _)| kind),
        flow_told: flow
            .is_some_and(|(_, at)| root.join(at).join("client-materials/docs.md").is_file()),
    }
}

/// The docs of these projects. One that is not there any more is left out.
#[tauri::command]
pub async fn docs_read(sites: Vec<String>) -> Result<Vec<Docs>, GuiError> {
    let roots = site_env::roots(sites).await?;
    blocking(move || Ok(roots.into_iter().map(|(s, root)| read(s, &root)).collect())).await
}

/// What the project says of itself elsewhere, with its path from the root.
fn beside(root: &Path) -> Vec<Piece> {
    let mut out: Vec<Piece> = pieces_named(
        root,
        &[
            "README.md",
            "CONTRIBUTING.md",
            "UPGRADING.md",
            "CHANGELOG.md",
        ],
    );
    let folders = [
        "docs",
        "doc",
        ".larapilot/docs",
        ".larapilot/techdocs",
        ".partitura/docs",
        ".partitura/techdocs",
    ];
    for folder in folders {
        out.extend(
            pieces(&root.join(folder))
                .into_iter()
                .filter(|p| p.text.is_some())
                .map(|mut p| {
                    p.path.insert_str(0, &format!("{folder}/"));
                    p
                }),
        );
    }
    out
}

fn pieces_named(root: &Path, names: &[&str]) -> Vec<Piece> {
    names
        .iter()
        .filter_map(|name| Piece::of(&root.join(name), (*name).to_owned()))
        .filter(|p| p.text.is_some())
        .collect()
}

#[tauri::command]
pub async fn docs_beside(site: String) -> Result<Vec<Piece>, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || Ok(beside(&root))).await
}

/// Copies pictures and files of this computer beside the pages.
#[tauri::command]
pub async fn docs_take(site: String, paths: Vec<PathBuf>) -> Result<Vec<String>, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || take(&root.join(FOLDER), "files", &paths)).await
}

// ── Git ──

/// Runs Git and returns what it says, or why it could not.
fn git(root: &Path, args: &[&str]) -> Result<String, GuiError> {
    let mut git = std::process::Command::new("git");
    if args.contains(&"--") {
        // A page called `a[1].md` is that one only.
        git.arg("--literal-pathspecs");
    }
    let out = git
        .arg("-C")
        .arg(root)
        .args(["-c", "core.quotePath=false"])
        .args(args)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|e| err("git", format!("Git did not start: {e}")))?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }
    let said = String::from_utf8_lossy(&out.stderr).trim().to_owned();
    Err(err(
        "git",
        if said.is_empty() {
            String::from_utf8_lossy(&out.stdout).trim().to_owned()
        } else {
            said
        },
    ))
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Commit {
    hash: String,
    /// Milliseconds since 1970.
    when: f64,
    who: String,
    subject: String,
    /// What the page was called then.
    path: String,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Changed {
    /// From the root of the project.
    path: String,
    what: &'static str,
}

/// Code a page talks about, which changed after the page did.
#[derive(Debug, Serialize, PartialEq)]
pub struct Newer {
    path: String,
    when: f64,
    /// It is not there any more.
    gone: bool,
}

#[derive(Debug, Serialize)]
pub struct InGit {
    /// Git leaves the docs alone: nobody else will get them.
    ignored: bool,
    branch: String,
    changed: Vec<Changed>,
    /// The last commit of each page, by its path from `.docs`.
    last: BTreeMap<String, Commit>,
    behind: BTreeMap<String, Vec<Newer>>,
}

/// Where the project is in its repository, as `sites/shop/`.
fn prefix(root: &Path) -> Result<String, GuiError> {
    Ok(git(root, &["rev-parse", "--show-prefix"])?
        .trim_end()
        .to_owned())
}

/// A file of the docs, or one that tells where they are.
fn is_ours(path: &str) -> bool {
    path.strip_prefix(FOLDER)
        .is_some_and(|p| p.starts_with('/'))
        || GUIDES.contains(&path)
        || FLOWS
            .iter()
            .any(|(_, at)| path == format!("{at}/client-materials/docs.md"))
}

fn changed(root: &Path, prefix: &str) -> Result<Vec<Changed>, GuiError> {
    let said = git(
        root,
        &[
            "status",
            "--porcelain",
            "-z",
            "--untracked-files=all",
            "--no-renames",
            "--",
            ".",
        ],
    )?;
    Ok(said
        .split('\0')
        .filter_map(|entry| {
            let (letters, path) = entry.split_at_checked(3)?;
            let path = path.strip_prefix(prefix)?;
            let what = if letters.contains('D') {
                "removed"
            } else if letters.contains('?') || letters.contains('A') {
                "new"
            } else {
                "changed"
            };
            is_ours(path).then(|| Changed {
                path: path.to_owned(),
                what,
            })
        })
        .collect())
}

const FORMAT: &str = "--format=%x01%h%x1f%ct%x1f%an%x1f%s";
/// The commits of a `git log --name-only`, each with its files.
fn commits<'a>(said: &'a str, prefix: &'a str) -> impl Iterator<Item = (Commit, Vec<&'a str>)> {
    said.split('\u{1}').skip(1).filter_map(move |entry| {
        let mut lines = entry.lines();
        let mut parts = lines.next()?.splitn(4, '\u{1f}');
        let commit = Commit {
            hash: parts.next()?.to_owned(),
            when: parts.next()?.parse::<f64>().ok()? * 1000.0,
            who: parts.next()?.to_owned(),
            subject: parts.next().unwrap_or_default().to_owned(),
            path: String::new(),
        };
        Some((
            commit,
            lines
                .filter_map(|l| l.strip_prefix(prefix))
                .filter(|l| !l.is_empty())
                .collect(),
        ))
    })
}

/// Files that change all the time without changing what is said of them.
fn is_restless(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.starts_with(".env")
        || Path::new(name).extension().is_some_and(|e| e == "lock")
        || [
            "composer.json",
            "package.json",
            "package-lock.json",
            "CHANGELOG.md",
            "README.md",
        ]
        .contains(&name)
}

/// The path without `.` and `..`, if it stays in the project.
fn tidy(path: &Path) -> Option<String> {
    let mut out: Vec<String> = Vec::new();
    for part in path.components() {
        match part {
            Component::Normal(name) => out.push(name.to_str()?.to_owned()),
            Component::ParentDir => {
                out.pop()?;
            }
            Component::CurDir => {}
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    (!out.is_empty()).then(|| out.join("/"))
}

/// The files of the project a page names, in `code` or with a link.
fn cited(page: &str, text: &str) -> Vec<String> {
    static CODE: LazyLock<Option<Regex>> = LazyLock::new(|| {
        Regex::new(r"`([\w.@/-]+\.[A-Za-z]\w{0,9}|[\w.@-]+/[\w.@/-]+)(?::\d+(?:-\d+)?)?`").ok()
    });
    static LINK: LazyLock<Option<Regex>> =
        LazyLock::new(|| Regex::new(r"\]\(<?([^)>\s#?]+)[^)]*\)").ok());
    let folder = Path::new(FOLDER).join(page);
    let folder = folder.parent().unwrap_or(Path::new(FOLDER));
    let mut out = Vec::new();
    let mut fenced = false;
    for line in text.lines() {
        let start = line.trim_start();
        if start.starts_with("```") || start.starts_with("~~~") {
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        let found = |rule: &Option<Regex>| -> Vec<String> {
            rule.iter()
                .flat_map(|r| r.captures_iter(line))
                .filter_map(|c| c.get(1).map(|m| m.as_str().to_owned()))
                .collect()
        };
        out.extend(found(&CODE).iter().filter_map(|p| tidy(Path::new(p))));
        out.extend(
            found(&LINK)
                .iter()
                .filter(|p| !p.contains(':'))
                .filter_map(|p| tidy(&folder.join(p))),
        );
    }
    out.retain(|p| !p.starts_with(".docs/") && !is_restless(p));
    out.sort();
    out.dedup();
    out
}

fn in_git(root: &Path) -> Option<InGit> {
    let prefix = prefix(root).ok()?;
    let ignored = git(
        root,
        &["check-ignore", "-q", "--no-index", ".docs/README.md"],
    )
    .is_ok();
    let changed = changed(root, &prefix).ok()?;
    // A repository without commits has no log.
    let log = git(
        root,
        &[
            "log",
            "-n",
            COMMITS,
            "--name-only",
            "--no-renames",
            FORMAT,
            "--",
            ".",
        ],
    )
    .unwrap_or_default();

    let mut seen: HashMap<&str, (usize, f64)> = HashMap::new();
    let mut last = BTreeMap::new();
    for (turn, (commit, files)) in commits(&log, &prefix).enumerate() {
        for file in files {
            seen.entry(file).or_insert((turn, commit.when));
            if let Some(page) = file.strip_prefix(".docs/") {
                last.entry(page.to_owned()).or_insert_with(|| Commit {
                    path: file.to_owned(),
                    ..commit.clone()
                });
            }
        }
    }

    let touched: HashSet<&str> = changed.iter().map(|c| c.path.as_str()).collect();
    let mut behind = BTreeMap::new();
    for page in pieces(&root.join(FOLDER)) {
        let at = format!("{FOLDER}/{}", page.path);
        let (Some(text), false) = (&page.text, touched.contains(at.as_str())) else {
            continue;
        };
        let Some((mine, _)) = seen.get(at.as_str()) else {
            continue;
        };
        let newer: Vec<Newer> = cited(&page.path, text)
            .into_iter()
            .filter_map(|path| {
                let (turn, when) = seen.get(path.as_str())?;
                (turn < mine).then(|| Newer {
                    gone: !root.join(&path).exists(),
                    when: *when,
                    path,
                })
            })
            .collect();
        if !newer.is_empty() {
            behind.insert(page.path, newer);
        }
    }
    Some(InGit {
        ignored,
        branch: git(root, &["branch", "--show-current"])
            .unwrap_or_default()
            .trim()
            .to_owned(),
        changed,
        last,
        behind,
    })
}

/// What Git knows of the docs of each project. Without Git there is nothing.
#[tauri::command]
pub async fn docs_git(sites: Vec<String>) -> Result<HashMap<String, InGit>, GuiError> {
    let waiting = Mutex::new(site_env::roots(sites).await?);
    blocking(move || {
        let done = Mutex::new(HashMap::new());
        std::thread::scope(|scope| {
            for _ in 0..AT_ONCE {
                scope.spawn(|| loop {
                    let next = waiting
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner)
                        .pop();
                    let Some((site, root)) = next else { break };
                    if let Some(found) = in_git(&root) {
                        done.lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner)
                            .insert(site, found);
                    }
                });
            }
        });
        Ok(done
            .into_inner()
            .unwrap_or_else(std::sync::PoisonError::into_inner))
    })
    .await
}

fn history(root: &Path, page: &str) -> Result<Vec<Commit>, GuiError> {
    let prefix = prefix(root)?;
    let at = format!("{FOLDER}/{page}");
    let said = git(
        root,
        &[
            "log",
            "-n",
            "80",
            "--follow",
            "--name-only",
            FORMAT,
            "--",
            &at,
        ],
    )?;
    Ok(commits(&said, &prefix)
        .filter_map(|(commit, files)| {
            Some(Commit {
                path: (*files.last()?).to_owned(),
                ..commit
            })
        })
        .collect())
}

/// The commits of a page, the last one first, also under its older names.
#[tauri::command]
pub async fn docs_history(site: String, page: String) -> Result<Vec<Commit>, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || history(&root, &page)).await
}

fn version(root: &Path, hash: &str, path: &str) -> Result<String, GuiError> {
    if hash.len() < 4 || !hash.chars().all(|c| c.is_ascii_hexdigit()) || !is_ours(path) {
        return Err(err("invalid", "That is not a commit of this page."));
    }
    git(root, &["show", &format!("{hash}:{}{path}", prefix(root)?)])
}

/// What a page said in a commit. `path` is the one the history gave.
#[tauri::command]
pub async fn docs_version(site: String, hash: String, path: String) -> Result<String, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || version(&root, &hash, &path)).await
}

fn commit(root: &Path, message: &str, paths: &[String]) -> Result<(), GuiError> {
    if message.trim().is_empty() {
        return Err(err("invalid", "Say what changed."));
    }
    if paths.is_empty() || !paths.iter().all(|p| is_ours(p)) {
        return Err(err("invalid", "Only the docs are committed from here."));
    }
    let mut add = vec!["add", "--all", "--force", "--"];
    add.extend(paths.iter().map(String::as_str));
    git(root, &add)?;
    // With paths, what else was ready to be committed stays as it is.
    let mut args = vec!["commit", "--quiet", "--message", message.trim(), "--"];
    args.extend(paths.iter().map(String::as_str));
    git(root, &args).map(|_| ())
}

/// Commits these files of the docs, and nothing else.
#[tauri::command]
pub async fn docs_commit(
    site: String,
    message: String,
    paths: Vec<String>,
) -> Result<(), GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || commit(&root, &message, &paths)).await
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn put(root: &Path, path: &str, text: &str) {
        let at = root.join(path);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }
    /// Commits one minute apart, so that their order is never in doubt.
    fn save(root: &Path, minute: u32, message: &str) {
        git(root, &["add", "--all"]).unwrap();
        let when = format!("2026-11-27T10:{minute:02}:00Z");
        let done = std::process::Command::new("git")
            .arg("-C")
            .arg(root)
            .args(["commit", "--quiet", "--message", message])
            .env("GIT_AUTHOR_DATE", &when)
            .env("GIT_COMMITTER_DATE", &when)
            .status()
            .unwrap();
        assert!(done.success());
    }
    fn repo() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for args in [
            &["init", "--quiet", "--initial-branch=main"][..],
            &["config", "user.name", "Ada"],
            &["config", "user.email", "ada@example.test"],
            &["config", "commit.gpgsign", "false"],
        ] {
            git(dir.path(), args).unwrap();
        }
        dir
    }

    #[test]
    fn reads_the_pages_their_order_and_who_leads() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        put(root, ".docs/README.md", "# Shop\n");
        put(root, ".docs/how/mail.md", "# Mail\n");
        put(root, ".docs/how/.order", "orders\n\n mail \n");
        put(root, ".docs/files/a.png", "x");
        put(root, ".larapilot/config.yaml", "");
        put(root, ".larapilot/docs/PRD.md", "# PRD\n");
        put(root, "docs/old.md", "# Old\n");
        put(root, "docs/old.pdf", "x");
        put(root, "README.md", "# Repo\n");
        let docs = read("shop".into(), root);
        let paths: Vec<_> = docs.pages.iter().map(|p| p.path.as_str()).collect();
        assert_eq!(paths, ["README.md", "files/a.png", "how/mail.md"]);
        assert_eq!(docs.orders["how"], ["orders", "mail"]);
        assert_eq!((docs.flow, docs.flow_told), (Some("larapilot"), false));
        let others: Vec<_> = beside(root).into_iter().map(|p| p.path).collect();
        assert_eq!(
            others,
            ["README.md", "docs/old.md", ".larapilot/docs/PRD.md"]
        );
    }

    #[test]
    fn finds_the_files_a_page_talks_about() {
        let text = "See `app/Models/User.php:12-20`, `User`, `php artisan test` and [the job](../../app/Jobs/Send.php#L3).\n\
            ```\n`app/Not.php`\n```\n\
            [out](https://example.test/app/A.php) [page](../mail.md) `composer.json` `../../../etc/passwd` `config/app.php`";
        assert_eq!(
            cited("how/orders.md", text),
            ["app/Jobs/Send.php", "app/Models/User.php", "config/app.php"]
        );
    }

    #[test]
    fn knows_which_pages_are_behind_the_code() {
        let dir = repo();
        let root = dir.path();
        put(root, "app/A.php", "1");
        put(root, "app/B.php", "1");
        put(root, "app/C.php", "1");
        put(root, ".docs/a.md", "# A\n\n`app/A.php` and `app/C.php`\n");
        put(root, ".docs/b.md", "# B\n\n`app/B.php`\n");
        save(root, 1, "Start");
        put(root, "app/A.php", "2");
        std::fs::remove_file(root.join("app/C.php")).unwrap();
        save(root, 2, "Change A, drop C");
        put(root, "app/B.php", "2");
        put(root, ".docs/b.md", "# B\n\nNow `app/B.php` does more.\n");
        save(root, 3, "B with its page");
        let now = in_git(root).unwrap();
        assert_eq!(now.branch, "main");
        assert!(now.changed.is_empty() && !now.ignored);
        assert_eq!(now.last["b.md"].subject, "B with its page");
        assert_eq!(now.behind.keys().collect::<Vec<_>>(), ["a.md"]);
        let about: Vec<_> = now.behind["a.md"]
            .iter()
            .map(|n| (n.path.as_str(), n.gone))
            .collect();
        assert_eq!(about, [("app/A.php", false), ("app/C.php", true)]);

        // Being written again, it is not behind any more.
        put(root, ".docs/a.md", "# A\n\n`app/A.php`\n");
        let now = in_git(root).unwrap();
        assert!(now.behind.is_empty());
        assert_eq!(
            now.changed,
            [Changed {
                path: ".docs/a.md".into(),
                what: "changed"
            }]
        );
    }

    #[test]
    fn commits_the_docs_and_leaves_the_rest() {
        let dir = repo();
        let root = dir.path().join("sites/shop");
        put(&root, "app/A.php", "1");
        put(
            &root,
            ".docs/old [1].md",
            "# Old\n\nSome words that stay the same.\n",
        );
        save(&root, 1, "Start");
        put(&root, "app/A.php", "2");
        git(&root, &["add", "app/A.php"]).unwrap();
        std::fs::rename(root.join(".docs/old [1].md"), root.join(".docs/new.md")).unwrap();
        put(&root, "AGENTS.md", "x");
        let changed = in_git(&root).unwrap().changed;
        let mut names: Vec<_> = changed.iter().map(|c| (c.path.as_str(), c.what)).collect();
        names.sort_unstable();
        assert_eq!(
            names,
            [
                (".docs/new.md", "new"),
                (".docs/old [1].md", "removed"),
                ("AGENTS.md", "new")
            ]
        );
        let paths: Vec<String> = changed.into_iter().map(|c| c.path).collect();
        assert!(commit(&root, " ", &paths).is_err());
        assert!(commit(&root, "No", &["app/A.php".to_owned()]).is_err());
        commit(&root, "Name the page better", &paths).unwrap();
        assert!(in_git(&root).unwrap().changed.is_empty());
        // The code that was ready is still ready, and was not committed.
        assert_eq!(
            git(&root, &["diff", "--cached", "--name-only", "--relative"])
                .unwrap()
                .trim(),
            "app/A.php"
        );

        let all = history(&root, "new.md").unwrap();
        assert_eq!(
            all.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(),
            ["Name the page better", "Start"]
        );
        assert_eq!(all[1].path, ".docs/old [1].md");
        assert!(version(&root, &all[1].hash, &all[1].path)
            .unwrap()
            .starts_with("# Old"));
        assert!(version(&root, "--all", ".docs/new.md").is_err());
        assert!(version(&root, &all[1].hash, "app/A.php").is_err());
    }

    #[test]
    fn says_when_git_leaves_the_docs_alone() {
        let dir = repo();
        put(dir.path(), ".gitignore", ".*\n!.gitignore\n");
        put(dir.path(), ".docs/README.md", "# A\n");
        assert!(in_git(dir.path()).unwrap().ignored);
        let plain = tempfile::tempdir().unwrap();
        assert!(in_git(plain.path()).is_none());
    }
}
