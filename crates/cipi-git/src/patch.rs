//! Takes a part of a patch: some of its hunks, or some lines of one.

use serde::Deserialize;

use crate::diff::{LineKind, RawFile, RawHunk, RawLine};
use crate::GitError;

/// What is taken of a hunk.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Part {
    /// Which hunk, from 0.
    pub hunk: usize,
    /// Which of its lines, from 0; all of them when not said.
    #[serde(default)]
    pub lines: Option<Vec<usize>>,
}

/// What is done with it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Pick {
    /// Goes into the next commit.
    Stage,
    /// Comes out of it.
    Unstage,
    /// Is undone in the file.
    Discard,
}

impl Pick {
    /// Whether the patch is undone rather than done.
    pub(crate) fn undoes(self) -> bool {
        self != Self::Stage
    }
}

/// Whether `parts` are all there is, so that the file can be taken whole.
pub(crate) fn is_everything(file: &RawFile<'_>, parts: &[Part]) -> bool {
    file.hunks.iter().enumerate().all(|(i, hunk)| {
        parts.iter().filter(|p| p.hunk == i).any(|part| {
            let Some(lines) = &part.lines else {
                return true;
            };
            hunk.lines
                .iter()
                .enumerate()
                .all(|(n, line)| line.kind == LineKind::Context || lines.contains(&n))
        })
    })
}

/// The first line a range covers. An empty one is written as the line before.
fn first(start: u32, lines: u32) -> i64 {
    i64::from(start) + i64::from(lines == 0)
}

fn start(first: i64, lines: u32) -> i64 {
    (first - i64::from(lines == 0)).max(0)
}

/// The lines of a hunk with the ones not taken turned into what is there
/// already: the side the patch is applied to must stay as it is.
fn take<'a>(hunk: &RawHunk<'a>, lines: Option<&[usize]>, undo: bool) -> Vec<RawLine<'a>> {
    let there = if undo {
        LineKind::Added
    } else {
        LineKind::Removed
    };
    hunk.lines
        .iter()
        .enumerate()
        .filter_map(|(i, line)| {
            let taken = lines.is_none_or(|l| l.contains(&i));
            if taken || line.kind == LineKind::Context {
                Some(*line)
            } else if line.kind == there {
                Some(RawLine {
                    kind: LineKind::Context,
                    ..*line
                })
            } else {
                None
            }
        })
        .collect()
}

