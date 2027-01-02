//! Places in a text: bytes here, lines and columns in an editor.

use std::ops::Range;

/// Where the lines of a text begin.
#[derive(Debug, Clone)]
pub struct Lines(Vec<usize>);

impl Lines {
    /// Reads `text` once.
    pub fn new(text: &str) -> Self {
        let mut starts = vec![0];
        starts.extend(memchr::memchr_iter(b'\n', text.as_bytes()).map(|at| at + 1));
        Self(starts)
    }

    /// The line and the column of a byte, both from 1. Columns are counted the
    /// way an editor does, in UTF-16.
    pub fn place(&self, text: &str, byte: usize) -> (usize, usize) {
        let line = self.0.partition_point(|start| *start <= byte).max(1);
        let start = self.0.get(line - 1).copied().unwrap_or(0);
        let before = text.get(start..byte).unwrap_or_default();
        (line, before.encode_utf16().count() + 1)
    }

    /// The byte at a line and a column, or the nearest there is.
    pub fn byte(&self, text: &str, line: usize, column: usize) -> usize {
        let Some(start) = self.0.get(line.saturating_sub(1)).copied() else {
            return text.len();
        };
        let mut left = column.saturating_sub(1);
        for (at, c) in self.line(text, line).char_indices() {
            if left == 0 {
                return start + at;
            }
            left = left.saturating_sub(c.len_utf16());
        }
        start + self.line(text, line).len()
    }

    /// A line, without what ends it.
    pub fn line<'a>(&self, text: &'a str, line: usize) -> &'a str {
        let start = self
            .0
            .get(line.saturating_sub(1))
            .copied()
            .unwrap_or(text.len());
        let end = self.0.get(line).copied().unwrap_or(text.len());
        text.get(start..end)
            .unwrap_or_default()
            .trim_end_matches(['\n', '\r'])
    }

    /// The byte a line begins at.
    pub fn start(&self, line: usize) -> usize {
        self.0
            .get(line.saturating_sub(1))
            .or(self.0.last())
            .copied()
            .unwrap_or(0)
    }
}

/// The text of a range, or nothing when it is not in the text.
pub fn cut(text: &str, range: Range<usize>) -> &str {
    text.get(range).unwrap_or_default()
}

/// One line out of many, with the spaces of one.
pub fn squeezed(text: &str, most: usize) -> String {
    let mut out = String::new();
    for word in text.split_whitespace() {
        if out.len() + word.len() > most {
            out.push('…');
            break;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(word);
    }
    out
}

/// The space a line begins with.
pub fn indent(line: &str) -> &str {
    cut(line, 0..line.len() - line.trim_start().len())
}

/// Where a word is in a text, and only where it is a word.
pub fn words<'a>(text: &'a str, word: &'a str) -> impl Iterator<Item = usize> + 'a {
    let inside = |b: Option<&u8>| b.is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_');
    memchr::memmem::find_iter(text.as_bytes(), word.as_bytes()).filter(move |at| {
        let bytes = text.as_bytes();
        !(inside(at.checked_sub(1).and_then(|b| bytes.get(b)))
            || inside(bytes.get(at + word.len())))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goes_from_bytes_to_an_editor_and_back() {
        let text = "è = 1;\r\n𝒳 = b;\n";
        let lines = Lines::new(text);
        let b = text.find('b').unwrap_or_default();
        assert_eq!(lines.place(text, b), (2, 6));
        assert_eq!(lines.byte(text, 2, 6), b);
        assert_eq!(lines.line(text, 1), "è = 1;");
        assert_eq!(lines.byte(text, 1, 99), "è = 1;".len());
        assert_eq!(lines.byte(text, 99, 1), text.len());
    }

    #[test]
    fn finds_whole_words() {
        assert_eq!(
            words("user users $user->user_id user", "user").collect::<Vec<_>>(),
            [0, 12, 26]
        );
        assert_eq!(squeezed("a\n   b  c", 99), "a b c");
    }
}
