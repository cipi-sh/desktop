//! The code of a site, understood: where a name is from, who uses it, what
//! can be written here, and changes that are done everywhere at once. The
//! reading is in `cipi-code`; here are the sites it was asked about, and the
//! files that a change writes.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use cipi_code::ask::{About, Family_, Line, Spot, Uses};
use cipi_code::change::{Action, Move, Plan, Preview, Selection};
use cipi_code::complete::Offer;
use cipi_code::project::Project;
use cipi_platform::{IdeLauncher, SystemOpener, TerminalLauncher};
use serde::{Deserialize, Serialize};

use super::{blocking, site_env, site_files};
use crate::error::GuiError;

/// How many sites are kept read: one is a few tens of megabytes.
const KEPT: usize = 3;
/// How many changes can be taken back.
const TAKEN_BACK: usize = 10;

/// A site that was read.
struct Held {
    project: Project,
    /// The change that was shown last, waiting for a yes.
    plan: Option<(u64, Plan)>,
    done: VecDeque<Undo>,
}

/// The sites asked about, the last one first.
type Sites = Vec<(PathBuf, Arc<Mutex<Held>>)>;
static SITES: Mutex<Sites> = Mutex::new(Vec::new());
static NEXT: AtomicU64 = AtomicU64::new(1);

fn held(root: &Path) -> Arc<Mutex<Held>> {
    let mut sites = SITES.lock().unwrap_or_else(PoisonError::into_inner);
    let found = sites.iter().position(|(r, _)| r == root);
    let (root, held) = match found {
        Some(at) => sites.remove(at),
        None => (
            root.to_path_buf(),
            Arc::new(Mutex::new(Held {
                project: Project::new(root),
                plan: None,
                done: VecDeque::new(),
            })),
        ),
    };
    sites.insert(0, (root, held.clone()));
    sites.truncate(KEPT);
    held
}

fn lock(held: &Mutex<Held>) -> MutexGuard<'_, Held> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
}

fn no(message: impl Into<String>) -> GuiError {
    GuiError {
        code: "refused".to_owned(),
        message: message.into(),
    }
}

/// Where something is asked: a place counted from 1, and what is in the
/// editor and not on the disk.
#[derive(Debug, Deserialize)]
pub struct Here {
    path: String,
    line: usize,
    column: usize,
    #[serde(default)]
    drafts: HashMap<String, String>,
}

/// Asks a site something, with what is in the editor in place of the disk.
async fn ask<T: Send + 'static>(
    site: String,
    drafts: HashMap<String, String>,
    run: impl FnOnce(&mut Held, &Path) -> Result<T, GuiError> + Send + 'static,
) -> Result<T, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || {
        for path in drafts.keys() {
            site_env::inside(&root, path)?;
        }
        let held = held(&root);
        let mut held = lock(&held);
        held.project.open(drafts);
        run(&mut held, &root)
    })
    .await
}

/// Reads the code of a site before anything is asked. Says how many files
/// there are.
#[tauri::command]
pub async fn site_code_ready(site: String) -> Result<usize, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || {
        let held = held(&root);
        let mut held = lock(&held);
        held.project.refresh();
        Ok(held.project.files().filter(|(_, f)| f.ours).count())
    })
    .await
}

/// What is under the cursor, and where it is from.
#[tauri::command]
pub async fn site_code_about(site: String, here: Here) -> Result<Option<About>, GuiError> {
    let Here {
        path,
        line,
        column,
        drafts,
    } = here;
    ask(site, drafts, move |held, _| {
        Ok(held.project.about(&path, line, column))
    })
    .await
}

/// Who uses it.
#[tauri::command]
pub async fn site_code_uses(site: String, here: Here) -> Result<Option<Uses>, GuiError> {
    let Here {
        path,
        line,
        column,
        drafts,
    } = here;
    ask(site, drafts, move |held, _| {
        Ok(held.project.uses(&path, line, column))
    })
    .await
}

/// What a class comes from, and what comes from it.
#[tauri::command]
pub async fn site_code_tree(site: String, here: Here) -> Result<Option<Family_>, GuiError> {
    let Here {
        path,
        line,
        column,
        drafts,
    } = here;
    ask(site, drafts, move |held, _| {
        Ok(held.project.tree(&path, line, column))
    })
    .await
}

/// Where something that is promised is done.
#[tauri::command]
pub async fn site_code_implementations(site: String, here: Here) -> Result<Vec<Spot>, GuiError> {
    let Here {
        path,
        line,
        column,
        drafts,
    } = here;
    ask(site, drafts, move |held, _| {
        Ok(held.project.implementations(&path, line, column))
    })
    .await
}

