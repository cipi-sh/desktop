//! Reads the patches git writes. What the screens get is text; the bytes are
//! kept beside it, so that a part of a patch can be handed back to git as it
//! was, whatever the file's encoding.

use serde::Serialize;
use sha2::{Digest, Sha256};

/// The most lines of a diff a screen is given.
const MAX_LINES: usize = 12_000;

/// The most characters of a line: one that is longer was not written by hand.
const MAX_WIDTH: usize = 2_000;

/// What happened to a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Change {
    /// New.
    Added,
    /// Other contents, or another mode.
    Modified,
    /// Gone.
    Deleted,
    /// At another path.
    Renamed,
    /// Made from another one.
    Copied,
    /// A file that became a link, or the other way round.
    TypeChanged,
    /// Not known to git yet.
    Untracked,
}

impl Change {
    /// Reads the letter git writes for it.
    pub(crate) fn from_letter(letter: char) -> Option<Self> {
        Some(match letter {
            'A' => Self::Added,
            'M' => Self::Modified,
            'D' => Self::Deleted,
            'R' => Self::Renamed,
            'C' => Self::Copied,
            'T' => Self::TypeChanged,
            _ => return None,
        })
    }
}

/// Which side a line is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LineKind {
    /// On both.
    Context,
    /// Only after.
    Added,
    /// Only before.
    Removed,
}

/// A line of a hunk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DiffLine {
    /// Which side it is on.
    pub kind: LineKind,
    /// What it says, without its end.
    pub text: String,
    /// The file ends here without a line end.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub unended: bool,
}

/// Lines that changed close to each other.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Hunk {
    /// Its first line before.
    pub old_start: u32,
    /// How many lines it had.
    pub old_lines: u32,
    /// Its first line after.
    pub new_start: u32,
    /// How many lines it has.
    pub new_lines: u32,
    /// The function or class it is in, when git can tell.
    pub heading: String,
    /// Its lines.
    pub lines: Vec<DiffLine>,
}

/// What changed in one file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FileDiff {
    /// Where the file is.
    pub path: String,
    /// Where it was, when it was renamed or copied.
    pub from: Option<String>,
    /// What happened to it.
    pub change: Change,
    /// Its mode before and after, when that changed too.
    pub mode: Option<(String, String)>,
    /// It is not text.
    pub binary: bool,
    /// How many lines were added.
    pub added: u32,
    /// How many were removed.
    pub removed: u32,
    /// What changed.
    pub hunks: Vec<Hunk>,
    /// It is longer than what is given here.
    pub cut: bool,
    /// Names this very diff, to take a part of it later.
    pub digest: String,
}

/// A line as it is in the patch.
#[derive(Debug, Clone, Copy)]
pub(crate) struct RawLine<'a> {
    pub(crate) kind: LineKind,
    /// Its bytes, without the mark before and the line end after.
    pub(crate) text: &'a [u8],
    pub(crate) unended: bool,
}

/// A hunk as it is in the patch.
#[derive(Debug, Clone)]
pub(crate) struct RawHunk<'a> {
    pub(crate) old: (u32, u32),
    pub(crate) new: (u32, u32),
    pub(crate) heading: &'a [u8],
    pub(crate) lines: Vec<RawLine<'a>>,
}

/// The patch of one file, borrowed from what git wrote.
#[derive(Debug, Clone)]
pub(crate) struct RawFile<'a> {
    /// All of it.
    pub(crate) bytes: &'a [u8],
    /// The lines before the first hunk.
    pub(crate) header: Vec<&'a [u8]>,
    pub(crate) hunks: Vec<RawHunk<'a>>,
}

fn after<'a>(line: &'a [u8], prefix: &str) -> Option<&'a [u8]> {
    line.strip_prefix(prefix.as_bytes())
}

fn lossy(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// `12,3` or `12`, which is one line.
fn range(text: &str) -> Option<(u32, u32)> {
    match text.split_once(',') {
        Some((start, len)) => Some((start.parse().ok()?, len.parse().ok()?)),
        None => Some((text.parse().ok()?, 1)),
    }
}

/// `@@ -1,2 +3,4 @@ heading`
fn hunk_header(line: &[u8]) -> Option<RawHunk<'_>> {
    let rest = after(line, "@@ -")?;
    let end = rest.windows(3).position(|w| w == b" @@")?;
    let (ranges, heading) = rest.split_at_checked(end)?;
    let (old, new) = std::str::from_utf8(ranges).ok()?.split_once(" +")?;
    let heading = heading.get(3..).unwrap_or_default();
    Some(RawHunk {
        old: range(old)?,
        new: range(new)?,
        heading: heading.strip_prefix(b" ").unwrap_or(heading),
        lines: Vec::new(),
    })
}

