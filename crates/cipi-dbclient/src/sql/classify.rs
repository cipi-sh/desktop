use serde::Serialize;

use super::dialect::Dialect;
use super::lex::{tokens, Token};

/// What a statement touches.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Effect {
    /// Nothing.
    Read,
    /// Settings of this connection.
    Session,
    /// The transaction.
    Transaction,
    /// Rows. Also anything not known to be harmless.
    Write,
    /// Tables and other definitions.
    Schema,
    /// The server: users, maintenance, other connections.
    Admin,
}

/// What a statement does, for the read-only guard and the confirmations.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Verdict {
    /// What it touches.
    pub effect: Effect,
    /// Its first keyword, e.g. `DELETE`.
    pub verb: String,
    /// What it takes away for good, e.g. `drops the table orders`.
    pub danger: Option<String>,
}

impl Verdict {
    /// Whether it changes data, definitions or the server.
    #[must_use]
    pub fn writes(&self) -> bool {
        matches!(self.effect, Effect::Write | Effect::Schema | Effect::Admin)
    }
}

/// Functions that change something from inside a `SELECT`, and that a
/// read-only transaction does not always stop.
const ACTING_FUNCTIONS: &[&str] = &[
    "SET_CONFIG",
    "SETVAL",
    "NEXTVAL",
    "PG_TERMINATE_BACKEND",
    "PG_CANCEL_BACKEND",
    "PG_RELOAD_CONF",
    "PG_ROTATE_LOGFILE",
    "PG_SWITCH_WAL",
    "PG_PROMOTE",
    "PG_READ_FILE",
    "DBLINK",
    "DBLINK_EXEC",
    "LO_IMPORT",
    "LO_EXPORT",
    "LO_UNLINK",
    "LO_CREATE",
    "LOAD_EXTENSION",
    "LOAD_FILE",
];

/// Words that would undo a read-only connection from a `SET`, a `RESET` or a
/// `PRAGMA`.
const UNDOING: &[&str] = &[
    "WRITE",
    "ALL",
    "QUERY_ONLY",
    "TRANSACTION_READ_ONLY",
    "DEFAULT_TRANSACTION_READ_ONLY",
    "TX_READ_ONLY",
];

/// The PRAGMAs that only read when they are given something.
const READING_PRAGMAS: &[&str] = &[
    "TABLE_INFO",
    "TABLE_XINFO",
    "TABLE_LIST",
    "INDEX_LIST",
    "INDEX_INFO",
    "INDEX_XINFO",
    "FOREIGN_KEY_LIST",
    "FOREIGN_KEY_CHECK",
    "INTEGRITY_CHECK",
    "QUICK_CHECK",
];

/// The PRAGMAs that act without being given anything.
const ACTING_PRAGMAS: &[&str] = &[
    "INCREMENTAL_VACUUM",
    "OPTIMIZE",
    "WAL_CHECKPOINT",
    "SHRINK_MEMORY",
];

/// What `ALTER TABLE … DROP` takes away without taking data.
const DATALESS: &[&str] = &[
    "INDEX",
    "KEY",
    "CONSTRAINT",
    "FOREIGN",
    "PRIMARY",
    "CHECK",
    "DEFAULT",
    "NOT",
    "IDENTITY",
    "EXPRESSION",
];

/// A word of the statement and how deep in parentheses it is.
struct Word<'a> {
    /// In capitals; empty for a quoted name, which is no keyword.
    upper: String,
    text: &'a str,
    depth: u32,
    /// What follows, when it is no word: the symbol, or 0 for a value.
    then: Option<u8>,
}

impl Word<'_> {
    fn is(&self, list: &[&str]) -> bool {
        list.contains(&self.upper.as_str())
    }

    fn bare(&self) -> &str {
        self.text.trim_matches(['`', '"', '[', ']'])
    }

    /// Whether it is one of these, quoted or not.
    fn names(&self, list: &[&str]) -> bool {
        list.iter()
            .any(|name| name.eq_ignore_ascii_case(self.bare()))
    }
}