/// What can be written here. `asked` is when the user asks for it, even where
/// nothing is written yet.
#[tauri::command]
pub async fn site_code_complete(
    site: String,
    here: Here,
    asked: bool,
) -> Result<Option<Offer>, GuiError> {
    let Here {
        path,
        line,
        column,
        drafts,
    } = here;
    ask(site, drafts, move |held, _| {
        Ok(held.project.complete(&path, line, column, asked))
    })
    .await
}

/// What a file defines.
#[tauri::command]
pub async fn site_code_outline(
    site: String,
    path: String,
    drafts: HashMap<String, String>,
) -> Result<Vec<Line>, GuiError> {
    ask(site, drafts, move |held, _| Ok(held.project.outline(&path))).await
}

/// The classes, functions and methods of the site that are like `query`.
#[tauri::command]
pub async fn site_code_symbols(
    site: String,
    query: String,
    drafts: HashMap<String, String>,
) -> Result<Vec<Spot>, GuiError> {
    ask(site, drafts, move |held, _| {
        Ok(held.project.symbols(&query, 60))
    })
    .await
}

// ── Changes ─────────────────────────────────────────────────────────────

/// What is selected.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Selected {
    from: (usize, usize),
    to: (usize, usize),
}

impl From<Selected> for Selection {
    fn from(s: Selected) -> Self {
        Self {
            from: s.from,
            to: s.to,
        }
    }
}

/// What can be done here.
#[tauri::command]
pub async fn site_code_actions(
    site: String,
    path: String,
    selected: Selected,
    drafts: HashMap<String, String>,
) -> Result<Vec<Action>, GuiError> {
    ask(site, drafts, move |held, _| {
        Ok(held.project.actions(&path, selected.into()))
    })
    .await
}

/// A change that was asked for.
#[derive(Debug, Deserialize)]
pub struct Wanted {
    path: String,
    selected: Selected,
    id: String,
    #[serde(default)]
    value: String,
    #[serde(default)]
    with: String,
}

/// A change that was not done yet.
#[derive(Debug, Serialize)]
pub struct Shown {
    /// To say yes to this one, and not to one that came after.
    id: u64,
    #[serde(flatten)]
    preview: Preview,
}

/// What a change would do. Nothing is written.
#[tauri::command]
pub async fn site_code_plan(
    site: String,
    wanted: Wanted,
    drafts: HashMap<String, String>,
) -> Result<Shown, GuiError> {
    ask(site, drafts, move |held, _| {
        let plan = held
            .project
            .plan(
                &wanted.path,
                wanted.selected.into(),
                &wanted.id,
                &wanted.value,
                &wanted.with,
            )
            .map_err(no)?;
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let preview = plan.preview();
        held.plan = Some((id, plan));
        Ok(Shown { id, preview })
    })
    .await
}

/// A file that a change wrote.
#[derive(Debug, Clone)]
struct Wrote {
    path: String,
    before: String,
    after: String,
}

/// A change that was done, to take it back.
#[derive(Debug, Clone)]
struct Undo {
    id: u64,
    files: Vec<Wrote>,
    moves: Vec<Move>,
}

/// What was done.
#[derive(Debug, Serialize)]
pub struct Done {
    /// To take it back.
    id: u64,
    /// How many files changed.
    files: usize,
    /// The files that are in the editor and not saved: their new text, that
    /// the editor puts in place.
    drafts: HashMap<String, String>,
    /// The files that have another name.
    moves: Vec<Move>,
}

/// Writes all of `files`, or none of them.
fn write_all(root: &Path, files: &[Wrote]) -> Result<(), GuiError> {
    for (i, file) in files.iter().enumerate() {
        if let Err(e) = site_files::write(root, &file.path, file.after.as_bytes(), None) {
            for done in files.iter().take(i) {
                let _ = site_files::write(root, &done.path, done.before.as_bytes(), None);
            }
            return Err(e);
        }
    }
    Ok(())
}

/// Gives the files their new names, all of them or none.
fn move_all(root: &Path, moves: &[Move]) -> Result<(), GuiError> {
    for (i, each) in moves.iter().enumerate() {
        let folder = each.to.rsplit_once('/').map_or("", |(folder, _)| folder);
        let made = if folder.is_empty() || root.join(folder).is_dir() {
            Ok(())
        } else {
            site_files::make(root, folder, site_files::Kind::Folder)
        };
        if let Err(e) = made.and_then(|()| site_files::rename(root, &each.from, &each.to)) {
            for done in moves.iter().take(i) {
                let _ = site_files::rename(root, &done.to, &done.from);
            }
            return Err(e);
        }
    }
    Ok(())
}

fn theirs(path: &str) -> bool {
    path.split('/').any(|p| p == "node_modules") || path.starts_with("vendor/")
}

