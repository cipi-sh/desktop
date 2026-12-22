use super::dialect::Dialect;
use super::lex::{token, Token};

/// Something found in a file or a text of SQL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Piece {
    /// One statement, without its delimiter.
    Statement(Statement),
    /// Rows of the `COPY … FROM stdin` just before, as they are.
    CopyData(Vec<u8>),
    /// The end of those rows.
    CopyEnd,
    /// A command for the server's own tool, e.g. `\connect shop`.
    Directive(String),
}

/// A statement and its place.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Statement {
    /// Its text, from its first word on.
    pub sql: Vec<u8>,
    /// The line it starts at, from 1.
    pub line: u64,
    /// Where it starts, in bytes.
    pub start: u64,
    /// Where it ends, its delimiter included.
    pub end: u64,
}

/// Cuts SQL into statements as it is read, a chunk at a time, however long the
/// text is. It knows strings, comments and dollar quoting, the `DELIMITER` of
/// `MySQL`'s tool, the bodies of procedures and triggers, and the rows that
/// follow a `COPY … FROM stdin` in `PostgreSQL` dumps.
#[derive(Debug)]
pub struct Splitter {
    dialect: Dialect,
    buffer: Vec<u8>,
    /// How much came before the buffer.
    base: u64,
    /// Where in the buffer reading goes on.
    at: usize,
    line: u64,
    /// Up to where in the buffer `line` has counted.
    counted: usize,
    last: bool,
    delimiter: Vec<u8>,
    copying: Copying,
    current: Current,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Copying {
    No,
    /// The rest of the line of the COPY itself.
    Head,
    Rows,
}

/// What is known of the statement being read.
#[derive(Debug, Default)]
struct Current {
    /// Its start in the buffer, and its line.
    start: Option<(usize, u64)>,
    /// Its first words, in capitals.
    words: Vec<String>,
    /// The word before, for `FROM stdin` and `END IF`.
    before: String,
    parens: u32,
    /// Open `BEGIN`s and `CASE`s in a body.
    blocks: u32,
    in_hint: bool,
    from_stdin: bool,
}

/// How many first words tell what a statement creates: enough to get past
/// `CREATE OR REPLACE DEFINER = user@host`.
const HEAD: usize = 8;

impl Current {
    fn word(&mut self, dialect: Dialect, word: &[u8]) {
        if word.len() > 32 {
            self.before.clear();
            return;
        }
        let word = String::from_utf8_lossy(word).to_ascii_uppercase();
        if self.words.len() < HEAD {
            self.words.push(word.clone());
        }
        if self.before == "BEGIN" && word == "NOT" && self.words.len() == 2 {
            self.blocks = 1;
        }
        self.from_stdin |= self.before == "FROM" && word == "STDIN";
        let closes_other = matches!(word.as_str(), "IF" | "LOOP" | "WHILE" | "REPEAT");
        if self.before == "END" {
            if !(closes_other && dialect == Dialect::Mysql) {
                self.blocks = self.blocks.saturating_sub(1);
            }
        } else if matches!(word.as_str(), "BEGIN" | "CASE") && self.has_body() {
            self.blocks += 1;
        }
        self.before = word;
    }

    /// Whether this creates something with statements inside.
    fn has_body(&self) -> bool {
        let mut words = self.words.iter().map(String::as_str);
        match words.next() {
            Some("CREATE") => words
                .find_map(|word| match word {
                    "FUNCTION" | "PROCEDURE" | "TRIGGER" | "EVENT" => Some(true),
                    "TABLE" | "VIEW" | "INDEX" | "DATABASE" | "SCHEMA" | "USER" => Some(false),
                    _ => None,
                })
                .unwrap_or(false),
            Some("BEGIN") => self.words.get(1).is_some_and(|w| w == "NOT"),
            _ => false,
        }
    }

    /// Whether a delimiter here ends the statement.
    fn can_end(&mut self, dialect: Dialect) -> bool {
        if self.before == "END" {
            self.blocks = self.blocks.saturating_sub(1);
            self.before.clear();
        }
        let in_parens = dialect == Dialect::Postgres && self.parens > 0;
        self.blocks == 0 && !in_parens && !self.in_hint
    }
}

impl Splitter {
    /// A splitter at the start of a text.
    #[must_use]
    pub fn new(dialect: Dialect) -> Self {
        Self {
            dialect,
            buffer: Vec::new(),
            base: 0,
            at: 0,
            line: 1,
            counted: 0,
            last: false,
            delimiter: b";".to_vec(),
            copying: Copying::No,
            current: Current::default(),
        }
    }