/// The words of a statement, and whether it has an `=`.
fn words(dialect: Dialect, sql: &str) -> (Vec<Word<'_>>, bool) {
    let mut out: Vec<Word<'_>> = Vec::new();
    let mut depth = 0_u32;
    let mut assigns = false;
    for (token, text) in tokens(dialect, sql) {
        let symbol = match token {
            Token::Word | Token::Name => {
                let upper = if token == Token::Word {
                    text.to_ascii_uppercase()
                } else {
                    String::new()
                };
                out.push(Word {
                    upper,
                    text,
                    depth,
                    then: None,
                });
                continue;
            }
            Token::Symbol(symbol) => symbol,
            _ => 0,
        };
        if let Some(word) = out.last_mut() {
            word.then.get_or_insert(symbol);
        }
        assigns |= symbol == b'=';
        match symbol {
            b'(' => depth += 1,
            b')' => depth = depth.saturating_sub(1),
            _ => {}
        }
    }
    (out, assigns)
}

/// Says what one statement does. When in doubt it writes.
#[must_use]
pub fn classify(dialect: Dialect, sql: &str) -> Verdict {
    let (words, assigns) = words(dialect, sql);
    let effect = effect(&words, assigns);
    let danger = matches!(effect, Effect::Write | Effect::Schema)
        .then(|| danger(&words))
        .flatten();
    Verdict {
        effect,
        verb: words.first().map(|w| w.upper.clone()).unwrap_or_default(),
        danger,
    }
}

