//! Puts made-up values in the place of personal ones while rows are on their
//! way out, so a copy can be worked on without knowing anybody in it.
//!
//! The same value becomes the same made-up one in every table of a job, so
//! what belonged together still does. Which one depends on a key that is drawn
//! for the job and then forgotten: nobody can try names until one matches.

use hmac::{Hmac, Mac};
use rand::rngs::StdRng;
use rand::seq::SliceRandom;
use rand::{Rng, RngCore, SeedableRng};
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use super::dump::mentions;
use crate::error::DbError;
use crate::schema::{Table, TableColumn};
use crate::sql::dialect::Dialect;
use crate::value::{Kind, Row, Value};

/// What a value is replaced with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mask {
    /// An address at `example.test`, where nothing can be delivered.
    Email,
    /// A first and a last name.
    Name,
    /// A first name.
    FirstName,
    /// A last name.
    LastName,
    /// A number with a country code that no country has.
    Phone,
    /// A street and a number.
    Address,
    /// A city.
    City,
    /// Other digits and letters, in the same places.
    Postcode,
    /// A company.
    Company,
    /// A code in the place of a VAT number, a fiscal code or an IBAN.
    TaxId,
    /// An address of a private or a documentation network.
    Ip,
    /// The bcrypt hash of the word `password`, so anybody's account opens with it.
    Password,
    /// Random digits, about as many.
    Token,
    /// Filler about as long. A document, JSON or PHP's, becomes an empty one.
    Text,
    /// Another day of the same year.
    Birthday,
    /// NULL.
    Null,
    /// Nothing, but not NULL.
    Empty,
}

/// One column to make anonymous.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MaskRule {
    /// The schema of the table (`PostgreSQL`). Without it, the rule is for the
    /// tables of that name in every schema.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schema: Option<String>,
    /// The table.
    pub table: String,
    /// The column.
    pub column: String,
    /// What to put there.
    pub mask: Mask,
    /// For tables that keep a key and a value in each row: the column with the
    /// key. The rule is then only for the rows with one of `in_values` in it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub where_column: Option<String>,
    /// The keys, in upper or lower case.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub in_values: Vec<String>,
}

impl MaskRule {
    pub(super) fn is_for(&self, schema: &str, table: &str) -> bool {
        self.table == table && is_schema(self.schema.as_deref(), schema)
    }
}

/// Whether a schema is the one that was asked for, if any was.
pub(super) fn is_schema(asked: Option<&str>, schema: &str) -> bool {
    asked.is_none_or(|asked| asked.is_empty() || asked == schema)
}

/// What Laravel's own factories use. `WordPress` takes it too.
const PASSWORD: &str = "$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi";

/// The rules of a job and the key its values are made with.
pub(super) struct Masks {
    pub(super) rules: Vec<MaskRule>,
    key: Hmac<Sha256>,
}

impl Masks {
    /// With a key that only this job has.
    pub(super) fn new(rules: Vec<MaskRule>) -> Self {
        let mut key = [0; 64];
        rand::thread_rng().fill_bytes(&mut key);
        Self {
            rules,
            key: Hmac::new(&key.into()),
        }
    }

    /// What the rules do to one table, or why they cannot.
    pub(super) fn of(&self, dialect: Dialect, table: &Table) -> Result<Masking, DbError> {
        let sent: Vec<&TableColumn> = table
            .columns
            .iter()
            .filter(|c| c.generated.is_none())
            .collect();
        let mut masking = Masking {
            key: self.key.clone(),
            cells: Vec::new(),
            notes: Vec::new(),
        };
        let mut seen: Vec<&MaskRule> = Vec::new();
        let rules = self.rules.iter();
        for rule in rules.filter(|r| r.is_for(&table.schema, &table.name)) {
            if seen.iter().any(|r| r.mask != rule.mask && overlap(r, rule)) {
                return Err(DbError::Invalid(format!(
                    "{}.{} has two different rules for the same rows. Keep one of them.",
                    rule.table, rule.column
                )));
            }
            seen.push(rule);
            let (how, note) = how(dialect, table, rule)?;
            let position = |name: &str| sent.iter().position(|c| c.name == name);
            let when = match &rule.where_column {
                Some(key) => {
                    let at = position(key).ok_or_else(|| no_column(table, key))?;
                    Some((at, rule.in_values.iter().map(|v| folded(v)).collect()))
                }
                None => None,
            };
            masking.cells.push(Cell {
                at: position(&rule.column).ok_or_else(|| no_column(table, &rule.column))?,
                place: format!("{}.{}", rule.table, rule.column),
                when,
                how,
            });
            masking.notes.extend(note);
        }
        // A rule for some rows is more exact than one for all of them.
        masking.cells.sort_by_key(|cell| cell.when.is_none());
        Ok(masking)
    }
}

fn no_column(table: &Table, column: &str) -> DbError {
    DbError::Invalid(format!(
        "There is no column {column} in {}, so nothing was copied. Look at the columns again.",
        table.name
    ))
}

/// Whether two rules are for the same column of the same rows. One for some
/// rows and one for the others are not.
fn overlap(a: &MaskRule, b: &MaskRule) -> bool {
    let same = |one: &String| b.in_values.iter().any(|other| folded(one) == folded(other));
    a.column == b.column
        && a.where_column.is_some() == b.where_column.is_some()
        && (a.in_values.is_empty()
            || a.where_column != b.where_column
            || a.in_values.iter().any(same))
}

fn folded(text: &str) -> String {
    text.trim().to_lowercase()
}

/// How the values of a column are made.
#[derive(Debug, Clone, PartialEq)]
enum How {
    /// The same for every row.
    Always(Value),
    /// Text that fits: how many characters there is room for, and whether the
    /// column allows no value twice.
    Text {
        mask: Mask,
        room: usize,
        unique: bool,
    },
    /// An empty document.
    Document,
    /// Another day.
    Day { room: usize },
    /// A network address of the old or the new kind, for a type of its own.
    Ip { old: bool, new: bool },
    /// A random UUID.
    Uuid,
}