    /// Adds the next chunk. Large ones are better: what is not whole yet is
    /// read again with the next.
    pub fn feed(&mut self, chunk: &[u8]) {
        let done = self.current.start.map_or(self.at, |(start, _)| start);
        self.count_lines(done);
        self.buffer.drain(..done);
        self.base += done as u64;
        self.at -= done;
        self.counted -= done;
        if let Some((start, _)) = &mut self.current.start {
            *start = 0;
        }
        self.buffer.extend_from_slice(chunk);
    }

    /// Says that nothing follows: what is left is the last statement.
    pub fn finish(&mut self) {
        self.last = true;
    }

    /// The line reading got to.
    #[must_use]
    pub fn line(&self) -> u64 {
        self.line
    }

    fn count_lines(&mut self, to: usize) {
        if let Some(passed) = self.buffer.get(self.counted..to) {
            self.line += memchr::memchr_iter(b'\n', passed).count() as u64;
            self.counted = to;
        }
    }

    /// The next piece, or `None` when more has to be fed first, or after
    /// [`Splitter::finish`] when there is no more.
    pub fn next_piece(&mut self) -> Option<Piece> {
        loop {
            if self.copying != Copying::No {
                return self.copy_piece();
            }
            if self.current.start.is_none() {
                if let Some(directive) = self.directive()? {
                    return Some(Piece::Directive(directive));
                }
            }
            if self.at >= self.buffer.len() {
                return self.last.then(|| self.emit(self.buffer.len(), 0)).flatten();
            }
            let rest = self.buffer.get(self.at..)?;
            let width = self.delimiter.len();
            if rest.len() < width && !self.last && self.delimiter.starts_with(rest) {
                return None;
            }
            if rest.starts_with(&self.delimiter) && self.current.can_end(self.dialect) {
                let end = self.at;
                self.at += width;
                if let Some(piece) = self.emit(end, width) {
                    return Some(piece);
                }
                continue;
            }
            let (token, end) = token(self.dialect, &self.buffer, self.at, self.last)?;
            // With its own delimiter, `;;` may hide in what looks like a word.
            let end = if width > 1 && token != Token::Text && token != Token::Name {
                self.buffer
                    .get(self.at..end)
                    .and_then(|text| super::lex::find(text, &self.delimiter))
                    .filter(|found| *found > 0 && token != Token::Blank)
                    .map_or(end, |found| self.at + found)
            } else {
                end
            };
            self.take(token, end);
        }
    }

    /// Goes past a token, noting what matters about it.
    fn take(&mut self, token: Token, end: usize) {
        let at = std::mem::replace(&mut self.at, end);
        if token == Token::Blank {
            return;
        }
        if self.current.start.is_none() {
            self.count_lines(at);
            self.current.start = Some((at, self.line));
        }
        match token {
            Token::Word => {
                if let Some(word) = self.buffer.get(at..end) {
                    self.current.word(self.dialect, word);
                }
            }
            Token::HintOpen => self.current.in_hint = true,
            Token::HintClose => self.current.in_hint = false,
            Token::Symbol(b'(') => self.current.parens += 1,
            Token::Symbol(b')') => self.current.parens = self.current.parens.saturating_sub(1),
            _ => {}
        }
        if !matches!(token, Token::Word | Token::HintOpen | Token::HintClose) {
            self.current.can_end(self.dialect);
            self.current.before.clear();
        }
    }

    fn emit(&mut self, end: usize, width: usize) -> Option<Piece> {
        let current = std::mem::take(&mut self.current);
        let (start, line) = current.start?;
        let sql = self.buffer.get(start..end)?.trim_ascii_end().to_vec();
        if self.dialect == Dialect::Postgres
            && current.from_stdin
            && current.words.first().is_some_and(|w| w == "COPY")
        {
            self.copying = Copying::Head;
        }
        Some(Piece::Statement(Statement {
            sql,
            line,
            start: self.base + start as u64,
            end: self.base + (end + width) as u64,
        }))
    }

    /// Commands of `mysql` and `psql` stand where a statement would, on a line
    /// of their own. The outer `None` is for a line that is not whole yet.
    #[allow(clippy::option_option)]
    fn directive(&mut self) -> Option<Option<String>> {
        let Some(rest) = self.buffer.get(self.at..) else {
            return Some(None);
        };
        let whole = |rest: &[u8]| match rest.iter().position(|b| *b == b'\n') {
            Some(end) => Some(end + 1),
            None if self.last => Some(rest.len()),
            None => None,
        };
        let takes_line = match self.dialect {
            Dialect::Mysql => {
                let word = b"DELIMITER";
                let start = rest.get(..word.len().min(rest.len())).unwrap_or_default();
                let alike = word
                    .get(..start.len())
                    .is_some_and(|w| w.eq_ignore_ascii_case(start));
                alike
                    && !start.is_empty()
                    && rest.get(word.len()).is_none_or(u8::is_ascii_whitespace)
            }
            Dialect::Postgres => rest.first() == Some(&b'\\'),
            Dialect::Sqlite => false,
        };
        if !takes_line {
            return Some(None);
        }
        let end = whole(rest)?;
        let line = String::from_utf8_lossy(rest.get(..end)?).trim().to_owned();
        if self.dialect == Dialect::Mysql && line.len() <= b"DELIMITER".len() {
            return Some(None);
        }
        self.at += end;
        if self.dialect == Dialect::Mysql {
            if let Some(delimiter) = line.split_ascii_whitespace().nth(1) {
                self.delimiter = delimiter.as_bytes().to_vec();
            }
        }
        Some(Some(line))
    }