fn effect(words: &[Word<'_>], assigns: bool) -> Effect {
    let Some(first) = words.first() else {
        return Effect::Read;
    };
    let has = |list: &[&str]| words.iter().any(|w| w.is(list));
    match first.upper.as_str() {
        "SELECT" | "WITH" | "VALUES" | "TABLE" => query(words),
        "SHOW" | "DESCRIBE" | "DESC" | "HELP" => Effect::Read,
        "EXPLAIN" => explain(words, assigns).unwrap_or(Effect::Read),
        "ANALYZE" => explain(words, assigns).unwrap_or(Effect::Admin),
        "PRAGMA" => pragma(words, assigns),
        "SET" | "RESET" | "DISCARD" | "USE" | "DECLARE" | "FETCH" | "CLOSE" | "DEALLOCATE"
        | "LISTEN" | "UNLISTEN" => {
            let server = ["GLOBAL", "PERSIST", "PERSIST_ONLY", "PASSWORD", "MASTER"];
            if has(&server) {
                Effect::Admin
            } else {
                Effect::Session
            }
        }
        "START" | "STOP" if has(&["REPLICA", "SLAVE", "GROUP_REPLICATION"]) => Effect::Admin,
        "BEGIN" if has(&["ATOMIC"]) => Effect::Write,
        "BEGIN" | "START" | "COMMIT" | "ROLLBACK" | "SAVEPOINT" | "RELEASE" | "END" | "ABORT" => {
            Effect::Transaction
        }
        "CREATE" | "ALTER" | "DROP" | "TRUNCATE" | "RENAME" | "COMMENT" => {
            let what = words.iter().skip(1).find(|w| !w.is(&["OR", "REPLACE"]));
            if what.is_some_and(|w| w.is(&["USER", "ROLE", "SYSTEM", "SERVER", "GROUP"])) {
                Effect::Admin
            } else {
                Effect::Schema
            }
        }
        "GRANT" | "REVOKE" | "FLUSH" | "KILL" | "VACUUM" | "OPTIMIZE" | "REPAIR" | "CHECK"
        | "CHECKSUM" | "REINDEX" | "CLUSTER" | "ATTACH" | "DETACH" | "CHECKPOINT" | "INSTALL"
        | "UNINSTALL" | "SHUTDOWN" | "RESTART" | "PURGE" | "CHANGE" | "STOP" | "SECURITY"
        | "REASSIGN" | "BINLOG" => Effect::Admin,
        _ => Effect::Write,
    }
}

fn query(words: &[Word<'_>]) -> Effect {
    let calls = words
        .iter()
        .any(|w| w.then == Some(b'(') && w.names(ACTING_FUNCTIONS));
    let locks = words.windows(2).any(|pair| {
        matches!(pair, [a, b] if a.upper == "FOR" && b.is(&["UPDATE", "SHARE", "NO", "KEY"]))
    });
    let stores = words.iter().any(|w| w.upper == "INTO");
    if calls || locks || stores || changes(words).next().is_some() {
        Effect::Write
    } else {
        Effect::Read
    }
}

/// What explaining a statement does: with `ANALYZE` it runs.
fn explain(words: &[Word<'_>], assigns: bool) -> Option<Effect> {
    const EXPLAINED: &[&str] = &[
        "SELECT", "WITH", "VALUES", "INSERT", "UPDATE", "DELETE", "REPLACE", "MERGE", "CREATE",
        "EXECUTE", "DECLARE",
    ];
    let at = words.iter().position(|w| w.is(EXPLAINED))?;
    let runs = words.iter().take(at).any(|w| w.upper == "ANALYZE");
    Some(if runs {
        effect(words.get(at..)?, assigns)
    } else {
        Effect::Read
    })
}

fn pragma(words: &[Word<'_>], assigns: bool) -> Effect {
    let mut names = words.iter().skip(1);
    let mut name = names.next();
    if name.is_some_and(|w| w.then == Some(b'.')) {
        name = names.next();
    }
    let Some(name) = name else {
        return Effect::Read;
    };
    let given = assigns || name.then == Some(b'(');
    if name.names(ACTING_PRAGMAS) {
        Effect::Admin
    } else if !given || name.names(READING_PRAGMAS) {
        Effect::Read
    } else {
        Effect::Session
    }
}

/// The places of the words that change rows: not the `UPDATE` of
/// `FOR UPDATE` or `ON CONFLICT DO UPDATE`.
fn changes<'a>(words: &'a [Word<'_>]) -> impl Iterator<Item = usize> + 'a {
    words.iter().enumerate().filter_map(|(i, word)| {
        let before = i.checked_sub(1).and_then(|i| words.get(i));
        let before = before.map_or("", |w| w.upper.as_str());
        let changes = match word.upper.as_str() {
            "INSERT" | "MERGE" => word.then != Some(b'('),
            "UPDATE" => word.then != Some(b'(') && !matches!(before, "FOR" | "ON" | "DO" | "KEY"),
            "DELETE" => !matches!(before, "ON" | "THEN"),
            _ => false,
        };
        changes.then_some(i)
    })
}

/// The name after some words that may stand before it, with its schema.
fn name_after(words: &[Word<'_>], skip: &[&str]) -> String {
    let mut name = String::new();
    for word in words.iter().skip_while(|w| w.is(skip)) {
        name.push_str(word.bare());
        if word.then != Some(b'.') {
            break;
        }
        name.push('.');
    }
    name
}

fn danger(words: &[Word<'_>]) -> Option<String> {
    let first = words.first()?;
    match first.upper.as_str() {
        "DROP" => {
            const BEFORE: &[&str] = &["DROP", "TEMPORARY", "MATERIALIZED"];
            let at = words.iter().position(|w| !w.is(BEFORE))?;
            let what = words.get(at)?.text.to_lowercase();
            let name = name_after(words.get(at + 1..)?, &["IF", "EXISTS", "CONCURRENTLY"]);
            Some(format!("drops the {what} {name}"))
        }
        "TRUNCATE" => {
            let table = name_after(words.get(1..)?, &["TABLE", "ONLY"]);
            Some(format!("empties {table}"))
        }
        "ALTER" if words.get(1)?.upper == "TABLE" => {
            let at = words
                .windows(2)
                .position(|pair| matches!(pair, [a, b] if a.upper == "DROP" && !b.is(DATALESS)))?;
            let table = name_after(words.get(2..)?, &["IF", "EXISTS", "ONLY"]);
            let rest = words.get(at + 1..)?;
            let what = if rest.first()?.upper == "PARTITION" {
                "partition"
            } else {
                "column"
            };
            let name = name_after(rest, &["COLUMN", "PARTITION", "IF", "EXISTS"]);
            Some(format!("drops the {what} {name} of {table}"))
        }
        _ => changes(words).find_map(|at| everything(words.get(at..)?)),
    }
}

/// What an `UPDATE` or `DELETE` without a `WHERE` of its own does.
fn everything(words: &[Word<'_>]) -> Option<String> {
    const BEFORE: &[&str] = &[
        "LOW_PRIORITY",
        "QUICK",
        "IGNORE",
        "FROM",
        "ONLY",
        "OR",
        "ROLLBACK",
        "ABORT",
        "FAIL",
        "REPLACE",
    ];
    let (verb, rest) = words.split_first()?;
    let limited = rest
        .iter()
        .take_while(|w| w.depth >= verb.depth)
        .any(|w| w.depth == verb.depth && w.upper == "WHERE");
    if limited {
        return None;
    }
    let table = name_after(rest, BEFORE);
    match verb.upper.as_str() {
        "DELETE" => Some(format!("deletes every row of {table}")),
        "UPDATE" => Some(format!("changes every row of {table}")),
        _ => None,
    }
}

/// Why a read-only connection must not run a statement, if it must not.
#[must_use]
pub fn refusal(dialect: Dialect, sql: &str) -> Option<String> {
    let (words, assigns) = words(dialect, sql);
    let verb = words.first().map(|w| w.upper.clone()).unwrap_or_default();
    match effect(&words, assigns) {
        Effect::Read => None,
        Effect::Session | Effect::Transaction => words
            .iter()
            .skip(1)
            .any(|w| w.names(UNDOING))
            .then(|| format!("this {verb} could turn that off")),
        Effect::Write | Effect::Schema | Effect::Admin => {
            Some(format!("{verb} can change something"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Dialect::{Mysql, Postgres, Sqlite};
    use Effect::{Admin, Read, Schema, Session, Write};

    #[test]
    fn effects() {
        for (dialect, sql, expected) in [
            (Mysql, "", Read),
            (Mysql, "select * from a where b = 'delete'", Read),
            (Mysql, "(SELECT 1) UNION (SELECT 2)", Read),
            (
                Mysql,
                "SELECT `update`, replace(a, 'x', 'y') FROM `delete`",
                Read,
            ),
            (Mysql, "SELECT a INTO OUTFILE '/tmp/x' FROM b", Write),
            (Mysql, "SELECT * FROM a FOR UPDATE", Write),
            (Mysql, "SELECT insert('abc', 1, 1, 'x')", Read),
            (Mysql, "/*!50000 DROP TABLE a */", Schema),
            (Mysql, "/* x */ DROP TABLE a", Schema),
            (Mysql, "CREATE TABLE user (id int)", Schema),
            (Mysql, "SHOW CREATE TABLE a", Read),
            (Mysql, "EXPLAIN DELETE FROM a", Read),
            (Mysql, "EXPLAIN a", Read),
            (Mysql, "EXPLAIN ANALYZE SELECT 1", Read),
            (Mysql, "ANALYZE TABLE a", Admin),
            (Mysql, "ANALYZE SELECT 1", Read),
            (Mysql, "SET NAMES utf8mb4", Session),
            (Mysql, "SET GLOBAL read_only = 0", Admin),
            (Mysql, "SET @@global.read_only = 0", Admin),
            (Mysql, "START TRANSACTION", Effect::Transaction),
            (Mysql, "START REPLICA", Admin),
            (Mysql, "CALL p()", Write),
            (Mysql, "REPLACE INTO a VALUES (1)", Write),
            (Mysql, "nonsense", Write),
            (Mysql, "CREATE OR REPLACE USER x", Admin),
            (
                Postgres,
                "WITH x AS (DELETE FROM a RETURNING *) SELECT * FROM x",
                Write,
            ),
            (Postgres, "WITH x AS (SELECT 1) SELECT * FROM x", Read),
            (Postgres, "EXPLAIN (ANALYZE, BUFFERS) DELETE FROM a", Write),
            (Postgres, "EXPLAIN (COSTS off) DELETE FROM a", Read),
            (Postgres, "SELECT * INTO b FROM a", Write),
            (Postgres, "SELECT pg_terminate_backend(1)", Write),
            (Postgres, "SELECT \"set_config\"('a', 'b', false)", Write),
            (Postgres, "SELECT $$ delete from a $$", Read),
            (Postgres, "TABLE a", Read),
            (Postgres, "COPY a FROM '/x'", Write),
            (Postgres, "DO $$ BEGIN END $$", Write),
            (Postgres, "VACUUM", Admin),
            (Sqlite, "PRAGMA table_info(a)", Read),
            (Sqlite, "PRAGMA main.user_version", Read),
            (Sqlite, "PRAGMA query_only = 0", Session),
            (Sqlite, "PRAGMA journal_mode(wal)", Session),
            (Sqlite, "PRAGMA optimize", Admin),
            (Sqlite, "ATTACH 'x' AS y", Admin),
        ] {
            assert_eq!(classify(dialect, sql).effect, expected, "{sql}");
        }
    }

    #[test]
    fn dangers_are_named() {
        for (dialect, sql, expected) in [
            (Mysql, "DROP TABLE IF EXISTS shop.`orders`", Some("drops the table shop.orders")),
            (Mysql, "drop database shop", Some("drops the database shop")),
            (Postgres, "DROP MATERIALIZED VIEW v", Some("drops the view v")),
            (Mysql, "TRUNCATE orders", Some("empties orders")),
            (Postgres, "TRUNCATE TABLE ONLY a.b", Some("empties a.b")),
            (Mysql, "DELETE FROM orders", Some("deletes every row of orders")),
            (Mysql, "DELETE FROM orders WHERE id = 1", None),
            (Mysql, "DELETE FROM a WHERE id IN (SELECT 1)", None),
            (Mysql, "DELETE FROM a ORDER BY (SELECT 1 FROM b WHERE c)", Some("deletes every row of a")),
            (Mysql, "UPDATE orders SET paid = 1", Some("changes every row of orders")),
            (Mysql, "UPDATE orders SET paid = 1 WHERE id = 2", None),
            (Mysql, "INSERT INTO a VALUES (1) ON DUPLICATE KEY UPDATE b = 2", None),
            (Postgres, "INSERT INTO a VALUES (1) ON CONFLICT (id) DO UPDATE SET b = 2", None),
            (Postgres, "WITH x AS (DELETE FROM a) SELECT 1 WHERE true", Some("deletes every row of a")),
            (Postgres, "ALTER TABLE a DROP COLUMN b", Some("drops the column b of a")),
            (Postgres, "ALTER TABLE a DROP b", Some("drops the column b of a")),
            (Postgres, "ALTER TABLE a DROP CONSTRAINT b", None),
            (Postgres, "ALTER TABLE a DROP CONSTRAINT b, DROP c", Some("drops the column c of a")),
            (Mysql, "ALTER TABLE a DROP PARTITION p1", Some("drops the partition p1 of a")),
            (Postgres, "ALTER TABLE a ADD b int", None),
            (Mysql, "CREATE TABLE a (b int, FOREIGN KEY (b) REFERENCES c(d) ON DELETE CASCADE ON UPDATE CASCADE)", None),
        ] {
            assert_eq!(classify(dialect, sql).danger.as_deref(), expected, "{sql}");
        }
    }

    #[test]
    fn read_only_refuses_what_could_undo_it() {
        for (dialect, sql, refused) in [
            (Mysql, "SELECT 1", false),
            (Mysql, "USE shop", false),
            (Mysql, "SET @a = 1", false),
            (Mysql, "START TRANSACTION", false),
            (Mysql, "START TRANSACTION READ WRITE", true),
            (Mysql, "SET SESSION TRANSACTION READ WRITE", true),
            (
                Mysql,
                "SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED",
                false,
            ),
            (Mysql, "SET SESSION transaction_read_only = 0", true),
            (Mysql, "SET @@session.`transaction_read_only` = 0", true),
            (Mysql, "INSERT INTO a VALUES (1)", true),
            (Postgres, "BEGIN TRANSACTION", false),
            (Postgres, "BEGIN READ WRITE", true),
            (Postgres, "SET default_transaction_read_only = off", true),
            (
                Postgres,
                "SET \"default_transaction_read_only\" = off",
                true,
            ),
            (
                Postgres,
                "SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE",
                true,
            ),
            (Postgres, "RESET ALL", true),
            (Postgres, "DISCARD ALL", true),
            (
                Postgres,
                "SELECT set_config('default_transaction_read_only', 'off', false)",
                true,
            ),
            (Postgres, "SET search_path TO a", false),
            (Sqlite, "PRAGMA query_only = 0", true),
            (Sqlite, "PRAGMA table_info(a)", false),
        ] {
            assert_eq!(refusal(dialect, sql).is_some(), refused, "{sql}");
        }
    }
}