/// How to do what a rule says, and what to tell about it when that is not
/// quite what was asked for.
fn how(dialect: Dialect, table: &Table, rule: &MaskRule) -> Result<(How, Option<String>), DbError> {
    let mut columns = table.columns.iter();
    let column = columns.find(|c| c.name == rule.column);
    let column = column.ok_or_else(|| no_column(table, &rule.column))?;
    let place = format!("{}.{}", rule.table, rule.column);
    if rule.where_column.is_none() != rule.in_values.is_empty() {
        return Err(DbError::Invalid(format!(
            "The rule for {place} needs both the column to look at and the values to look for."
        )));
    }
    if let Some(reason) = untouchable(table, column) {
        return Err(DbError::Invalid(format!("{place} {reason}")));
    }
    let holds = Holds::of(dialect, table, column);
    let (alone, unique) = uniqueness(table, &column.name);
    let fitting = match (rule.mask, &holds) {
        (Mask::Null, _) => column.nullable.then_some(How::Always(Value::Null)),
        (Mask::Empty, Holds::Text(_)) => Some(How::Always("".into())),
        (Mask::Empty | Mask::Text, Holds::Json) => Some(How::Document),
        (Mask::Password, Holds::Text(room)) if *room < PASSWORD.len() => {
            return Err(DbError::Invalid(format!(
                "{place} is too short for the hash of a password. Choose a token instead."
            )))
        }
        (Mask::Password, Holds::Text(_)) => Some(How::Always(PASSWORD.into())),
        (Mask::Birthday, Holds::Text(room)) => Some(How::Day { room: *room }),
        (Mask::Birthday, Holds::Date) => Some(How::Day { room: usize::MAX }),
        (Mask::Ip, Holds::Ip { old, new }) => Some(How::Ip {
            old: *old,
            new: *new,
        }),
        (Mask::Token, Holds::Uuid) => Some(How::Uuid),
        (mask, Holds::Text(room)) => Some(How::Text {
            mask,
            room: *room,
            unique,
        }),
        _ => None,
    };
    let (how, note) = if let Some(how) = fitting {
        (how, None)
    } else {
        let (how, word) = nothing(&holds, column).ok_or_else(|| {
            DbError::Invalid(format!(
                "{place} is of the type {}, which cannot be made anonymous. Leave out the rows of {} instead.",
                column.type_name, rule.table
            ))
        })?;
        let why = if rule.mask == Mask::Null {
            "cannot be NULL".to_owned()
        } else {
            format!("is of the type {}", column.type_name)
        };
        let note = format!("{place} {why}: every value became {word}.");
        (how, Some(note))
    };
    if alone && matches!(&how, How::Always(value) if *value != Value::Null) {
        return Err(DbError::Invalid(format!(
            "{place} allows no value twice, and this would write the same one in every row. Choose another replacement, or leave out the rows of {}.",
            rule.table
        )));
    }
    Ok((how, note))
}

/// What goes where a made-up value cannot: NULL, or what stands for nothing in
/// a column that cannot be NULL. Never text that the type does not take. With
/// it, the word for it.
fn nothing(holds: &Holds, column: &TableColumn) -> Option<(How, String)> {
    if column.nullable {
        return Some((How::Always(Value::Null), "NULL".to_owned()));
    }
    if *holds == Holds::Json {
        return Some((How::Document, "an empty document".to_owned()));
    }
    let zero = zero(holds, column)?;
    let word = match &zero {
        Value::Text(text) if !text.is_empty() => text.clone(),
        _ => "empty".to_owned(),
    };
    Some((How::Always(zero), word))
}

/// Why a column has to stay as it is: what other rows, tables or columns are
/// found by.
fn untouchable(table: &Table, column: &TableColumn) -> Option<String> {
    let is = |names: &[String]| {
        names
            .iter()
            .any(|name| name.eq_ignore_ascii_case(&column.name))
    };
    let rows = format!("Leave out the rows of {} instead.", table.name);
    if column.generated.is_some() {
        return Some(
            "is computed from other columns. Make those anonymous, and it follows.".to_owned(),
        );
    }
    if column.auto || table.indexes.iter().any(|i| i.primary && is(&i.columns)) {
        return Some(format!(
            "tells the rows of {} apart, so it has to stay as it is. {rows}",
            table.name
        ));
    }
    if let Some(key) = table.foreign_keys.iter().find(|key| is(&key.columns)) {
        return Some(format!(
            "points to {}, so it has to stay as it is. {rows}",
            key.to_table
        ));
    }
    let pointed = table.referenced_by.iter().find(|key| is(&key.to_columns));
    pointed.map(|key| {
        format!(
            "is what {} points to, so it has to stay as it is. {rows}",
            key.table
        )
    })
}

/// Whether a column allows no value twice by itself, and whether it is part of
/// any index that does not.
fn uniqueness(table: &Table, column: &str) -> (bool, bool) {
    let with = |parts: &[String]| parts.iter().any(|part| mentions(part, column));
    let indexes = table.indexes.iter();
    let mut found = indexes.filter(|i| i.unique && with(&i.columns)).peekable();
    let unique = found.peek().is_some();
    (found.any(|i| i.columns.len() == 1), unique)
}

/// What a column holds, as far as made-up values are concerned.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Holds {
    /// Text, up to so many characters.
    Text(usize),
    Json,
    /// Dates, with or without the time.
    Date,
    /// Network addresses, of the old and the new kind.
    Ip {
        old: bool,
        new: bool,
    },
    Uuid,
    Else,
}

/// A type without its schema and its arguments: `public.citext`, `varchar(20)`.
fn word_of(type_name: &str) -> String {
    let name = type_name.split('(').next().unwrap_or_default();
    let name = name.rsplit('.').next().unwrap_or_default();
    name.trim_matches(['"', ' ']).to_ascii_lowercase()
}

/// Whether a column holds documents. `MariaDB` keeps them as text, with a check.
pub(super) fn is_json(table: &Table, column: &TableColumn) -> bool {
    let checked = |check: &String| check.contains("json_valid") && mentions(check, &column.name);
    column.kind == Kind::Json || table.checks.iter().any(checked)
}