fn count(lines: &[RawLine<'_>], not: LineKind) -> u32 {
    u32::try_from(lines.iter().filter(|l| l.kind != not).count()).unwrap_or(u32::MAX)
}

/// Whether the file could end where a line says it does: nothing of the same
/// side may follow.
fn ends_make_sense(lines: &[RawLine<'_>]) -> bool {
    lines.iter().enumerate().all(|(i, line)| {
        !line.unended
            || lines.iter().skip(i + 1).all(|next| match line.kind {
                LineKind::Context => false,
                LineKind::Added => next.kind == LineKind::Removed,
                LineKind::Removed => next.kind == LineKind::Added,
            })
    })
}

/// `--- a/x` or `+++ b/x` as a line of the other side, quotes and all.
fn other_side(line: &[u8], mark: &str, dir: &str) -> Vec<u8> {
    let name = line.get(4..).unwrap_or_default();
    let (quote, name) = match name.strip_prefix(b"\"") {
        Some(rest) => ("\"", rest),
        None => ("", name),
    };
    let mut out = format!("{mark} {quote}{dir}").into_bytes();
    out.extend_from_slice(name.get(1..).unwrap_or_default());
    out
}

/// The header of the partial patch. A part never creates or deletes the file,
/// except when it brings back lines of one that is gone.
fn header(file: &RawFile<'_>, undo: bool) -> Vec<u8> {
    let named = |mark: &str| {
        file.header
            .iter()
            .copied()
            .find(|l| l.starts_with(mark.as_bytes()) && !l.ends_with(b"/dev/null"))
    };
    let mut out = Vec::new();
    let mut push = |line: &[u8]| {
        out.extend_from_slice(line);
        out.push(b'\n');
    };
    if undo && file.deletes() {
        for line in file.header.iter().filter(|l| !l.starts_with(b"index ")) {
            push(line);
        }
        return out;
    }
    let Some(name) = named("+++ ").or_else(|| named("--- ")) else {
        return out;
    };
    let (old, new) = (other_side(name, "---", "a"), other_side(name, "+++", "b"));
    let side = |line: &[u8]| {
        let name = line.get(4..).unwrap_or_default();
        name.strip_suffix(b"\t").unwrap_or(name).to_vec()
    };
    push(&[b"diff --git ".as_slice(), &side(&old), b" ", &side(&new)].concat());
    push(&old);
    push(&new);
    out
}

/// Builds the patch of `parts`, for `git apply` or, when `undo`, for
/// `git apply --reverse`.
pub(crate) fn part_of(file: &RawFile<'_>, parts: &[Part], undo: bool) -> Result<Vec<u8>, GitError> {
    let mut out = header(file, undo);
    let mut moved = 0_i64;
    let mut any = false;
    for (i, hunk) in file.hunks.iter().enumerate() {
        let Some(part) = parts.iter().find(|p| p.hunk == i) else {
            continue;
        };
        let lines = take(hunk, part.lines.as_deref(), undo);
        if lines.iter().all(|l| l.kind == LineKind::Context) {
            continue;
        }
        if !ends_make_sense(&lines) {
            return Err(GitError::Inseparable);
        }
        any = true;
        let (old, new) = (
            count(&lines, LineKind::Added),
            count(&lines, LineKind::Removed),
        );
        let (old_first, new_first) = if undo {
            let at = first(hunk.new.0, hunk.new.1);
            (at - moved, at)
        } else {
            let at = first(hunk.old.0, hunk.old.1);
            (at, at + moved)
        };
        moved += i64::from(new) - i64::from(old);
        let ranges = format!(
            "@@ -{},{old} +{},{new} @@\n",
            start(old_first, old),
            start(new_first, new)
        );
        out.extend_from_slice(ranges.as_bytes());
        for line in lines {
            out.push(match line.kind {
                LineKind::Context => b' ',
                LineKind::Added => b'+',
                LineKind::Removed => b'-',
            });
            out.extend_from_slice(line.text);
            out.push(b'\n');
            if line.unended {
                out.extend_from_slice(b"\\ No newline at end of file\n");
            }
        }
    }
    if any {
        Ok(out)
    } else {
        Err(GitError::Impossible("Choose at least one changed line."))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::diff::split;

    const PATCH: &str = "diff --git a/a.txt b/a.txt
index 1..2 100644
--- a/a.txt
+++ b/a.txt
@@ -1,3 +1,4 @@
 one
-two
+TWO
+two and a half
 three
@@ -10,2 +11,3 @@ here
 ten
+ten and a half
 eleven
";

    fn build(patch: &str, parts: &[Part], undo: bool) -> Result<String, GitError> {
        let files = split(patch.as_bytes());
        part_of(&files[0], parts, undo).map(|p| String::from_utf8(p).unwrap())
    }

    fn part(hunk: usize, lines: Option<&[usize]>) -> Part {
        Part {
            hunk,
            lines: lines.map(<[usize]>::to_vec),
        }
    }

    const HEADER: &str = "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n";

    #[test]
    fn a_later_hunk_alone_lands_where_the_file_is_now() {
        for (undo, expected) in [
            (false, "@@ -10,2 +10,3 @@\n ten\n+ten and a half\n eleven\n"),
            (true, "@@ -11,2 +11,3 @@\n ten\n+ten and a half\n eleven\n"),
        ] {
            let got = build(PATCH, &[part(1, None)], undo).unwrap();
            assert_eq!(got, format!("{HEADER}{expected}"));
        }
    }

    #[test]
    fn lines_not_taken_stay_as_they_are_there() {
        for (lines, undo, expected) in [
            (
                &[1, 2][..],
                false,
                "@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n",
            ),
            (
                &[3][..],
                false,
                "@@ -1,3 +1,4 @@\n one\n two\n+two and a half\n three\n",
            ),
            (
                &[3][..],
                true,
                "@@ -1,3 +1,4 @@\n one\n TWO\n+two and a half\n three\n",
            ),
            (
                &[1][..],
                true,
                "@@ -1,5 +1,4 @@\n one\n-two\n TWO\n two and a half\n three\n",
            ),
        ] {
            let got = build(PATCH, &[part(0, Some(lines))], undo).unwrap();
            assert_eq!(got, format!("{HEADER}{expected}"), "{lines:?} {undo}");
        }
    }

    #[test]
    fn a_choice_without_changes_is_refused() {
        for parts in [vec![], vec![part(0, Some(&[0]))], vec![part(9, None)]] {
            assert!(matches!(
                build(PATCH, &parts, false),
                Err(GitError::Impossible(_))
            ));
        }
    }

    #[test]
    fn a_part_of_a_new_file_does_not_create_it() {
        let patch = "diff --git a/n b/n\nnew file mode 100644\nindex 0..1\n--- /dev/null\n+++ b/n\n@@ -0,0 +1,2 @@\n+a\n+b\n";
        let got = build(patch, &[part(0, Some(&[1]))], true).unwrap();
        assert_eq!(
            got,
            "diff --git a/n b/n\n--- a/n\n+++ b/n\n@@ -1,1 +1,2 @@\n a\n+b\n"
        );
    }

    #[test]
    fn a_part_of_a_deleted_file_brings_it_back() {
        let patch = "diff --git a/n b/n\ndeleted file mode 100644\nindex 1..0\n--- a/n\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n";
        let got = build(patch, &[part(0, Some(&[1]))], true).unwrap();
        assert_eq!(got, "diff --git a/n b/n\ndeleted file mode 100644\n--- a/n\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-b\n");
        let got = build(patch, &[part(0, Some(&[1]))], false).unwrap();
        assert_eq!(
            got,
            "diff --git a/n b/n\n--- a/n\n+++ b/n\n@@ -1,2 +1,1 @@\n a\n-b\n"
        );
    }

    #[test]
    fn a_file_without_a_last_line_end_is_not_torn() {
        let patch = "diff --git a/n b/n\n--- a/n\n+++ b/n\n@@ -1 +1,2 @@\n-a\n\\ No newline at end of file\n+a\n+b\n";
        assert!(matches!(
            build(patch, &[part(0, Some(&[2]))], false),
            Err(GitError::Inseparable)
        ));
        let got = build(patch, &[part(0, None)], false).unwrap();
        assert!(got.ends_with("-a\n\\ No newline at end of file\n+a\n+b\n"));
    }

    #[test]
    fn quoted_names_keep_their_quotes() {
        let patch = "diff --git \"a/t\\tb\" \"b/t\\tb\"\n--- \"a/t\\tb\"\n+++ \"b/t\\tb\"\n@@ -1 +1 @@\n-a\n+b\n";
        let got = build(patch, &[part(0, None)], false).unwrap();
        assert!(got
            .starts_with("diff --git \"a/t\\tb\" \"b/t\\tb\"\n--- \"a/t\\tb\"\n+++ \"b/t\\tb\"\n"));
    }

    #[test]
    fn everything_is_told_apart_from_a_part() {
        let files = split(PATCH.as_bytes());
        for (parts, all) in [
            (vec![part(0, None), part(1, None)], true),
            (vec![part(0, Some(&[1, 2, 3])), part(1, Some(&[1]))], true),
            (vec![part(0, None)], false),
            (vec![part(0, Some(&[1, 2])), part(1, None)], false),
        ] {
            assert_eq!(is_everything(&files[0], &parts), all, "{parts:?}");
        }
    }
}
