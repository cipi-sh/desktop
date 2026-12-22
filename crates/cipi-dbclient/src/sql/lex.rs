use super::dialect::Dialect;

/// What a piece of SQL is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Token {
    /// Blanks and comments.
    Blank,
    /// A keyword or a bare name.
    Word,
    /// A number, or anything starting with a digit.
    Number,
    /// A string.
    Text,
    /// A quoted name.
    Name,
    /// `/*!40101`: what follows is a comment to everyone but `MySQL`.
    HintOpen,
    /// Its `*/`.
    HintClose,
    /// Any other single character.
    Symbol(u8),
}

fn is_word_start(b: u8) -> bool {
    b.is_ascii_alphabetic() || b == b'_' || b >= 0x80
}

fn is_word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$') || b >= 0x80
}

/// The token at `at` and where it ends. `None` when it runs to the end of
/// `sql` and more may follow, unless this is the `last` of it.
pub(crate) fn token(dialect: Dialect, sql: &[u8], at: usize, last: bool) -> Option<(Token, usize)> {
    let rest = sql.get(at..)?;
    let first = *rest.first()?;
    let next = rest.get(1).copied();
    if next.is_none() && !last && !matches!(first, b';' | b'(' | b')' | b',') {
        return None;
    }
    let (token, len) = match first {
        b if b.is_ascii_whitespace() => {
            (Token::Blank, while_true(rest, |b| b.is_ascii_whitespace()))
        }
        b'-' if next == Some(b'-') && starts_comment(dialect, rest, last)? => {
            (Token::Blank, line(rest))
        }
        b'#' if dialect == Dialect::Mysql => (Token::Blank, line(rest)),
        b'/' if next == Some(b'*') => {
            if dialect == Dialect::Mysql {
                if let Some(len) = hint(rest) {
                    return Some((Token::HintOpen, at + len));
                }
            }
            return ended(Token::Blank, block(rest, dialect), rest, at, last);
        }
        b'*' if next == Some(b'/') && dialect == Dialect::Mysql => (Token::HintClose, 2),
        b'\'' => {
            let end = quoted(rest, b'\'', dialect == Dialect::Mysql);
            return ended(Token::Text, end, rest, at, last);
        }
        b'"' if dialect == Dialect::Mysql => {
            return ended(Token::Text, quoted(rest, b'"', true), rest, at, last);
        }
        b'"' => return ended(Token::Name, quoted(rest, b'"', false), rest, at, last),
        b'`' if dialect != Dialect::Postgres => {
            return ended(Token::Name, quoted(rest, b'`', false), rest, at, last);
        }
        b'[' if dialect == Dialect::Sqlite => {
            let end = rest.iter().position(|b| *b == b']').map(|i| i + 1);
            return ended(Token::Name, end, rest, at, last);
        }
        b'e' | b'E' if next == Some(b'\'') && dialect == Dialect::Postgres => {
            let end = quoted(rest.get(1..)?, b'\'', true).map(|end| end + 1);
            return ended(Token::Text, end, rest, at, last);
        }
        b'$' if dialect == Dialect::Postgres => match dollar(rest) {
            Dollar::Tag(len) => {
                let end = find(rest.get(len..)?, rest.get(..len)?).map(|i| i + 2 * len);
                return ended(Token::Text, end, rest, at, last);
            }
            Dollar::Open if !last => return None,
            _ => (Token::Symbol(first), 1),
        },
        b if b.is_ascii_digit() => (
            Token::Number,
            while_true(rest, |b| {
                b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_')
            }),
        ),
        b if is_word_start(b) => (Token::Word, while_true(rest, is_word)),
        other => (Token::Symbol(other), 1),
    };
    let grows = matches!(token, Token::Word | Token::Number | Token::Blank);
    if grows && len == rest.len() && !last {
        return None;
    }
    Some((token, at + len))
}

/// A token that ends where it closes, or with the text when it never does.
fn ended(
    token: Token,
    end: Option<usize>,
    rest: &[u8],
    at: usize,
    last: bool,
) -> Option<(Token, usize)> {
    match end {
        Some(end) if last || end < rest.len() => Some((token, at + end)),
        None if last => Some((token, at + rest.len())),
        _ => None,
    }
}

fn while_true(rest: &[u8], keep: impl Fn(u8) -> bool) -> usize {
    rest.iter().position(|b| !keep(*b)).unwrap_or(rest.len())
}

fn line(rest: &[u8]) -> usize {
    rest.iter()
        .position(|b| *b == b'\n')
        .map_or(rest.len(), |i| i + 1)
}

/// `--` starts a comment, in `MySQL` only when a blank follows: `5--1` is six.
fn starts_comment(dialect: Dialect, rest: &[u8], last: bool) -> Option<bool> {
    match rest.get(2) {
        _ if dialect != Dialect::Mysql => Some(true),
        Some(b) => Some(b.is_ascii_whitespace() || b.is_ascii_control()),
        None => last.then_some(true),
    }
}

/// The opening of a comment that `MySQL` runs, with its version number.
fn hint(rest: &[u8]) -> Option<usize> {
    let opening = if rest.starts_with(b"/*!") {
        3
    } else if rest.starts_with(b"/*M!") {
        4
    } else {
        return None;
    };
    Some(opening + while_true(rest.get(opening..)?, |b| b.is_ascii_digit()))
}