/// Splits what `git diff` wrote into its files. Lines of a hunk are counted, so
/// that nothing written in a file can look like the start of another.
pub(crate) fn split(patch: &[u8]) -> Vec<RawFile<'_>> {
    let mut files: Vec<(usize, RawFile<'_>)> = Vec::new();
    let mut at = 0;
    let mut left = (0_u32, 0_u32);
    for line in patch.split_inclusive(|b| *b == b'\n') {
        let start = at;
        at += line.len();
        let line = line.strip_suffix(b"\n").unwrap_or(line);
        let inside = left != (0, 0);
        if !inside && line.starts_with(b"diff --git ") {
            if let Some((from, last)) = files.last_mut() {
                last.bytes = patch.get(*from..start).unwrap_or_default();
            }
            let file = RawFile {
                bytes: &[],
                header: vec![line],
                hunks: Vec::new(),
            };
            files.push((start, file));
            continue;
        }
        let Some((_, file)) = files.last_mut() else {
            continue;
        };
        if !inside {
            if let Some(hunk) = hunk_header(line) {
                left = (hunk.old.1, hunk.new.1);
                file.hunks.push(hunk);
                continue;
            }
        }
        let Some(hunk) = file.hunks.last_mut() else {
            file.header.push(line);
            continue;
        };
        if line.starts_with(b"\\") {
            if let Some(last) = hunk.lines.last_mut() {
                last.unended = true;
            }
            continue;
        }
        if !inside {
            continue;
        }
        let (kind, text) = match line.split_first() {
            Some((b'+', text)) => (LineKind::Added, text),
            Some((b'-', text)) => (LineKind::Removed, text),
            Some((_, text)) => (LineKind::Context, text),
            None => (LineKind::Context, line),
        };
        if kind != LineKind::Added {
            left.0 = left.0.saturating_sub(1);
        }
        if kind != LineKind::Removed {
            left.1 = left.1.saturating_sub(1);
        }
        hunk.lines.push(RawLine {
            kind,
            text,
            unended: false,
        });
    }
    if let Some((from, last)) = files.last_mut() {
        last.bytes = patch.get(*from..).unwrap_or_default();
    }
    files.into_iter().map(|(_, file)| file).collect()
}

/// A path as git writes it in a header: as it is, or in quotes with escapes.
fn unquote(name: &[u8]) -> String {
    let name = name.strip_suffix(b"\t").unwrap_or(name);
    let Some(inner) = name.strip_prefix(b"\"").and_then(|n| n.strip_suffix(b"\"")) else {
        return lossy(name);
    };
    let mut out = Vec::with_capacity(inner.len());
    let mut bytes = inner.iter().copied().peekable();
    while let Some(byte) = bytes.next() {
        if byte != b'\\' {
            out.push(byte);
            continue;
        }
        let Some(escaped) = bytes.next() else { break };
        if (b'0'..=b'7').contains(&escaped) {
            let mut value = u32::from(escaped - b'0');
            for _ in 0..2 {
                if let Some(digit) = bytes.next_if(|b| (b'0'..=b'7').contains(b)) {
                    value = value * 8 + u32::from(digit - b'0');
                }
            }
            out.push(u8::try_from(value).unwrap_or(b'?'));
            continue;
        }
        out.push(match escaped {
            b'a' => 7,
            b'b' => 8,
            b't' => b'\t',
            b'n' => b'\n',
            b'v' => 11,
            b'f' => 12,
            b'r' => b'\r',
            other => other,
        });
    }
    lossy(&out)
}

/// The path in `diff --git a/x b/x`, whose two halves are the same when no
/// other line of the header names the file.
fn path_of_both(line: &[u8]) -> Option<String> {
    let names = after(line, "diff --git ")?;
    let half = names.len().checked_sub(1)? / 2;
    let second = unquote(names.get(half + 1..)?);
    Some(second.strip_prefix("b/").unwrap_or(&second).to_owned())
}