impl Holds {
    fn of(dialect: Dialect, table: &Table, column: &TableColumn) -> Self {
        let word = word_of(&column.type_name);
        if is_json(table, column) {
            return Self::Json;
        }
        let listed = !column.options.is_empty() || matches!(word.as_str(), "enum" | "set");
        if listed || column.type_name.ends_with("[]") {
            return Self::Else;
        }
        // The server may put the schema in front of a type.
        let kind = match column.kind {
            Kind::Other => Kind::of_type(&word),
            kind => kind,
        };
        match (kind, word.as_str()) {
            (Kind::Text, _) => Self::Text(room(dialect, &column.type_name, &word)),
            (Kind::Time, "time" | "timetz" | "interval") => Self::Else,
            (Kind::Time, name) if name.starts_with("time ") => Self::Else,
            (Kind::Time, _) => Self::Date,
            // SQLite takes anything anywhere, whatever the type is called.
            (Kind::Other, _) if dialect == Dialect::Sqlite => {
                Self::Text(room(dialect, &column.type_name, &word))
            }
            (Kind::Other, "uuid") => Self::Uuid,
            (Kind::Other, "inet" | "cidr") => Self::Ip {
                old: true,
                new: true,
            },
            (Kind::Other, "inet4") => Self::Ip {
                old: true,
                new: false,
            },
            (Kind::Other, "inet6") => Self::Ip {
                old: false,
                new: true,
            },
            _ => Self::Else,
        }
    }
}

/// How many characters a type of text has room for.
fn room(dialect: Dialect, type_name: &str, word: &str) -> usize {
    let inside = type_name.split_once('(').and_then(|(_, rest)| {
        let (number, _) = rest.split_once(')')?;
        number.trim().parse().ok()
    });
    inside.unwrap_or(match word {
        "tinytext" => 255,
        "name" => 63,
        "char" | "character" if dialect != Dialect::Sqlite => 1,
        _ => usize::MAX,
    })
}

/// What a column that cannot be NULL holds when it holds nothing.
fn zero(holds: &Holds, column: &TableColumn) -> Option<Value> {
    let word = word_of(&column.type_name);
    let text = match (holds, column.kind, word.as_str()) {
        (Holds::Text(_), ..) | (_, _, "set" | "hstore" | "tsvector" | "xml") => "",
        (Holds::Date, ..) => "2000-01-01 00:00:00",
        (Holds::Uuid, ..) => "00000000-0000-0000-0000-000000000000",
        (Holds::Ip { old: true, .. }, ..) => "0.0.0.0",
        (Holds::Ip { .. }, ..) => "::",
        (_, Kind::Integer | Kind::Number | Kind::Bool, _) => "0",
        (_, Kind::Time, _) => "00:00:00",
        (_, Kind::Binary, "bit") => return Some(Value::Bytes(vec![0])),
        (_, Kind::Binary, word)
            if ["blob", "binary", "bytea"]
                .iter()
                .any(|w| word.ends_with(w)) =>
        {
            return Some(Value::Bytes(Vec::new()))
        }
        (_, Kind::Text, _) => column.options.first()?,
        (_, Kind::Other, _) if column.type_name.ends_with("[]") => "{}",
        _ => return None,
    };
    Some(text.into())
}

/// What the rules do to the rows of one table.
pub(super) struct Masking {
    key: Hmac<Sha256>,
    cells: Vec<Cell>,
    /// What came out otherwise than asked.
    pub(super) notes: Vec<String>,
}

struct Cell {
    /// Its place in the row.
    at: usize,
    /// Its name, for messages.
    place: String,
    /// The place of the key and the ones it has to be, for some rows only.
    when: Option<(usize, Vec<String>)>,
    how: How,
}

impl Masking {
    pub(super) fn is_empty(&self) -> bool {
        self.cells.is_empty()
    }

    /// Replaces the values of a row, and says how many. A value that cannot be
    /// replaced is an error: it must not go out as it is.
    pub(super) fn apply(&self, row: &mut Row) -> Result<u64, DbError> {
        let mut made: Vec<(usize, Value)> = Vec::new();
        for cell in &self.cells {
            if made.iter().any(|(at, _)| *at == cell.at) {
                continue;
            }
            if let Some((at, keys)) = &cell.when {
                let key = row.get(*at).ok_or_else(|| cell.stuck())?;
                if !keys.contains(&folded(&shown(key))) {
                    continue;
                }
            }
            let original = row.get(cell.at).ok_or_else(|| cell.stuck())?;
            if !is_nothing(original) {
                let value = self.replacement(cell, original)?;
                if value != *original {
                    made.push((cell.at, value));
                }
            }
        }
        let count = made.len() as u64;
        for (at, value) in made {
            *row.get_mut(at)
                .ok_or_else(|| DbError::invalid("A row was cut short"))? = value;
        }
        Ok(count)
    }

    fn replacement(&self, cell: &Cell, original: &Value) -> Result<Value, DbError> {
        let text = shown(original);
        let whole = match original {
            Value::Bytes(bytes) => bytes.as_slice(),
            _ => text.as_bytes(),
        };
        match &cell.how {
            How::Always(value) => return Ok(value.clone()),
            How::Document => return Ok(empty_document(&text).unwrap_or("{}").into()),
            How::Text { mask, unique, room } if !unique && *mask != Mask::Token => {
                // Filler in the place of a document would break who reads it.
                if let Some(empty) = empty_document(&text).filter(|e| e.len() <= *room) {
                    return Ok(empty.into());
                }
            }
            _ => {}
        }
        // The same made-up value by chance is as good as none at all.
        for attempt in 0..32 {
            let made = match &cell.how {
                How::Day { room } => {
                    let day = text.split([' ', 'T']).next().unwrap_or_default();
                    let mut rng = self.rng("day", attempt, day.as_bytes());
                    another_day(&mut rng, &text, *room)
                }
                How::Ip { old, new } => {
                    let mut rng = self.rng("ip", attempt, folded(&text).as_bytes());
                    Some(network_address(
                        &mut rng,
                        !old || (*new && text.contains(':')),
                    ))
                }
                How::Uuid => {
                    let mut bytes = [0; 16];
                    self.rng("uuid", attempt, whole).fill_bytes(&mut bytes);
                    Some(uuid(&hex::encode(bytes)))
                }
                How::Text { mask, room, unique } => {
                    let fit = Fit {
                        room: *room,
                        unique: *unique,
                    };
                    Some(self.text(*mask, attempt, &text, whole, fit))
                }
                How::Always(_) | How::Document => None,
            };
            if let Some(made) = made {
                if !made.trim_end().eq_ignore_ascii_case(text.trim_end()) {
                    return Ok(Value::Text(made));
                }
            }
        }
        Err(cell.stuck())
    }