    fn copy_piece(&mut self) -> Option<Piece> {
        let rest = self.buffer.get(self.at..)?;
        if self.copying == Copying::Head {
            let Some(end) = rest.iter().position(|b| *b == b'\n') else {
                if self.last {
                    self.copying = Copying::No;
                    self.at = self.buffer.len();
                    return Some(Piece::CopyEnd);
                }
                return None;
            };
            self.at += end + 1;
            self.copying = Copying::Rows;
            return self.copy_piece();
        }
        let mut data = 0;
        let mut ended = None;
        for line in rest.split_inclusive(|b| *b == b'\n') {
            let whole = line.ends_with(b"\n") || self.last;
            if line.trim_ascii_end() == b"\\." && whole {
                ended = Some(line.len());
                break;
            }
            if !whole {
                break;
            }
            data += line.len();
        }
        if data > 0 {
            let rows = rest.get(..data)?.to_vec();
            self.at += data;
            return Some(Piece::CopyData(rows));
        }
        if ended.is_some() || self.last {
            self.at += ended.unwrap_or(rest.len());
            self.copying = Copying::No;
            return Some(Piece::CopyEnd);
        }
        None
    }
}

/// The statements of a whole text.
#[must_use]
pub fn split(dialect: Dialect, sql: &str) -> Vec<Statement> {
    let mut splitter = Splitter::new(dialect);
    splitter.feed(sql.as_bytes());
    splitter.finish();
    std::iter::from_fn(|| splitter.next_piece())
        .filter_map(|piece| match piece {
            Piece::Statement(statement) => Some(statement),
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use Dialect::{Mysql, Postgres, Sqlite};

    fn texts(dialect: Dialect, sql: &str) -> Vec<String> {
        split(dialect, sql)
            .into_iter()
            .map(|s| String::from_utf8(s.sql).unwrap())
            .collect()
    }

    const BODIES: &[(Dialect, &str, &[&str])] = &[
        (Mysql, "a; b;\n\n ; -- c;\n d", &["a", "b", "d"]),
        (Mysql, r#"SELECT ';', "\";", `;`; b"#, &[r#"SELECT ';', "\";", `;`"#, "b"]),
        (Mysql, "/* ; */ SELECT 1 /* ; */; # ;\nb", &["SELECT 1 /* ; */", "b"]),
        (
            Mysql,
            "/*!40101 SET a=1 */;\n/*!50003 CREATE TRIGGER t BEGIN x; END */;\nb",
            &["/*!40101 SET a=1 */", "/*!50003 CREATE TRIGGER t BEGIN x; END */", "b"],
        ),
        (
            Mysql,
            "DELIMITER //\nCREATE PROCEDURE p() BEGIN a; END//\ndelimiter ;\nCALL p();",
            &["CREATE PROCEDURE p() BEGIN a; END", "CALL p()"],
        ),
        (
            Mysql,
            "DELIMITER ;;\n/*!50003 CREATE*/ /*!50017 DEFINER=`r`@`l`*/ /*!50003 TRIGGER t BEGIN a; END */;;\nDELIMITER ;\nb;",
            &["/*!50003 CREATE*/ /*!50017 DEFINER=`r`@`l`*/ /*!50003 TRIGGER t BEGIN a; END */", "b"],
        ),
        (Mysql, "DELIMITER $$\nSELECT a$$\nSELECT 2$$", &["SELECT a", "SELECT 2"]),
        (
            Mysql,
            "CREATE DEFINER=root@localhost PROCEDURE p() BEGIN IF x THEN a; END IF; \
             CASE y WHEN 1 THEN b; END CASE; WHILE z DO c; END WHILE; END; d;",
            &[
                "CREATE DEFINER=root@localhost PROCEDURE p() BEGIN IF x THEN a; END IF; \
                 CASE y WHEN 1 THEN b; END CASE; WHILE z DO c; END WHILE; END",
                "d",
            ],
        ),
        (Mysql, "BEGIN; UPDATE a SET b = CASE c WHEN 1 THEN 2 END; COMMIT;", &["BEGIN", "UPDATE a SET b = CASE c WHEN 1 THEN 2 END", "COMMIT"]),
        (Mysql, "BEGIN NOT ATOMIC a; b; END; c", &["BEGIN NOT ATOMIC a; b; END", "c"]),
        (Mysql, "CREATE TABLE event (begin INT); b", &["CREATE TABLE event (begin INT)", "b"]),
        (Mysql, "delimiters; b", &["delimiters", "b"]),
        (
            Postgres,
            "CREATE FUNCTION f() RETURNS int AS $$ BEGIN; $x$;$x$ END $$ LANGUAGE sql; b",
            &["CREATE FUNCTION f() RETURNS int AS $$ BEGIN; $x$;$x$ END $$ LANGUAGE sql", "b"],
        ),
        (
            Postgres,
            "CREATE OR REPLACE FUNCTION f() BEGIN ATOMIC SELECT CASE WHEN a THEN b END; SELECT 2; END; c",
            &["CREATE OR REPLACE FUNCTION f() BEGIN ATOMIC SELECT CASE WHEN a THEN b END; SELECT 2; END", "c"],
        ),
        (Postgres, "CREATE RULE r AS ON a DO (b; c); d", &["CREATE RULE r AS ON a DO (b; c)", "d"]),
        (Postgres, "\\restrict abc\nSET a;\n\\connect shop\nb", &["SET a", "b"]),
        (Postgres, r"SELECT 'a\'; b; SELECT E'\';'", &[r"SELECT 'a\'", "b", r"SELECT E'\';'"]),
        (
            Sqlite,
            "CREATE TEMP TRIGGER t AFTER INSERT ON a BEGIN UPDATE b SET c = CASE WHEN 1 THEN 2 END; DELETE FROM d; END; e",
            &["CREATE TEMP TRIGGER t AFTER INSERT ON a BEGIN UPDATE b SET c = CASE WHEN 1 THEN 2 END; DELETE FROM d; END", "e"],
        ),
        (Sqlite, "BEGIN TRANSACTION; a; END; b", &["BEGIN TRANSACTION", "a", "END", "b"]),
    ];

    #[test]
    fn statements_end_where_they_should() {
        for (dialect, sql, expected) in BODIES {
            assert_eq!(texts(*dialect, sql), *expected, "{sql}");
        }
    }

    #[test]
    fn chunks_of_any_size_read_the_same() {
        for (dialect, sql, _) in BODIES {
            let whole = split(*dialect, sql);
            for size in [1, 2, 3, 7] {
                let mut splitter = Splitter::new(*dialect);
                let mut found = Vec::new();
                let mut drain = |splitter: &mut Splitter| {
                    while let Some(piece) = splitter.next_piece() {
                        if let Piece::Statement(s) = piece {
                            found.push(s);
                        }
                    }
                };
                for chunk in sql.as_bytes().chunks(size) {
                    splitter.feed(chunk);
                    drain(&mut splitter);
                }
                splitter.finish();
                drain(&mut splitter);
                assert_eq!(found, whole, "{sql} by {size}");
            }
        }
    }

    #[test]
    fn statements_know_their_place() {
        let sql = "-- first\nSELECT 1;\n\n  SELECT\n2;  SELECT 3";
        let places: Vec<_> = split(Mysql, sql)
            .into_iter()
            .map(|s| (s.line, &sql[s.start as usize..s.end as usize]))
            .collect();
        assert_eq!(
            places,
            [(2, "SELECT 1;"), (4, "SELECT\n2;"), (5, "SELECT 3")]
        );
    }

    #[test]
    fn copy_rows_are_not_statements() {
        let sql = "COPY public.a (id, b) FROM stdin;\n1\tx;y\n2\t\\N\n\\.\n\nCOPY c FROM stdin;\n\\.\nSELECT 1;";
        for size in [1, 5, 1000] {
            let mut splitter = Splitter::new(Postgres);
            let (mut statements, mut rows, mut ends) = (Vec::new(), Vec::new(), 0);
            let mut chunks = sql.as_bytes().chunks(size);
            loop {
                match splitter.next_piece() {
                    Some(Piece::Statement(s)) => statements.push((s.line, s.sql.len())),
                    Some(Piece::CopyData(data)) => rows.extend(data),
                    Some(Piece::CopyEnd) => ends += 1,
                    Some(Piece::Directive(_)) => unreachable!("no directives here"),
                    None => match chunks.next() {
                        Some(chunk) => splitter.feed(chunk),
                        None if !splitter.last => splitter.finish(),
                        None => break,
                    },
                }
            }
            assert_eq!(statements, [(1, 32), (6, 17), (8, 8)], "by {size}");
            assert_eq!(rows, b"1\tx;y\n2\t\\N\n");
            assert_eq!(ends, 2);
        }
    }
}