impl RawFile<'_> {
    fn find(&self, prefix: &str) -> Option<&[u8]> {
        self.header.iter().find_map(|line| after(line, prefix))
    }

    fn side(&self, prefix: &str, dir: &str) -> Option<String> {
        let name = unquote(self.find(prefix)?);
        name.strip_prefix(dir).map(str::to_owned)
    }

    /// Whether the patch creates the file.
    pub(crate) fn creates(&self) -> bool {
        self.find("new file mode ").is_some()
    }

    /// Whether the patch deletes the file.
    pub(crate) fn deletes(&self) -> bool {
        self.find("deleted file mode ").is_some()
    }

    /// A name for exactly this patch.
    pub(crate) fn digest(&self) -> String {
        let hash = hex::encode(Sha256::digest(self.bytes));
        hash.get(..16).unwrap_or(&hash).to_owned()
    }

    /// Where the file is after the change.
    pub(crate) fn path(&self) -> String {
        self.find("rename to ")
            .or_else(|| self.find("copy to "))
            .map(unquote)
            .or_else(|| self.side("+++ ", "b/"))
            .or_else(|| self.side("--- ", "a/"))
            .or_else(|| self.header.first().and_then(|line| path_of_both(line)))
            .unwrap_or_default()
    }

    /// The diff as the screens get it, with at most `room` lines.
    fn shown(&self, room: &mut usize) -> FileDiff {
        let renamed = self.find("rename from ");
        let copied = self.find("copy from ");
        let change = if self.creates() {
            Change::Added
        } else if self.deletes() {
            Change::Deleted
        } else if renamed.is_some() {
            Change::Renamed
        } else if copied.is_some() {
            Change::Copied
        } else {
            Change::Modified
        };
        let count = |kind| {
            let all = self.hunks.iter().flat_map(|h| &h.lines);
            u32::try_from(all.filter(|l| l.kind == kind).count()).unwrap_or(u32::MAX)
        };
        let mut cut = false;
        let mut hunks = Vec::new();
        for hunk in &self.hunks {
            if hunk.lines.len() > *room {
                cut = true;
                break;
            }
            *room -= hunk.lines.len();
            hunks.push(Hunk {
                old_start: hunk.old.0,
                old_lines: hunk.old.1,
                new_start: hunk.new.0,
                new_lines: hunk.new.1,
                heading: lossy(hunk.heading),
                lines: hunk.lines.iter().map(DiffLine::from).collect(),
            });
        }
        FileDiff {
            path: self.path(),
            from: renamed.or(copied).map(unquote),
            change,
            mode: self
                .find("old mode ")
                .zip(self.find("new mode "))
                .map(|(old, new)| (lossy(old), lossy(new))),
            binary: self.find("Binary files ").is_some() || self.find("GIT binary patch").is_some(),
            added: count(LineKind::Added),
            removed: count(LineKind::Removed),
            hunks,
            cut,
            digest: self.digest(),
        }
    }
}

impl From<&RawLine<'_>> for DiffLine {
    fn from(line: &RawLine<'_>) -> Self {
        let text = lossy(line.text);
        let text = match text.char_indices().nth(MAX_WIDTH) {
            Some((end, _)) => format!("{}…", text.get(..end).unwrap_or_default()),
            None => text,
        };
        Self {
            kind: line.kind,
            text,
            unended: line.unended,
        }
    }
}

/// Reads a patch for the screens.
pub(crate) fn parse(patch: &[u8]) -> Vec<FileDiff> {
    let mut room = MAX_LINES;
    split(patch)
        .iter()
        .map(|file| file.shown(&mut room))
        .collect()
}