    /// Chance that is the same for the same value, and for nobody without the key.
    fn rng(&self, what: &str, attempt: u8, value: &[u8]) -> StdRng {
        let mut mac = self.key.clone();
        mac.update(what.as_bytes());
        mac.update(&[0, attempt]);
        mac.update(value);
        StdRng::from_seed(mac.finalize().into_bytes().into())
    }

    fn text(&self, mask: Mask, attempt: u8, text: &str, whole: &[u8], fit: Fit) -> String {
        // What the database takes for the same value stays the same: some tell
        // upper from lower case, and some fill up with spaces at the end.
        let trimmed = text.trim_end_matches(' ');
        let lower = trimmed.to_lowercase();
        let what = format!("{mask:?}");
        let value = match mask {
            Mask::Token | Mask::Text => whole,
            _ => lower.as_bytes(),
        };
        let mut rng = self.rng(&what, attempt, value);
        let mut made = made_up(&mut rng, mask, trimmed, fit);
        if mask == Mask::Email && lower != trimmed {
            made = in_capitals(&mut self.rng("case", attempt, trimmed.as_bytes()), &made);
        }
        let spaces = text.len() - trimmed.len();
        let left = fit.room.saturating_sub(made.chars().count());
        made.push_str(&" ".repeat(spaces.min(left)));
        made
    }
}

impl Cell {
    fn stuck(&self) -> DbError {
        DbError::Invalid(format!(
            "A value of {} could not be made anonymous, so the copy stopped before it. Choose another replacement, or leave out the rows of that table.",
            self.place
        ))
    }
}

/// A value as text, whatever the server made of its bytes.
fn shown(value: &Value) -> String {
    match value {
        Value::Bytes(bytes) => String::from_utf8_lossy(bytes).into_owned(),
        value => value.to_text().unwrap_or_default(),
    }
}

/// Whether there is nobody to recognise in a value: it is NULL, empty, or the
/// date that is none.
fn is_nothing(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::Text(text) => text.trim().is_empty() || text.starts_with("0000-00-00"),
        Value::Bytes(bytes) => bytes.is_empty(),
        Value::Int(_) | Value::Real(_) => false,
    }
}

/// A document without anything in it, when a text is a document: JSON, or what
/// PHP's `serialize()` writes.
fn empty_document(text: &str) -> Option<&'static str> {
    let text = text.trim();
    let json = || serde_json::from_str::<IgnoredAny>(text).is_ok();
    let php = |kind: &str, end: &str| {
        let rest = text.strip_prefix(kind).and_then(|t| t.strip_suffix(end));
        rest.is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()))
    };
    match text.chars().next()? {
        '{' if json() => Some("{}"),
        '[' if json() => Some("[]"),
        '"' if json() => Some("\"\""),
        'n' if text == "null" => Some("null"),
        'a' if php("a:", "}") => Some("a:0:{}"),
        'O' if php("O:", "}") => Some("a:0:{}"),
        's' if php("s:", "\";") => Some("s:0:\"\";"),
        _ => None,
    }
}

/// What a made-up text has to be like.
#[derive(Debug, Clone, Copy)]
struct Fit {
    /// How many characters there is room for.
    room: usize,
    /// Whether no other value may become the same.
    unique: bool,
}

// None is longer than eight letters: they have to fit.
const FIRST_NAMES: &[&str] = &[
    "Alice", "Andrea", "Anna", "Ben", "Carla", "Chiara", "Clara", "Daniel", "Elena", "Emma",
    "Enrico", "Fabio", "Giulia", "Grace", "Hannah", "Irene", "Jack", "James", "Laura", "Leo",
    "Lucy", "Luca", "Marco", "Marta", "Martin", "Nina", "Oliver", "Paolo", "Peter", "Sara",
    "Silvia", "Simon", "Sofia", "Thomas", "Tommaso", "Vera",
];
const LAST_NAMES: &[&str] = &[
    "Baker", "Barbieri", "Bianchi", "Brown", "Bruno", "Carter", "Clark", "Colombo", "Conti",
    "Cooper", "Costa", "Ferrari", "Fontana", "Foster", "Gallo", "Greco", "Green", "Hill", "Hughes",
    "Lombardi", "Mancini", "Marino", "Martini", "Moore", "Moretti", "Parker", "Ricci", "Rinaldi",
    "Romano", "Rossi", "Russo", "Taylor", "Turner", "Villa", "Walker", "Wood",
];
const STREETS: &[&str] = &[
    "Church Lane",
    "Corso Italia",
    "High Street",
    "Mill Road",
    "Park Avenue",
    "Piazza Dante",
    "Station Road",
    "Via Mazzini",
    "Via Roma",
    "Via Verdi",
];
const CITIES: &[&str] = &[
    "Ancona", "Arezzo", "Bath", "Bergamo", "Bristol", "Chester", "Como", "Derby", "Exeter",
    "Ferrara", "Leeds", "Lucca", "Mantova", "Matera", "Norwich", "Oxford", "Parma", "Pisa",
    "Siena", "Trento", "Udine", "Verona", "York",
];
const COMPANIES: &[&str] = &["& Sons", "Group", "Ltd", "Srl", "Studio"];
const WORDS: &[&str] = &[
    "ad", "aliqua", "amet", "do", "dolor", "dolore", "eiusmod", "elit", "enim", "et", "ipsum",
    "labore", "lorem", "magna", "minim", "nostrud", "quis", "sed", "sit", "tempor", "ut", "veniam",
];

/// Letters and digits that read the same in every collation and are not easily
/// taken for one another. There are 32, so each is worth five bits.
const CODE: &[u8] = b"abcdefghijkmnpqrstuvwxyz23456789";
const HEX: &[u8] = b"0123456789abcdef";
const DIGITS: &[u8] = b"0123456789";
const LETTERS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/// How many of [`CODE`] tell apart the values of a large table: 60 bits.
const APART: usize = 12;

/// The longest filler: more only takes time to load.
const LONGEST: usize = 20_000;