/// The end of a `/* */` comment; `PostgreSQL` nests them.
fn block(rest: &[u8], dialect: Dialect) -> Option<usize> {
    if dialect != Dialect::Postgres {
        return find(rest.get(2..)?, b"*/").map(|i| i + 4);
    }
    let mut depth = 1_u32;
    let mut at = 2;
    while depth > 0 {
        let at_star = at
            + rest
                .get(at..)?
                .iter()
                .position(|b| matches!(b, b'*' | b'/'))?;
        match rest.get(at_star..at_star + 2)? {
            b"*/" => depth -= 1,
            b"/*" => depth += 1,
            _ => {
                at = at_star + 1;
                continue;
            }
        }
        at = at_star + 2;
    }
    Some(at)
}

/// The end of a quoted run starting at its quote. A doubled quote is one.
fn quoted(rest: &[u8], quote: u8, backslash: bool) -> Option<usize> {
    let mut at = 1;
    loop {
        let tail = rest.get(at..)?;
        let stop = tail
            .iter()
            .position(|b| *b == quote || (backslash && *b == b'\\'))?;
        at += stop;
        if rest.get(at) == Some(&quote) && rest.get(at + 1) != Some(&quote) {
            return Some(at + 1);
        }
        at += 2;
    }
}

enum Dollar {
    /// `$tag$`, this long.
    Tag(usize),
    /// Maybe a tag: the text ends before it does.
    Open,
    No,
}

fn dollar(rest: &[u8]) -> Dollar {
    let tag = rest.get(1..).unwrap_or_default();
    match tag
        .iter()
        .position(|b| !b.is_ascii_alphanumeric() && *b != b'_' && *b < 0x80)
    {
        Some(end)
            if tag.get(end) == Some(&b'$') && !tag.first().is_some_and(u8::is_ascii_digit) =>
        {
            Dollar::Tag(end + 2)
        }
        None => Dollar::Open,
        _ => Dollar::No,
    }
}

pub(crate) fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    let first = needle.first()?;
    let mut at = 0;
    loop {
        at += haystack.get(at..)?.iter().position(|b| b == first)?;
        if haystack.get(at..)?.starts_with(needle) {
            return Some(at);
        }
        at += 1;
    }
}

/// Every token of a whole text, with its text.
pub(crate) fn all_tokens(dialect: Dialect, sql: &str) -> Vec<(Token, &str)> {
    let bytes = sql.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;
    while let Some((token, end)) = token(dialect, bytes, at, true) {
        if let Some(text) = sql.get(at..end) {
            out.push((token, text));
        }
        at = end;
    }
    out
}

/// The same without blanks and comments.
pub(crate) fn tokens(dialect: Dialect, sql: &str) -> Vec<(Token, &str)> {
    let mut all = all_tokens(dialect, sql);
    all.retain(|(token, _)| *token != Token::Blank);
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(dialect: Dialect, sql: &str) -> Vec<&str> {
        tokens(dialect, sql)
            .into_iter()
            .map(|(_, text)| text)
            .collect()
    }

    #[test]
    fn tokens_by_dialect() {
        use Dialect::{Mysql, Postgres, Sqlite};
        for (dialect, sql, expected) in [
            (Mysql, "SELECT 5--1", vec!["SELECT", "5", "-", "-", "1"]),
            (Mysql, "a -- x\nb # y\nc", vec!["a", "b", "c"]),
            (Mysql, r"'it\'s' 'a''b'", vec![r"'it\'s'", "'a''b'"]),
            (
                Mysql,
                "/*!40101 SET x */",
                vec!["/*!40101", "SET", "x", "*/"],
            ),
            (Postgres, "SELECT 5--1", vec!["SELECT", "5"]),
            (Postgres, r"'a\' b", vec![r"'a\'", "b"]),
            (Postgres, r"E'a\' b' c", vec![r"E'a\' b'", "c"]),
            (Postgres, "/* a /* b */ c */ d", vec!["d"]),
            (Postgres, "$f$ ; $$ $f$ x", vec!["$f$ ; $$ $f$", "x"]),
            (Postgres, "a = $1", vec!["a", "=", "$", "1"]),
            (Postgres, "a # b", vec!["a", "#", "b"]),
            (
                Sqlite,
                "[a b] `c` \"d\"\"e\"",
                vec!["[a b]", "`c`", "\"d\"\"e\""],
            ),
            (Sqlite, "'open", vec!["'open"]),
        ] {
            assert_eq!(read(dialect, sql), expected, "{sql}");
        }
    }

    #[test]
    fn a_token_cut_by_a_chunk_waits_for_the_rest() {
        for (dialect, sql) in [
            (Dialect::Mysql, "sel"),
            (Dialect::Mysql, "'a"),
            (Dialect::Mysql, "'a'"),
            (Dialect::Mysql, "-"),
            (Dialect::Mysql, "--"),
            (Dialect::Postgres, "$tag"),
            (Dialect::Postgres, "/* x *"),
        ] {
            assert_eq!(token(dialect, sql.as_bytes(), 0, false), None, "{sql}");
            assert!(token(dialect, sql.as_bytes(), 0, true).is_some(), "{sql}");
        }
        assert!(token(Dialect::Mysql, b";", 0, false).is_some());
    }
}