/// The diff of a file git does not know yet: all of it is new.
pub(crate) fn of_new_file(path: &str, contents: &[u8], cut: bool) -> FileDiff {
    let head = contents.get(..8000.min(contents.len())).unwrap_or(contents);
    let binary = head.contains(&0);
    let mut lines: Vec<DiffLine> = Vec::new();
    if !binary {
        for line in contents.split_inclusive(|b| *b == b'\n').take(MAX_LINES) {
            let raw = RawLine {
                kind: LineKind::Added,
                text: line.strip_suffix(b"\n").unwrap_or(line),
                unended: !line.ends_with(b"\n") && !cut,
            };
            lines.push((&raw).into());
        }
    }
    let count = u32::try_from(lines.len()).unwrap_or(u32::MAX);
    let cut = cut || lines.len() == MAX_LINES;
    FileDiff {
        path: path.to_owned(),
        from: None,
        change: Change::Untracked,
        mode: None,
        binary,
        added: count,
        removed: 0,
        hunks: if lines.is_empty() {
            Vec::new()
        } else {
            vec![Hunk {
                old_start: 0,
                old_lines: 0,
                new_start: 1,
                new_lines: count,
                heading: String::new(),
                lines,
            }]
        },
        cut,
        digest: String::new(),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    const TWO_HUNKS: &str = "diff --git a/app/Cart.php b/app/Cart.php
index 1111111..2222222 100644
--- a/app/Cart.php
+++ b/app/Cart.php
@@ -1,4 +1,5 @@
 <?php
-old
+new
+more
 
 end
@@ -20,2 +21,1 @@ class Cart
 keep
-drop
\\ No newline at end of file
diff --git a/b.txt b/b.txt
deleted file mode 100644
index 1111111..0000000
--- a/b.txt
+++ /dev/null
@@ -1 +0,0 @@
-diff --git a/x b/x
";

    #[test]
    fn a_patch_is_files_hunks_and_lines() {
        let files = parse(TWO_HUNKS.as_bytes());
        assert_eq!(files.len(), 2);
        let cart = &files[0];
        assert_eq!(
            (cart.path.as_str(), cart.change),
            ("app/Cart.php", Change::Modified)
        );
        assert_eq!((cart.added, cart.removed), (2, 2));
        assert_eq!(cart.hunks[1].heading, "class Cart");
        assert_eq!((cart.hunks[1].new_start, cart.hunks[1].new_lines), (21, 1));
        assert!(cart.hunks[1].lines[1].unended);
        assert_eq!(cart.hunks[0].lines[4].text, "");
        assert_eq!(files[1].change, Change::Deleted);
        assert_eq!(files[1].hunks[0].lines[0].text, "diff --git a/x b/x");
        assert_ne!(files[0].digest, files[1].digest);
    }

    #[test]
    fn headers_name_the_file_in_every_form() {
        for (patch, path, from, change, binary) in [
            (
                "diff --git a/a b.txt b/a b.txt\nnew file mode 100644\n--- /dev/null\n+++ b/a b.txt\t\n@@ -0,0 +1 @@\n+x\n",
                "a b.txt", None, Change::Added, false,
            ),
            (
                "diff --git a/old.php b/new.php\nsimilarity index 90%\nrename from old.php\nrename to new.php\n",
                "new.php", Some("old.php"), Change::Renamed, false,
            ),
            (
                "diff --git a/logo.png b/logo.png\nindex 1..2 100644\nBinary files a/logo.png and b/logo.png differ\n",
                "logo.png", None, Change::Modified, true,
            ),
            (
                "diff --git a/run b/run\nold mode 100644\nnew mode 100755\n",
                "run", None, Change::Modified, false,
            ),
            (
                "diff --git \"a/tab\\there\" \"b/tab\\there\"\nindex 1..2\n--- \"a/tab\\there\"\n+++ \"b/tab\\there\"\n",
                "tab\there", None, Change::Modified, false,
            ),
        ] {
            let files = parse(patch.as_bytes());
            assert_eq!(files.len(), 1, "{patch}");
            assert_eq!(files[0].path, path);
            assert_eq!(files[0].from.as_deref(), from);
            assert_eq!(files[0].change, change);
            assert_eq!(files[0].binary, binary);
        }
    }

    #[test]
    fn quotes_and_escapes_are_undone() {
        for (name, expected) in [
            ("plain", "plain"),
            ("with space\t", "with space"),
            (r#""a\"b\\c""#, "a\"b\\c"),
            (r#""\303\251t\303\251""#, "été"),
            (r#""broken\"#, r#""broken\"#),
        ] {
            assert_eq!(unquote(name.as_bytes()), expected);
        }
    }

    #[test]
    fn a_flood_of_lines_is_cut_and_counted() {
        let count = MAX_LINES + 1;
        let mut patch = format!(
            "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-x\n+y\n@@ -9,0 +9,{count} @@\n"
        );
        patch.push_str(&"+z\n".repeat(count));
        let wide = format!(
            "diff --git a/b b/b\n--- a/b\n+++ b/b\n@@ -0,0 +1 @@\n+{}\n",
            "w".repeat(3000)
        );
        let files = parse([patch, wide].concat().as_bytes());
        assert!(files[0].cut);
        assert_eq!(files[0].hunks.len(), 1);
        assert_eq!(files[0].added as usize, count + 1);
        assert_eq!(
            files[1].hunks[0].lines[0].text.chars().count(),
            MAX_WIDTH + 1
        );
    }

    #[test]
    fn a_new_file_is_all_added() {
        let diff = of_new_file("a.txt", b"one\ntwo", false);
        assert_eq!((diff.added, diff.change), (2, Change::Untracked));
        assert!(diff.hunks[0].lines[1].unended);
        assert!(of_new_file("a.png", b"\x89PNG\0", false).binary);
        assert!(of_new_file("empty", b"", false).hunks.is_empty());
    }

    #[test]
    fn what_is_not_a_patch_is_nothing() {
        for text in ["", "hello\n", "@@ -1 +1 @@\n-a\n+b\n", "diff --git "] {
            assert!(
                parse(text.as_bytes()).iter().all(|f| f.hunks.is_empty()),
                "{text}"
            );
        }
    }
}
