//! Reads and resolves the marks a merge leaves in a file.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::GitError;

/// A part of a file in conflict.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Block {
    /// Lines both sides agree on.
    Same {
        /// The lines.
        lines: Vec<String>,
    },
    /// Lines they do not agree on.
    Differs {
        /// The lines of the branch checked out.
        ours: Vec<String>,
        /// The lines before either changed them, when git wrote them.
        base: Option<Vec<String>>,
        /// The lines of the other one.
        theirs: Vec<String>,
    },
}

/// What becomes of lines in conflict.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Choice {
    /// The lines of the branch checked out.
    Ours,
    /// The lines of the other one.
    Theirs,
    /// Both, ours first.
    Both,
    /// Both, theirs first.
    BothReversed,
    /// They stay marked.
    Later,
}

/// A block with the bytes it came from.
enum Raw<'a> {
    Same(Vec<&'a [u8]>),
    Differs {
        all: Vec<&'a [u8]>,
        ours: Vec<&'a [u8]>,
        base: Option<Vec<&'a [u8]>>,
        theirs: Vec<&'a [u8]>,
    },
}

/// Whether `line` is a mark: seven of `mark`, then a space or the end.
fn is_mark(line: &[u8], mark: u8) -> bool {
    let line = line.strip_suffix(b"\n").unwrap_or(line);
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    line.strip_prefix([mark; 7].as_slice())
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(b" "))
}

fn read(contents: &[u8]) -> Vec<Raw<'_>> {
    let mut blocks = Vec::new();
    let mut same: Vec<&[u8]> = Vec::new();
    let mut lines = contents.split_inclusive(|b| *b == b'\n');
    while let Some(line) = lines.next() {
        if !is_mark(line, b'<') {
            same.push(line);
            continue;
        }
        let mut all = vec![line];
        let (mut ours, mut base, mut theirs) = (Vec::new(), None, Vec::new());
        let mut in_theirs = false;
        let mut closed = false;
        for line in lines.by_ref() {
            all.push(line);
            if is_mark(line, b'>') && in_theirs {
                closed = true;
                break;
            }
            if is_mark(line, b'|') && !in_theirs && base.is_none() {
                base = Some(Vec::new());
            } else if is_mark(line, b'=') && !in_theirs {
                in_theirs = true;
            } else if in_theirs {
                theirs.push(line);
            } else if let Some(base) = &mut base {
                base.push(line);
            } else {
                ours.push(line);
            }
        }
        if closed {
            if !same.is_empty() {
                blocks.push(Raw::Same(std::mem::take(&mut same)));
            }
            blocks.push(Raw::Differs {
                all,
                ours,
                base,
                theirs,
            });
        } else {
            same.extend(all);
        }
    }
    if !same.is_empty() {
        blocks.push(Raw::Same(same));
    }
    blocks
}

fn text(lines: &[&[u8]]) -> Vec<String> {
    lines
        .iter()
        .map(|l| {
            let text = String::from_utf8_lossy(l);
            text.trim_end_matches(['\n', '\r']).to_owned()
        })
        .collect()
}

/// The blocks of a file, for the screen.
pub(crate) fn parse(contents: &[u8]) -> Vec<Block> {
    read(contents)
        .iter()
        .map(|block| match block {
            Raw::Same(lines) => Block::Same { lines: text(lines) },
            Raw::Differs {
                ours, base, theirs, ..
            } => Block::Differs {
                ours: text(ours),
                base: base.as_deref().map(text),
                theirs: text(theirs),
            },
        })
        .collect()
}

/// A name for exactly these contents.
pub(crate) fn digest(contents: &[u8]) -> String {
    hex::encode(Sha256::digest(contents))
}

/// Adds `lines` to `out`; one that ended the file gets a line end when others
/// follow.
fn write(out: &mut Vec<u8>, lines: &[&[u8]]) {
    for line in lines {
        if !out.is_empty() && !out.ends_with(b"\n") {
            out.push(b'\n');
        }
        out.extend_from_slice(line);
    }
}