fn pick(rng: &mut StdRng, list: &[&'static str]) -> &'static str {
    list.choose(rng).copied().unwrap_or_default()
}

fn code(rng: &mut StdRng, of: &[u8], length: usize) -> String {
    (0..length)
        .filter_map(|_| of.choose(rng).copied().map(char::from))
        .collect()
}

fn cut(text: &str, room: usize) -> String {
    text.chars().take(room).collect()
}

fn made_up(rng: &mut StdRng, mask: Mask, original: &str, fit: Fit) -> String {
    let plain = match mask {
        Mask::Email => return email(rng, fit.room),
        Mask::Phone => return phone(rng, fit),
        Mask::TaxId => {
            // No country is called XX, so nobody has this one.
            let all = [LETTERS, DIGITS].concat();
            return if fit.room < 16 {
                code(rng, &all, fit.room)
            } else {
                format!("XX{}", code(rng, &all, 14))
            };
        }
        Mask::Token => {
            let least = if fit.unique { 32 } else { 16 };
            let length = original.chars().count().clamp(least, 64);
            return code(rng, HEX, length.min(fit.room));
        }
        // There are too few of the old kind to tell a large table apart.
        Mask::Ip if fit.unique && fit.room < 39 => String::new(),
        Mask::Ip => {
            let new = fit.room >= 39 && (fit.unique || original.contains(':'));
            return cut(&network_address(rng, new), fit.room);
        }
        Mask::Name => format!("{} {}", pick(rng, FIRST_NAMES), pick(rng, LAST_NAMES)),
        Mask::FirstName => pick(rng, FIRST_NAMES).to_owned(),
        Mask::LastName => pick(rng, LAST_NAMES).to_owned(),
        Mask::Address => format!("{} {}", pick(rng, STREETS), rng.gen_range(1..400)),
        Mask::City => pick(rng, CITIES).to_owned(),
        Mask::Company => format!("{} {}", pick(rng, LAST_NAMES), pick(rng, COMPANIES)),
        Mask::Postcode => postcode(rng, original),
        // Those without a text of their own never get here.
        Mask::Text | Mask::Password | Mask::Birthday | Mask::Null | Mask::Empty => {
            filler(rng, original.chars().count().min(fit.room))
        }
    };
    if !fit.unique {
        return cut(&plain, fit.room).trim_end().to_owned();
    }
    let code = code(rng, CODE, APART.min(fit.room));
    match fit.room.saturating_sub(APART + 1) {
        room if room > 0 && !plain.is_empty() => {
            format!("{} {code}", cut(&plain, room).trim_end())
        }
        _ => code,
    }
}

fn email(rng: &mut StdRng, room: usize) -> String {
    const AT: &str = "@example.test";
    let code = code(rng, CODE, APART);
    let named = format!("{}.{code}{AT}", pick(rng, FIRST_NAMES).to_lowercase());
    if named.len() <= room {
        return named;
    }
    // In a narrow column what tells people apart comes first.
    match room.saturating_sub(AT.len()) {
        0..=5 => cut(&code, room),
        left => format!("{}{AT}", cut(&code, left)),
    }
}

/// Some of its letters in capitals, for an address that had some: where case
/// matters it is another address than without, elsewhere the same.
fn in_capitals(rng: &mut StdRng, email: &str) -> String {
    let (name, domain) = email.split_at(email.find('@').unwrap_or(email.len()));
    let mut first = true;
    let change = |c: char| {
        if c.is_ascii_lowercase() && (std::mem::take(&mut first) || rng.gen()) {
            c.to_ascii_uppercase()
        } else {
            c
        }
    };
    name.chars().map(change).collect::<String>() + domain
}

fn phone(rng: &mut StdRng, fit: Fit) -> String {
    let length = fit.room.min(if fit.unique { 20 } else { 14 });
    match length {
        0..=5 => code(rng, DIGITS, length),
        6..=11 => format!("999{}", code(rng, DIGITS, length - 3)),
        _ => format!("+999{}", code(rng, DIGITS, length - 4)),
    }
}

fn postcode(rng: &mut StdRng, original: &str) -> String {
    if !original.contains(char::is_alphanumeric) {
        return code(rng, DIGITS, 5);
    }
    let other = |c: char| {
        if c.is_numeric() {
            code(rng, DIGITS, 1)
        } else if c.is_lowercase() {
            code(rng, LETTERS, 1).to_lowercase()
        } else if c.is_alphabetic() {
            code(rng, LETTERS, 1)
        } else {
            c.to_string()
        }
    };
    original.chars().map(other).collect()
}

fn filler(rng: &mut StdRng, length: usize) -> String {
    let length = length.min(LONGEST);
    if length < 6 {
        return code(rng, LETTERS, length).to_lowercase();
    }
    let mut text = String::with_capacity(length + 12);
    while text.len() < length {
        text.push_str(pick(rng, WORDS));
        text.push(' ');
    }
    text.truncate(length);
    if text.ends_with(' ') {
        text.pop();
        text.push('.');
    }
    text
}

/// `10.…` is for private networks, and `2001:db8:` for documentation.
fn network_address(rng: &mut StdRng, new: bool) -> String {
    if new {
        let groups: Vec<String> = (0..6).map(|_| code(rng, HEX, 4)).collect();
        format!("2001:db8:{}", groups.join(":"))
    } else {
        let [a, b, c]: [u8; 3] = rng.gen();
        format!("10.{a}.{b}.{}", c.max(1))
    }
}

/// 32 hexadecimal digits as a UUID of the random kind.
fn uuid(digits: &str) -> String {
    let part = |from: usize, to: usize| digits.get(from..to).unwrap_or_default();
    format!(
        "{}-{}-4{}-a{}-{}",
        part(0, 8),
        part(8, 12),
        part(13, 16),
        part(17, 20),
        part(20, 32)
    )
}

/// Another day of the same year, written the same way; some day when there is
/// no telling what was written. `None` if it came out the same.
fn another_day(rng: &mut StdRng, original: &str, room: usize) -> Option<String> {
    let (day, rest) = original
        .split_once([' ', 'T'])
        .map_or((original, None), |(day, rest)| (day, Some(rest)));
    let mark = day.chars().find(|c| matches!(c, '-' | '/' | '.'));
    let parts: Vec<&str> = mark.map(|m| day.split(m).collect()).unwrap_or_default();
    let digits = parts
        .iter()
        .all(|p| p.chars().all(|c| c.is_ascii_digit()) && p.parse() != Ok(0));
    let (month, date) = (rng.gen_range(1..=12), rng.gen_range(1..=28));
    let made = match (parts.as_slice(), mark) {
        ([year, _, _], Some(m)) if digits && year.len() == 4 => {
            format!("{year}{m}{month:02}{m}{date:02}")
        }
        // Whether the day or the month comes first: this way both will do.
        ([_, _, year], Some(m)) if digits && year.len() == 4 => {
            format!("{:02}{m}{month:02}{m}{year}", rng.gen_range(1..=12))
        }
        _ => {
            let year = rng.gen_range(1940..2005);
            return Some(cut(&format!("{year}-{month:02}-{date:02}"), room));
        }
    };
    let time = if rest.is_some() { " 00:00:00" } else { "" };
    (made != day).then(|| cut(&(made + time), room))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
    use crate::schema::{ForeignKey, Index, TableKind};
    use Dialect::{Mysql, Postgres, Sqlite};

    fn column(name: &str, type_name: &str, nullable: bool) -> TableColumn {
        TableColumn {
            name: name.into(),
            type_name: type_name.into(),
            kind: Kind::of_type(type_name),
            nullable,
            ..TableColumn::default()
        }
    }

    fn index(columns: &[&str], primary: bool) -> Index {
        Index {
            name: String::new(),
            columns: columns.iter().map(|c| (*c).to_owned()).collect(),
            unique: true,
            primary,
            method: String::new(),
            condition: None,
        }
    }

    fn table(columns: Vec<TableColumn>) -> Table {
        Table {
            schema: String::new(),
            name: "people".into(),
            kind: TableKind::Table,
            columns,
            key: crate::schema::Key::None,
            indexes: Vec::new(),
            foreign_keys: Vec::new(),
            referenced_by: Vec::new(),
            triggers: Vec::new(),
            checks: Vec::new(),
        }
    }

    fn rule(column: &str, mask: Mask) -> MaskRule {
        MaskRule {
            schema: None,
            table: "people".into(),
            column: column.into(),
            mask,
            where_column: None,
            in_values: Vec::new(),
        }
    }

    /// One column of a type, and what its values become.
    struct One(Masking);

    impl One {
        fn of(dialect: Dialect, type_name: &str, nullable: bool, mask: Mask) -> Self {
            Self::unique(dialect, type_name, nullable, mask, false).unwrap()
        }

        fn unique(
            dialect: Dialect,
            type_name: &str,
            nullable: bool,
            mask: Mask,
            unique: bool,
        ) -> Result<Self, DbError> {
            let mut table = table(vec![column("c", type_name, nullable)]);
            if unique {
                table.indexes.push(index(&["c"], false));
            }
            Masks::new(vec![rule("c", mask)])
                .of(dialect, &table)
                .map(Self)
        }

        fn made(&self, value: impl Into<Value>) -> Value {
            let mut row = vec![value.into()];
            self.0.apply(&mut row).unwrap();
            row.remove(0)
        }

        fn text(&self, value: &str) -> String {
            self.made(value).to_text().unwrap()
        }
    }

    const TEXTS: [Mask; 13] = [
        Mask::Email,
        Mask::Name,
        Mask::FirstName,
        Mask::LastName,
        Mask::Phone,
        Mask::Address,
        Mask::City,
        Mask::Postcode,
        Mask::Company,
        Mask::TaxId,
        Mask::Ip,
        Mask::Token,
        Mask::Text,
    ];

    #[test]
    fn the_same_value_becomes_the_same_one_in_every_table() {
        let mut orders = table(vec![
            column("id", "int", false),
            column("mail", "varchar(120)", true),
        ]);
        orders.name = "orders".into();
        let masks = Masks::new(vec![
            rule("email", Mask::Email),
            MaskRule {
                table: "orders".into(),
                ..rule("mail", Mask::Email)
            },
        ]);
        let people = table(vec![column("email", "varchar(190)", false)]);
        let people = masks.of(Mysql, &people).unwrap();
        let orders = masks.of(Mysql, &orders).unwrap();
        let mut person: Row = vec!["ada@lovelace.org".into()];
        let mut order: Row = vec!["7".into(), "ada@lovelace.org".into()];
        assert_eq!(people.apply(&mut person).unwrap(), 1);
        assert_eq!(orders.apply(&mut order).unwrap(), 1);
        assert_eq!(person[0], order[1]);
        assert_eq!(order[0], "7".into());
        assert!(person[0].to_text().unwrap().ends_with("@example.test"));

        // Another job has another key.
        let again = One::of(Mysql, "varchar(190)", false, Mask::Email);
        assert_ne!(again.made("ada@lovelace.org"), person[0]);
    }

    #[test]
    fn case_matters_as_much_as_it_did() {
        let one = One::of(Postgres, "character varying(190)", false, Mask::Email);
        let (small, big) = (one.text("ada@lovelace.org"), one.text("Ada@Lovelace.org"));
        assert_ne!(small, big);
        assert_eq!(small, big.to_lowercase());
        // So do the spaces that a CHAR is filled up with.
        assert_eq!(one.text("ada@lovelace.org  "), format!("{small}  "));
        let name = One::of(Postgres, "text", false, Mask::Name);
        assert_eq!(name.text("Ada LOVELACE"), name.text("ada lovelace"));
        let token = One::of(Postgres, "text", false, Mask::Token);
        assert_ne!(token.text("aBc"), token.text("abc"));
    }

    #[test]
    fn unique_columns_stay_unique() {
        for mask in TEXTS {
            for type_name in ["varchar(40)", "text", "char(20)"] {
                let one = One::unique(Mysql, type_name, false, mask, true).unwrap();
                let made: HashSet<String> = (0..4_000)
                    .map(|n| one.text(&format!("somebody {n}")).to_lowercase())
                    .collect();
                assert_eq!(made.len(), 4_000, "{mask:?} in {type_name}");
            }
        }
        // Without an index, those that tell people apart do so anyway.
        for mask in [Mask::Email, Mask::TaxId, Mask::Token] {
            let one = One::of(Mysql, "varchar(190)", false, mask);
            let made: HashSet<String> = (0..20_000).map(|n| one.text(&n.to_string())).collect();
            assert_eq!(made.len(), 20_000, "{mask:?}");
        }
    }

    #[test]
    fn what_is_made_up_fits() {
        let original = "Jürgen Pérez-Œuvré, 12 rue de l'Église";
        for mask in TEXTS {
            for room in 1..70 {
                for unique in [false, true] {
                    let type_name = format!("varchar({room})");
                    let one = One::unique(Mysql, &type_name, false, mask, unique).unwrap();
                    let original: String = original.chars().take(room).collect();
                    let made = one.text(&original);
                    assert!(made.is_ascii(), "{made}");
                    assert!((1..=room).contains(&made.len()), "{mask:?} {room}: {made}");
                    assert_ne!(made.to_lowercase(), original.to_lowercase());
                }
            }
        }
        for (type_name, holds) in [
            ("character varying(20)", Holds::Text(20)),
            ("tinytext", Holds::Text(255)),
            ("public.citext", Holds::Text(usize::MAX)),
            ("character varying(20)[]", Holds::Else),
            ("time(0) without time zone", Holds::Else),
            ("timestamp(0) without time zone", Holds::Date),
            ("uuid", Holds::Uuid),
        ] {
            let table = table(vec![column("c", type_name, true)]);
            assert_eq!(Holds::of(Postgres, &table, &table.columns[0]), holds);
        }
        let table = table(vec![column("c", "", true), column("d", "char", true)]);
        for column in &table.columns {
            let any = Holds::Text(usize::MAX);
            assert_eq!(Holds::of(Sqlite, &table, column), any);
        }
    }

    #[test]
    fn nothing_stays_nothing() {
        let all = [
            Mask::Password,
            Mask::Birthday,
            Mask::Null,
            Mask::Empty,
            Mask::Email,
            Mask::Text,
            Mask::Token,
        ];
        for mask in all {
            let one = One::of(Mysql, "varchar(190)", true, mask);
            for value in [Value::Null, "".into(), "  ".into()] {
                let mut row = vec![value.clone()];
                assert_eq!(one.0.apply(&mut row).unwrap(), 0);
                assert_eq!(row, [value], "{mask:?}");
            }
        }
        let day = One::of(Mysql, "date", false, Mask::Birthday);
        assert_eq!(day.text("0000-00-00"), "0000-00-00");
    }

    #[test]
    fn each_replacement_looks_like_what_it_is() {
        let text = |mask| One::of(Mysql, "varchar(190)", true, mask);
        assert_eq!(text(Mask::Password).text("$2y$10$abc"), PASSWORD);
        assert_eq!(text(Mask::Null).made("x"), Value::Null);
        assert_eq!(text(Mask::Empty).text("x"), "");
        assert!(text(Mask::Phone)
            .text("+39 333 1234567")
            .starts_with("+999"));
        assert!(text(Mask::Ip).text("93.184.216.34").starts_with("10."));
        assert!(text(Mask::Ip).text("2606:2800::1").starts_with("2001:db8:"));
        assert!(text(Mask::TaxId).text("IT12345678901").starts_with("XX"));
        let code = text(Mask::Postcode).text("SW1a 2AA");
        let shape: String = code
            .chars()
            .map(|c| match c {
                '0'..='9' => '9',
                'a'..='z' => 'a',
                'A'..='Z' => 'A',
                c => c,
            })
            .collect();
        assert_eq!(shape, "AA9a 9AA");
        assert_eq!(text(Mask::Token).text(&"f".repeat(64)).len(), 64);
        let long = "My neighbour is Ada. ".repeat(40);
        let filler = One::of(Mysql, "text", true, Mask::Text).text(&long);
        assert_eq!(filler.len(), long.len());
        assert!(!filler.contains("Ada"));
    }

    #[test]
    fn documents_stay_documents() {
        let text = One::of(Mysql, "longtext", false, Mask::Text);
        for (document, empty) in [
            ("{\"name\": \"Ada\"}", "{}"),
            ("[\"Ada\"]", "[]"),
            ("a:1:{s:2:\"ip\";s:9:\"127.0.0.1\";}", "a:0:{}"),
            ("s:3:\"Ada\";", "s:0:\"\";"),
        ] {
            assert_eq!(text.text(document), empty);
        }
        assert_ne!(text.text("{Ada"), "{}");

        // MariaDB's JSON is text with a check.
        let mut maria = table(vec![column("c", "longtext", false)]);
        maria.checks = vec!["json_valid(`c`)".into()];
        for (table, mask, value, made) in [
            (&maria, Mask::Text, "\"Ada\"", "\"\""),
            (&maria, Mask::Email, "[\"Ada\"]", "[]"),
            (&maria, Mask::Null, "12", "{}"),
            (
                &table(vec![column("c", "jsonb", false)]),
                Mask::Empty,
                "{\"a\": 1}",
                "{}",
            ),
        ] {
            let masks = Masks::new(vec![rule("c", mask)]);
            let mut row: Row = vec![value.into()];
            masks.of(Mysql, table).unwrap().apply(&mut row).unwrap();
            assert_eq!(row, [made.into()]);
        }
    }

    #[test]
    fn a_birthday_stays_in_its_year() {
        for (type_name, value, start, end, length) in [
            ("date", "1980-02-29", "1980-", "", 10),
            (
                "timestamp(0) with time zone",
                "1980-02-29 10:11:12+01",
                "1980-",
                " 00:00:00",
                19,
            ),
            ("varchar(20)", "29/02/1980", "", "/1980", 10),
            ("varchar(20)", "1.2.1980", "", ".1980", 10),
            ("varchar(20)", "last spring", "", "", 10),
            ("date", "infinity", "", "", 10),
        ] {
            let one = One::of(Postgres, type_name, false, Mask::Birthday);
            let made = one.text(value);
            assert!(made.starts_with(start) && made.ends_with(end), "{made}");
            assert_eq!(made.len(), length, "{made}");
            assert_ne!(made.get(..10), value.get(..10));
            assert_eq!(made, one.text(value));
        }
    }

    #[test]
    fn a_type_never_gets_what_it_cannot_hold() {
        for (type_name, nullable, mask, made) in [
            ("bigint", true, Mask::Phone, Value::Null),
            ("bigint", false, Mask::Phone, "0".into()),
            ("date", false, Mask::Name, "2000-01-01 00:00:00".into()),
            ("time", false, Mask::Name, "00:00:00".into()),
            ("numeric(10,2)", false, Mask::Empty, "0".into()),
            ("bytea", false, Mask::Ip, Value::Bytes(vec![])),
            ("varbinary(16)", true, Mask::Ip, Value::Null),
            ("text[]", false, Mask::Email, "{}".into()),
            ("text", false, Mask::Null, "".into()),
            ("inet", false, Mask::Email, "0.0.0.0".into()),
        ] {
            let one = One::of(Postgres, type_name, nullable, mask);
            assert_eq!(one.made("x"), made, "{type_name}");
            assert_eq!(one.0.notes.len(), 1, "{type_name}");
            assert!(one.0.notes[0].starts_with("people.c "), "{type_name}");
        }
        let inet = One::of(Postgres, "inet", false, Mask::Ip);
        assert!(inet.text("2606:2800::1").starts_with("2001:db8:"));
        assert!(inet.0.notes.is_empty());
        let uuid = One::of(Postgres, "uuid", false, Mask::Token);
        let made = uuid.text("0b0ed9d4-7e0c-4d5c-9df5-7d7f0f6c9a11");
        assert_eq!((made.len(), made.matches('-').count()), (36, 4));
        assert!(One::unique(Postgres, "point", false, Mask::Text, false).is_err());

        let mut enums = table(vec![column("c", "enum('new','old')", false)]);
        enums.columns[0].options = vec!["new".into(), "old".into()];
        let masks = Masks::new(vec![rule("c", Mask::Text)]);
        let mut row: Row = vec!["old".into()];
        masks.of(Mysql, &enums).unwrap().apply(&mut row).unwrap();
        assert_eq!(row, ["new".into()]);
    }

    #[test]
    fn a_rule_can_be_for_some_rows() {
        let meta = table(vec![
            column("id", "bigint", false),
            column("meta_key", "varchar(255)", true),
            column("meta_value", "longtext", true),
        ]);
        let when = |mask, keys: &[&str]| MaskRule {
            where_column: Some("meta_key".into()),
            in_values: keys.iter().map(|k| (*k).to_owned()).collect(),
            ..rule("meta_value", mask)
        };
        let masks = Masks::new(vec![
            rule("meta_value", Mask::Null),
            when(Mask::Email, &["billing_email", "_billing_email"]),
            when(Mask::FirstName, &["first_name"]),
        ]);
        let masking = masks.of(Mysql, &meta).unwrap();
        let made = |key: Value, value: &str| {
            let mut row = vec!["1".into(), key, value.into()];
            masking.apply(&mut row).unwrap();
            row.remove(2).to_text()
        };
        let email = made("Billing_Email".into(), "a@b.it").unwrap();
        assert!(email.ends_with("@example.test"));
        assert_ne!(made("first_name".into(), "Zoe"), Some("Zoe".into()));
        // The exact ones first, and the one for all of them for the others.
        assert_eq!(made("locale".into(), "it_IT"), None);
        let masks = Masks::new(vec![when(Mask::FirstName, &["first_name"])]);
        let masking = masks.of(Mysql, &meta).unwrap();
        for key in [Value::Null, "locale".into()] {
            let mut row = vec!["1".into(), key, "it_IT".into()];
            assert_eq!(masking.apply(&mut row).unwrap(), 0);
            assert_eq!(row[2], "it_IT".into());
        }

        let clash = Masks::new(vec![
            when(Mask::Email, &["a", "b"]),
            when(Mask::Name, &["B"]),
        ]);
        assert!(clash.of(Mysql, &meta).is_err());
        let half = MaskRule {
            in_values: Vec::new(),
            ..when(Mask::Email, &[])
        };
        assert!(Masks::new(vec![half]).of(Mysql, &meta).is_err());
    }

    #[test]
    fn what_rows_are_found_by_is_refused() {
        let mut people = table(
            ["id", "email", "team", "code", "full_name", "pin"]
                .map(|name| column(name, "varchar(40)", false))
                .into(),
        );
        people.columns[4].generated = Some("upper(email)".into());
        people.indexes = vec![index(&["id"], true), index(&["pin"], false)];
        let key = |table: &str, column: &str, to: &str, to_column: &str| ForeignKey {
            name: String::new(),
            schema: String::new(),
            table: table.into(),
            columns: vec![column.into()],
            to_schema: String::new(),
            to_table: to.into(),
            to_columns: vec![to_column.into()],
            on_update: String::new(),
            on_delete: String::new(),
        };
        people.foreign_keys = vec![key("people", "team", "teams", "id")];
        people.referenced_by = vec![key("orders", "person", "people", "code")];
        for (column, mask, said) in [
            (
                "id",
                Mask::Email,
                "people.id tells the rows of people apart",
            ),
            ("team", Mask::Name, "people.team points to teams"),
            ("code", Mask::Token, "people.code is what orders points to"),
            ("full_name", Mask::Name, "people.full_name is computed"),
            ("mail", Mask::Email, "There is no column mail in people"),
            ("email", Mask::Password, "people.email is too short"),
            ("pin", Mask::Empty, "people.pin allows no value twice"),
        ] {
            let result = Masks::new(vec![rule(column, mask)]).of(Mysql, &people);
            let error = result.err().unwrap().to_string();
            assert!(error.starts_with(said), "{error}");
        }
        let masks = Masks::new(vec![rule("email", Mask::Email)]);
        let masking = masks.of(Mysql, &people).unwrap();
        // A row without the column is no row to let through.
        assert!(masking.apply(&mut vec!["1".into()]).is_err());
    }

    #[test]
    fn rules_are_read_strictly() {
        let read = |json: &str| serde_json::from_str::<MaskRule>(json);
        let rule = read(r#"{"table": "a", "column": "b", "mask": "first_name"}"#).unwrap();
        assert_eq!((rule.mask, rule.schema), (Mask::FirstName, None));
        for json in [
            r#"{"table": "a", "column": "b", "mask": "email", "wherecolumn": "c"}"#,
            r#"{"table": "a", "column": "b", "mask": "nothing"}"#,
            r#"{"table": "a", "column": "b"}"#,
        ] {
            assert!(read(json).is_err(), "{json}");
        }
    }
}