fn apply(
    held: &mut Held,
    root: &Path,
    id: u64,
    skip: &HashSet<usize>,
    open: &HashSet<String>,
) -> Result<Done, GuiError> {
    let Some((_, plan)) = held.plan.take_if(|(known, _)| *known == id) else {
        return Err(no("This change is not waiting any more. Ask for it again."));
    };
    let mut files = Vec::new();
    let mut drafts = HashMap::new();
    for path in plan.paths() {
        if theirs(&path) {
            return Err(no(format!("{path} is of a package, which is not changed.")));
        }
        let before = held
            .project
            .text(&path)
            .ok_or_else(|| no(format!("{path} is not there any more.")))?;
        let after = plan.after(&path, &before, skip).map_err(no)?;
        if after == before {
            continue;
        }
        if open.contains(&path) {
            drafts.insert(path, after);
        } else {
            files.push(Wrote {
                path,
                before,
                after,
            });
        }
    }
    write_all(root, &files)?;
    if let Err(e) = move_all(root, &plan.moves) {
        for file in &files {
            let _ = site_files::write(root, &file.path, file.before.as_bytes(), None);
        }
        return Err(e);
    }
    held.project.stale();
    let done = Done {
        id,
        files: files.len() + drafts.len(),
        drafts,
        moves: plan.moves.clone(),
    };
    held.done.push_front(Undo {
        id,
        files,
        moves: plan.moves,
    });
    held.done.truncate(TAKEN_BACK);
    Ok(done)
}

/// Does the change that was shown, without the pieces in `skip`.
#[tauri::command]
pub async fn site_code_apply(
    site: String,
    id: u64,
    skip: Vec<usize>,
    drafts: HashMap<String, String>,
) -> Result<Done, GuiError> {
    let open = drafts.keys().cloned().collect();
    ask(site, drafts, move |held, root| {
        apply(held, root, id, &skip.into_iter().collect(), &open)
    })
    .await
}

fn take_back(held: &mut Held, root: &Path, id: u64) -> Result<Done, GuiError> {
    let at = held.done.iter().position(|u| u.id == id);
    let Some(undo) = at.and_then(|at| held.done.get(at)).cloned() else {
        return Err(no("It was done too long ago to take it back from here."));
    };
    // Where a file is now.
    let now = |path: &str| {
        let moved = undo.moves.iter().find(|m| m.from == path);
        moved.map_or_else(|| path.to_owned(), |m| m.to.clone())
    };
    for file in &undo.files {
        let path = now(&file.path);
        let text = std::fs::read_to_string(site_env::inside(root, &path)?).unwrap_or_default();
        if text != file.after {
            return Err(no(format!(
                "{path} was changed since, so nothing is taken back."
            )));
        }
    }
    let back: Vec<Move> = undo
        .moves
        .iter()
        .map(|m| Move {
            from: m.to.clone(),
            to: m.from.clone(),
        })
        .collect();
    move_all(root, &back)?;
    let files: Vec<Wrote> = undo
        .files
        .iter()
        .map(|f| Wrote {
            path: f.path.clone(),
            before: f.after.clone(),
            after: f.before.clone(),
        })
        .collect();
    write_all(root, &files)?;
    held.done.retain(|u| u.id != id);
    held.project.stale();
    Ok(Done {
        id,
        files: files.len(),
        drafts: HashMap::new(),
        moves: back,
    })
}

/// Takes a change back, if nobody touched its files since. What was in the
/// editor is taken back there.
#[tauri::command]
pub async fn site_code_undo(site: String, id: u64) -> Result<Done, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || {
        let held = held(&root);
        let mut held = lock(&held);
        take_back(&mut held, &root, id)
    })
    .await
}

// ── Out of Cipi ─────────────────────────────────────────────────────────

/// A file and a place in it, for another program.
#[derive(Debug, Deserialize)]
pub struct Place {
    path: String,
    #[serde(default)]
    line: usize,
    #[serde(default)]
    column: usize,
}