/// The file with every conflict settled as `choices` say, in order, and whether
/// none is left.
pub(crate) fn resolve(contents: &[u8], choices: &[Choice]) -> Result<(Vec<u8>, bool), GitError> {
    let blocks = read(contents);
    let conflicts = blocks
        .iter()
        .filter(|b| matches!(b, Raw::Differs { .. }))
        .count();
    if conflicts != choices.len() {
        return Err(GitError::Outdated);
    }
    let mut out = Vec::with_capacity(contents.len());
    let mut settled = true;
    let mut choices = choices.iter();
    for block in &blocks {
        match block {
            Raw::Same(lines) => write(&mut out, lines),
            Raw::Differs {
                all, ours, theirs, ..
            } => match choices.next().copied().unwrap_or(Choice::Later) {
                Choice::Ours => write(&mut out, ours),
                Choice::Theirs => write(&mut out, theirs),
                Choice::Both => {
                    write(&mut out, ours);
                    write(&mut out, theirs);
                }
                Choice::BothReversed => {
                    write(&mut out, theirs);
                    write(&mut out, ours);
                }
                Choice::Later => {
                    settled = false;
                    write(&mut out, all);
                }
            },
        }
    }
    Ok((out, settled))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    const FILE: &str = "one\n<<<<<<< HEAD\nours\n=======\ntheirs\ntheirs too\n>>>>>>> feature\ntwo\n<<<<<<< HEAD\n||||||| base\nold\n=======\nnew\n>>>>>>> feature\n";

    #[test]
    fn marks_become_blocks() {
        let blocks = parse(FILE.as_bytes());
        assert_eq!(blocks.len(), 4);
        assert_eq!(
            blocks[1],
            Block::Differs {
                ours: vec!["ours".into()],
                base: None,
                theirs: vec!["theirs".into(), "theirs too".into()],
            }
        );
        assert_eq!(
            blocks[3],
            Block::Differs {
                ours: vec![],
                base: Some(vec!["old".into()]),
                theirs: vec!["new".into()],
            }
        );
    }

    #[test]
    fn each_conflict_is_settled_on_its_own() {
        for (choices, expected, settled) in [
            (
                [Choice::Ours, Choice::Theirs],
                "one\nours\ntwo\nnew\n",
                true,
            ),
            (
                [Choice::Both, Choice::Ours],
                "one\nours\ntheirs\ntheirs too\ntwo\n",
                true,
            ),
            (
                [Choice::BothReversed, Choice::Ours],
                "one\ntheirs\ntheirs too\nours\ntwo\n",
                true,
            ),
        ] {
            let (out, done) = resolve(FILE.as_bytes(), &choices).unwrap();
            assert_eq!(String::from_utf8(out).unwrap(), expected);
            assert_eq!(done, settled);
        }
        let (out, done) = resolve(FILE.as_bytes(), &[Choice::Later, Choice::Later]).unwrap();
        assert_eq!(out, FILE.as_bytes());
        assert!(!done);
        assert!(resolve(FILE.as_bytes(), &[Choice::Ours]).is_err());
    }

    #[test]
    fn what_only_looks_like_a_mark_is_text() {
        for text in [
            "<<<<<<<< eight\n",
            "<<<<<<< never closed\nx\n",
            "=======\n",
            ">>>>>>> x\n",
            "",
        ] {
            let blocks = parse(text.as_bytes());
            assert!(
                !blocks.iter().any(|b| matches!(b, Block::Differs { .. })),
                "{text}"
            );
            assert_eq!(resolve(text.as_bytes(), &[]).unwrap().0, text.as_bytes());
        }
    }

    #[test]
    fn a_last_line_without_an_end_does_not_swallow_the_next() {
        let file = "<<<<<<< a\nours\n=======\ntheirs\n>>>>>>> b";
        let (out, _) = resolve(file.as_bytes(), &[Choice::Both]).unwrap();
        assert_eq!(out, b"ours\ntheirs\n");
        let mut joined = Vec::new();
        write(&mut joined, &[b"a", b"b\n"]);
        assert_eq!(joined, b"a\nb\n");
    }
}
