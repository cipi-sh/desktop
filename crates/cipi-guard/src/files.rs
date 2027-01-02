//! The files of a project that somebody wrote.

use std::path::Path;

use ignore::WalkBuilder;

/// Read whole, line by line: what is bigger is not something people write.
const MAX_BYTES: u64 = 1024 * 1024;
/// More files than this are not looked at, so that a scan has an end.
const MAX_FILES: usize = 30_000;
/// Made by others, and checked by name and version.
const NOT_WRITTEN_HERE: [&str; 9] = [
    "vendor",
    "node_modules",
    ".git",
    "wp-admin",
    "wp-includes",
    ".idea",
    "bower_components",
    "dist",
    "build",
];

/// What to look at in a project.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Which {
    /// What goes to the repository: an ignored file is where a secret belongs.
    Kept,
    /// Also what is ignored, as the web server makes no difference.
    Every,
}

/// Calls `each` with the path from `root` and the text of each file `wanted`
/// says yes to. May block.
pub(crate) fn each(
    root: &Path,
    which: Which,
    wanted: impl Fn(&str) -> bool,
    mut each: impl FnMut(&str, &str),
) {
    let kept = which == Which::Kept;
    let walk = WalkBuilder::new(root)
        .hidden(false)
        .follow_links(false)
        .require_git(false)
        .git_ignore(kept)
        .git_global(kept)
        .git_exclude(kept)
        .ignore(kept)
        .parents(false)
        .filter_entry(|e| {
            e.depth() == 0
                || !e.file_type().is_some_and(|t| t.is_dir())
                || !NOT_WRITTEN_HERE.contains(&e.file_name().to_string_lossy().as_ref())
        })
        .build();
    for entry in walk
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()))
        .take(MAX_FILES)
    {
        let Some(path) = relative(root, entry.path()) else {
            continue;
        };
        if !wanted(&path) || entry.metadata().map_or(true, |m| m.len() > MAX_BYTES) {
            continue;
        }
        if let Ok(text) = std::fs::read_to_string(entry.path()) {
            each(&path, &text);
        }
    }
}

/// The path from `root`, with `/` on every system.
pub(crate) fn relative(root: &Path, path: &Path) -> Option<String> {
    let parts: Vec<_> = path
        .strip_prefix(root)
        .ok()?
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect();
    Some(parts.join("/"))
}

/// The ending of a name, in lower case: `php` for `a.PHP`.
pub(crate) fn ending(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.rsplit_once('.')
        .map_or_else(String::new, |(_, end)| end.to_lowercase())
}

/// The lines of a text with their number, from 1.
pub(crate) fn lines(text: &str) -> impl Iterator<Item = (u32, &str)> {
    text.lines()
        .zip(1_u32..)
        .map(|(line, number)| (number, line))
}