/// Opens the site, or one of its files at its line, in another program: an
/// editor by its id, `text` for the text editor of the computer, `terminal`
/// or `folder`.
#[tauri::command]
pub async fn site_open_outside(
    site: String,
    place: Option<Place>,
    with: String,
) -> Result<(), GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || {
        let file = match &place {
            Some(place) => Some(site_env::inside(&root, &place.path)?),
            None => None,
        };
        let opener = cipi_platform::ActiveSystemOpener::new();
        let near = file.as_deref().and_then(Path::parent).unwrap_or(&root);
        let opened = match with.as_str() {
            "text" => opener.open_text(file.as_deref().unwrap_or(&root)),
            "folder" => opener.open_path(near),
            "terminal" => cipi_platform::ActiveTerminalLauncher::new().open_terminal(near),
            id => {
                let launcher = cipi_platform::ActiveIdeLauncher::new();
                let found = launcher.detect().into_iter().find(|i| i.id == id);
                let found = found.ok_or_else(|| GuiError {
                    code: "no_editor".to_owned(),
                    message: "This editor is not installed any more. Choose another one."
                        .to_owned(),
                })?;
                match (&file, &place) {
                    (Some(file), Some(place)) => launcher.launch_at(
                        &found,
                        &root,
                        file,
                        place.line.max(1),
                        place.column.max(1),
                    ),
                    _ => launcher.launch(&found, &root),
                }
            }
        };
        opened.map_err(|e| GuiError::internal(e.to_string()))
    })
    .await
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn site(files: &[(&str, &str)]) -> (tempfile::TempDir, PathBuf) {
        let top = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let at = top.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        }
        let root = top.path().canonicalize().unwrap();
        (top, root)
    }

    fn shop() -> (tempfile::TempDir, PathBuf) {
        site(&[
            (
                "composer.json",
                r#"{"autoload":{"psr-4":{"App\\":"app/"}}}"#,
            ),
            (
                "app/Order.php",
                "<?php\n\nnamespace App;\n\nclass Order\n{\n}\n",
            ),
            (
                "app/Cashier.php",
                "<?php\n\nnamespace App;\n\nclass Cashier\n{\n    public Order $order;\n}\n",
            ),
        ])
    }

    fn plan(held: &mut Held, id: u64, to: &str, what: &str) {
        let here = Selection {
            from: (5, 8),
            to: (5, 8),
        };
        let plan = held
            .project
            .plan("app/Order.php", here, what, to, "")
            .unwrap();
        held.plan = Some((id, plan));
    }

    fn read(root: &Path, path: &str) -> String {
        std::fs::read_to_string(root.join(path)).unwrap_or_default()
    }

    #[test]
    fn a_change_is_done_and_taken_back() {
        let (_top, root) = shop();
        let held = held(&root);
        let mut held = lock(&held);
        plan(&mut held, 7, "App\\Sales", "move");
        let none = HashSet::new();
        // An older change is not this one.
        assert_eq!(
            apply(&mut held, &root, 6, &none, &HashSet::new())
                .unwrap_err()
                .code,
            "refused"
        );
        let done = apply(&mut held, &root, 7, &none, &HashSet::new()).unwrap();
        assert_eq!(
            (done.files, done.moves[0].to.as_str()),
            (2, "app/Sales/Order.php")
        );
        assert!(read(&root, "app/Sales/Order.php").contains("namespace App\\Sales;"));
        assert!(read(&root, "app/Cashier.php").contains("use App\\Sales\\Order;"));
        assert!(!root.join("app/Order.php").exists());

        take_back(&mut held, &root, 7).unwrap();
        assert!(read(&root, "app/Order.php").contains("namespace App;"));
        assert!(!read(&root, "app/Cashier.php").contains("use "));
        assert_eq!(take_back(&mut held, &root, 7).unwrap_err().code, "refused");
    }

    #[test]
    fn what_is_not_saved_is_left_to_the_editor() {
        let (_top, root) = shop();
        let held = held(&root);
        let mut held = lock(&held);
        let draft = read(&root, "app/Cashier.php").replace("$order;", "$order; // mine");
        held.project
            .open(HashMap::from([("app/Cashier.php".to_owned(), draft)]));
        plan(&mut held, 8, "Purchase", "rename");
        let open = HashSet::from(["app/Cashier.php".to_owned()]);
        let done = apply(&mut held, &root, 8, &HashSet::new(), &open).unwrap();
        assert!(done.drafts["app/Cashier.php"].contains("public Purchase $order; // mine"));
        assert!(read(&root, "app/Cashier.php").contains("public Order $order;"));
        assert!(root.join("app/Purchase.php").exists());
    }

    #[test]
    fn nothing_is_taken_back_over_what_came_after() {
        let (_top, root) = shop();
        let held = held(&root);
        let mut held = lock(&held);
        plan(&mut held, 9, "Purchase", "rename");
        apply(&mut held, &root, 9, &HashSet::new(), &HashSet::new()).unwrap();
        std::fs::write(root.join("app/Cashier.php"), "<?php // other\n").unwrap();
        let error = take_back(&mut held, &root, 9).unwrap_err();
        assert!(error.message.contains("app/Cashier.php"));
        assert!(root.join("app/Purchase.php").exists());
    }

    #[test]
    fn a_change_that_cannot_be_finished_leaves_everything_as_it_was() {
        let (_top, root) = shop();
        let held = held(&root);
        let mut held = lock(&held);
        plan(&mut held, 10, "Purchase", "rename");
        // Somebody takes the name in the meantime.
        std::fs::write(root.join("app/Purchase.php"), "<?php\n").unwrap();
        assert!(apply(&mut held, &root, 10, &HashSet::new(), &HashSet::new()).is_err());
        assert!(read(&root, "app/Order.php").contains("class Order"));
        assert!(read(&root, "app/Cashier.php").contains("public Order $order;"));
    }
}
