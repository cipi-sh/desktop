//! The logs, whoever wrote them.
//!
//! An entry starts at a line with a date or a level, in one of the ways the
//! frameworks and the languages write them, and goes on until the next one: a
//! stack trace is of the entry above it. Nothing says which way a file is
//! written, so every line is tried.

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::SystemTime;

use regex::Regex;
use serde::Serialize;
use serde_json::Value;

use crate::when::{self, When};

/// A file with a log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Source {
    /// Its path from the top of the site.
    pub name: String,
    /// Where it is.
    pub path: PathBuf,
    /// Its size.
    pub bytes: u64,
    /// When it was last written, in milliseconds since 1970.
    pub at: i64,
}

/// How bad it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Level {
    /// For who writes the code.
    Debug,
    /// What happens.
    Info,
    /// Worth a look.
    Notice,
    /// It went on, but.
    Warning,
    /// It did not.
    Error,
    /// The application stopped.
    Critical,
}

impl Level {
    /// The level a word is, in the words of Monolog, PHP, and the others.
    fn of(word: &str) -> Option<Self> {
        Some(match word.to_ascii_lowercase().as_str() {
            "debug" | "trace" | "verbose" | "silly" => Self::Debug,
            "info" | "information" | "log" => Self::Info,
            "notice" | "deprecated" => Self::Notice,
            "warning" | "warn" => Self::Warning,
            "error" | "err" | "severe" => Self::Error,
            "critical" | "crit" | "alert" | "emergency" | "emerg" | "fatal" | "panic"
            | "panicked" => Self::Critical,
            _ => return None,
        })
    }

    /// The numbers of pino and bunyan.
    fn of_number(number: i64) -> Self {
        match number {
            ..=20 => Self::Debug,
            21..=30 => Self::Info,
            31..=40 => Self::Warning,
            41..=50 => Self::Error,
            _ => Self::Critical,
        }
    }
}

/// A step of a stack trace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Frame {
    /// The file, from the top of the site when it is in it.
    pub file: String,
    /// The line.
    pub line: u32,
    /// What was called.
    pub call: String,
    /// Written by who works on the site, and not by a package.
    pub ours: bool,
}

/// Something that was thrown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Thrown {
    /// Its class, or the kind of error.
    pub class: String,
    /// What it says.
    pub message: String,
    /// Where: the first line of the site that led to it, and where it was
    /// thrown when there is none.
    pub file: String,
    /// The line there.
    pub line: u32,
}

/// Whose a log is.
#[derive(Debug, Clone, Copy)]
pub enum Whose<'a> {
    /// Of the site in this folder.
    Of(&'a Path),
    /// Of all of these, by name: PHP writes the errors of every site it serves
    /// in one file, and an entry is of the site whose files it names.
    Shared(&'a [(String, PathBuf)]),
}

impl<'a> Whose<'a> {
    fn of(self, text: &[&str]) -> (Option<&'a str>, &'a Path) {
        match self {
            Self::Of(root) => (None, root),
            Self::Shared(sites) => sites
                .iter()
                .filter(|(_, root)| {
                    let root = root.to_string_lossy();
                    text.iter().any(|t| names(t, &root))
                })
                .max_by_key(|(_, root)| root.as_os_str().len())
                .map_or((None, Path::new("/dev/null")), |(name, root)| {
                    (Some(name.as_str()), root.as_path())
                }),
        }
    }
}

/// Whether `text` names a file in `folder`, and not in another whose name
/// only starts the same.
fn names(text: &str, folder: &str) -> bool {
    text.match_indices(folder).any(|(at, _)| {
        text.get(at + folder.len()..)
            .is_some_and(|rest| rest.starts_with(['/', '\\']))
    })
}

/// One thing a log says.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    /// Where it starts in the file.
    pub offset: u64,
    /// The site it is of, in a log more of them share.
    pub site: Option<String>,
    /// When, in milliseconds since 1970. Some lines do not say it.
    pub at: Option<i64>,
    /// How bad.
    pub level: Level,
    /// Who wrote it: the channel, the part of the application.
    pub channel: String,
    /// What it says, in a line or few.
    pub message: String,
    /// What came with it, as it was written.
    pub context: String,
    /// The error it tells of.
    pub thrown: Option<Thrown>,
    /// How the application got there, last call first.
    pub stack: Vec<Frame>,
}

/// The end of a log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Log {
    /// Its entries, the last first.
    pub entries: Vec<Entry>,
    /// Where the reading began: what is before was left out.
    pub from: u64,
    /// Where the file ended.
    pub to: u64,
}

/// A message longer than this is cut: somebody logged a page.
const MESSAGE: usize = 4_000;
/// And so is what comes with it.
const CONTEXT: usize = 20_000;
/// Steps of a stack trace that are kept.
const STEPS: usize = 60;

/// Who starts an entry, and with what.
struct Head<'a> {
    when: Option<When>,
    level: Level,
    channel: &'a str,
    message: &'a str,
    /// The line is a whole entry, in JSON.
    json: Option<Value>,
}

macro_rules! pattern {
    ($name:ident, $text:expr) => {
        #[allow(clippy::unwrap_used)] // Written here, and tried by the tests.
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($text).unwrap());
    };
}

pattern!(MONOLOG, r"^\[([^\]]{10,40})\] ([\w.\- ]+?)\.([A-Z]+): ?");
pattern!(BRACKET, r"^\[([^\]]{10,40})\] ?(?:\[?([A-Za-z]+)\]?:\s)?");
pattern!(
    FPM,
    r#"^\[([^\]]{10,40})\] WARNING: \[pool [^\]]+\] child (\d+) said into stderr: "(.*?)"?(?:, pipe is closed)?$"#
);
pattern!(PHP_KIND, r"^PHP ([A-Z][A-Za-z ]+?):\s+");
pattern!(
    CODEIGNITER,
    r"^([A-Z]{4,9}) - (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) --> "
);
pattern!(
    DATED,
    r"^\s*(?:\[?([A-Za-z]{3,9})\]?[:\s]\s*)?(?:([\w.:\-/]{2,60})(?:\[\d+\])?: )?"
);
pattern!(
    LOGFMT,
    r#"(?:^|\s)(time|ts|level|lvl|msg|message|err|error)=("(?:[^"\\]|\\.)*"|\S*)"#
);
pattern!(
    OBJECT,
    r"(?s)\[(?:object|previous exception)\] \((?:\[object\] \()?([\w\\@/.:-]+?)\(code: [^)]*\): (.*?) at ([^\s()]+?):(\d+)\)"
);
pattern!(
    PHP_ERROR,
    r"(?s)^(?:Uncaught (?:PHP Exception )?([\w\\]+): )?(.*?) in (\S[^\n]*?)(?: on line |:)(\d+)(?:\s|$)"
);
pattern!(PHP_STEP, r"^#\d+ (.+?)\((\d+)\): (.*)$");
pattern!(
    JS_STEP,
    r"^\s+at (?:(.+?) \()?(?:file://)?([^()]+?):(\d+):\d+\)?$"
);
pattern!(
    JS_ERROR,
    r"^(?:Uncaught )?([A-Z]\w*(?:Error|Exception)|Error)(?: \[\w+\])?: (.*)$"
);
pattern!(PY_STEP, r#"^\s+File "(.+?)", line (\d+), in (.+)$"#);
pattern!(
    PY_ERROR,
    r"^((?:\w+\.)*\w*(?:Error|Exception|Warning|Interrupt)): ?(.*)$"
);
pattern!(RUST_PANIC, r"panicked at (\S+?):(\d+):\d+:?$");
pattern!(GO_STEP, r"^\s+(/\S+\.go):(\d+)(?: \+0x[0-9a-f]+)?$");
pattern!(
    WORD,
    r"(?i)\b(emergency|fatal|critical|panic|panicked|error|warning|warn|deprecated|notice)\b"
);

/// Who starts an entry at this line.
fn head(line: &str) -> Option<Head<'_>> {
    let first = *line.as_bytes().first()?;
    match first {
        b'[' => bracketed(line),
        b'{' => json(line),
        b'0'..=b'9' => dated(line),
        b'A'..=b'Z' => {
            if let Some(found) = CODEIGNITER.captures(line) {
                let level = Level::of(found.get(1)?.as_str())?;
                return Some(Head {
                    when: when::iso(found.get(2)?.as_str()).map(|(w, _)| w),
                    level,
                    channel: "",
                    message: line.get(found.get(0)?.end()..)?,
                    json: None,
                });
            }
            None
        }
        b't' | b'l' => logfmt(line),
        _ => None,
    }
}

/// `[date] channel.LEVEL: message`, and `[date] LEVEL: message` of PHP-FPM and
/// of PHP.
fn bracketed(line: &str) -> Option<Head<'_>> {
    if let Some(found) = MONOLOG.captures(line) {
        let when = when::iso(found.get(1)?.as_str()).map(|(w, _)| w);
        if let (Some(_), Some(level)) = (when, Level::of(found.get(3)?.as_str())) {
            return Some(Head {
                when,
                level,
                channel: found.get(2)?.as_str(),
                message: line.get(found.get(0)?.end()..)?,
                json: None,
            });
        }
    }
    let found = BRACKET.captures(line)?;
    let date = found.get(1)?.as_str();
    let when = when::php(date).or_else(|| when::iso(date).map(|(w, _)| w))?;
    let rest = line.get(found.get(1)?.end() + 1..)?.trim_start();
    if PHP_KIND.is_match(rest) {
        return Some(php_said(Some(when), rest));
    }
    let word = found.get(2).and_then(|m| Level::of(m.as_str()));
    let (level, message) = match word {
        Some(level) => (level, line.get(found.get(0)?.end()..)?),
        None => (guessed(rest), rest),
    };
    Some(Head {
        when: Some(when),
        level,
        channel: "",
        message,
        json: None,
    })
}

/// What PHP writes, without a date of its own.
fn php_said(when: Option<When>, text: &str) -> Head<'_> {
    if let Some(kind) = PHP_KIND.captures(text) {
        let name = kind.get(1).map_or("", |m| m.as_str());
        return Head {
            when,
            level: php_level(name),
            channel: name,
            message: text
                .get(kind.get(0).map_or(0, |m| m.end())..)
                .unwrap_or_default(),
            json: None,
        };
    }
    // `[warning] …` is how Symfony says it there.
    let level = text
        .strip_prefix('[')
        .and_then(|t| t.split_once("] "))
        .and_then(|(word, said)| Some((Level::of(word)?, said)));
    let (level, message) = level.unwrap_or((Level::Info, text));
    Head {
        when,
        level,
        channel: "",
        message,
        json: None,
    }
}

fn php_level(kind: &str) -> Level {
    match kind {
        "Notice" | "Deprecated" | "Strict Standards" => Level::Notice,
        "Warning" | "Core Warning" | "Compile Warning" | "User Warning" => Level::Warning,
        _ => Level::Critical,
    }
}

/// A date, and then a level, a name, or right away what there is to say.
fn dated(line: &str) -> Option<Head<'_>> {
    let (when, end) = when::iso(line)?;
    let rest = line.get(end..)?;
    let found = DATED.captures(rest)?;
    let level = found.get(1).and_then(|m| Level::of(m.as_str()));
    let (level, channel, message) = match level {
        Some(level) => (
            level,
            found.get(2).map_or("", |m| m.as_str()),
            rest.get(found.get(0)?.end()..)?,
        ),
        None => (guessed(rest), "", rest),
    };
    Some(Head {
        when: Some(when),
        level,
        channel,
        message: message.trim_start_matches([' ', '-', ':', '|']),
        json: None,
    })
}

/// `time=… level=… msg=…`, as Go writes it.
fn logfmt(line: &str) -> Option<Head<'_>> {
    let mut head = Head {
        when: None,
        level: Level::Info,
        channel: "",
        message: "",
        json: None,
    };
    let mut known = false;
    for found in LOGFMT.captures_iter(line) {
        let value = found.get(2)?.as_str().trim_matches('"');
        match found.get(1)?.as_str() {
            "time" | "ts" => head.when = when::iso(value).map(|(w, _)| w),
            "level" | "lvl" => {
                head.level = Level::of(value)?;
                known = true;
            }
            "msg" | "message" => head.message = value,
            _ => {}
        }
    }
    (known && !head.message.is_empty()).then_some(head)
}

fn json(line: &str) -> Option<Head<'_>> {
    let all: Value = serde_json::from_str(line).ok()?;
    let word = |keys: &[&str]| keys.iter().find_map(|k| all.get(*k));
    word(&["msg", "message", "event"])?;
    let level = match word(&["level_name", "level", "severity", "lvl"]) {
        Some(Value::String(s)) => Level::of(s),
        Some(Value::Number(n)) => n.as_i64().map(Level::of_number),
        _ => None,
    };
    let when = match word(&["time", "timestamp", "datetime", "ts", "@timestamp", "date"]) {
        Some(Value::String(s)) => when::iso(s).map(|(w, _)| w),
        Some(Value::Number(n)) => n.as_f64().map(|n| When {
            // Seconds or milliseconds: nobody logs from before 1973.
            #[allow(clippy::cast_possible_truncation)]
            ms: if n > 1e11 {
                n as i64
            } else {
                (n * 1000.0) as i64
            },
            zone: Some(0),
        }),
        _ => None,
    };
    Some(Head {
        when,
        level: level.unwrap_or(Level::Info),
        channel: "",
        message: "",
        json: Some(all),
    })
}

/// The level of a line that does not say it.
fn guessed(line: &str) -> Level {
    match WORD.find(line).and_then(|m| Level::of(m.as_str())) {
        // "0 errors" is good news.
        Some(level) => level.min(Level::Error),
        None => Level::Info,
    }
}

fn clip(text: &str, most: usize) -> String {
    let mut end = text.len().min(most);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let cut = text.get(..end).unwrap_or_default();
    if end < text.len() {
        format!("{cut}…")
    } else {
        cut.to_owned()
    }
}

/// Folders of a site that its authors did not write.
const PACKAGES: &[&str] = &[
    "vendor/",
    "node_modules/",
    "wp-includes/",
    "wp-admin/",
    "storage/framework/",
    "var/cache/",
    "bootstrap/cache/",
    "core/lib/",
    "site-packages/",
];

/// A path as it is shown, and whether it is of who works on the site.
fn place(root: &Path, file: &str) -> (String, bool) {
    let file = file.replace("\\\\", "\\").replace("\\/", "/");
    let inside = Path::new(&file)
        .strip_prefix(root)
        .ok()
        .map(|p| p.to_string_lossy().into_owned())
        .or_else(|| {
            (!file.starts_with(['/', '<', '[']) && file.contains('.')).then(|| file.clone())
        });
    match inside {
        Some(short) => {
            let ours = !short.contains(" : eval")
                && !PACKAGES
                    .iter()
                    .any(|p| short.starts_with(p) || short.contains(&format!("/{p}")));
            (short, ours)
        }
        None => (file, false),
    }
}

/// The steps in the lines below an entry, and the error a language writes
/// there instead of in the first line.
fn steps(root: &Path, lines: &[&str]) -> (Vec<Frame>, Option<(String, String)>) {
    let mut stack = Vec::new();
    let mut named = None;
    let mut go_call = "";
    for line in lines {
        let found = if let Some(m) = PHP_STEP.captures(line) {
            m.get(1).zip(m.get(2)).map(|(f, l)| (f, l, m.get(3)))
        } else if let Some(m) = JS_STEP.captures(line) {
            m.get(2).zip(m.get(3)).map(|(f, l)| (f, l, m.get(1)))
        } else if let Some(m) = PY_STEP.captures(line) {
            m.get(1).zip(m.get(2)).map(|(f, l)| (f, l, m.get(3)))
        } else if let Some(m) = GO_STEP.captures(line) {
            m.get(1).zip(m.get(2)).map(|(f, l)| (f, l, None))
        } else {
            if named.is_none() {
                let error = PY_ERROR.captures(line).or_else(|| JS_ERROR.captures(line));
                named = error.and_then(|m| {
                    Some((m.get(1)?.as_str().to_owned(), m.get(2)?.as_str().to_owned()))
                });
            }
            go_call = line.trim();
            continue;
        };
        let Some((file, line, call)) = found else {
            continue;
        };
        if stack.len() >= STEPS {
            break;
        }
        let (file, ours) = place(root, file.as_str());
        let call = call.map_or(go_call, |c| c.as_str());
        stack.push(Frame {
            file,
            line: line.as_str().parse().unwrap_or(0),
            call: clip(&call.replace("\\\\", "\\"), 300),
            ours,
        });
    }
    (stack, named)
}

/// One entry, from its first line and those below it.
fn entry(whose: Whose<'_>, offset: u64, head: &Head<'_>, below: &[&str]) -> Entry {
    let (site, root) = whose.of(&[&[head.message], below].concat());
    let parts;
    let (mut message, mut context) = match &head.json {
        Some(json) => {
            parts = json_parts(json);
            (parts.0.as_str(), parts.1.clone())
        }
        None => (head.message, String::new()),
    };
    // What Monolog adds begins at the last brace or bracket opened in the line.
    if head.json.is_none() && !head.channel.is_empty() {
        if let Some(at) = message.find(" {\"").or_else(|| message.find(" [] []")) {
            let (said, with) = message.split_at(at);
            with.trim().clone_into(&mut context);
            message = said;
        }
    }
    let (mut stack, named) = steps(root, below);
    if let Some(json) = &head.json {
        if let Some(trace) = json_stack(json) {
            let lines: Vec<&str> = trace.lines().collect();
            stack = steps(root, &lines).0;
        }
    }
    let below_text = below.join("\n");
    if !context.is_empty() && !below.is_empty() {
        context.push('\n');
        context.push_str(&below_text);
    }
    let text = if context.is_empty() && below_text.len() < CONTEXT {
        below_text
    } else {
        context
    };
    let thrown = thrown(
        root,
        message,
        &text,
        head.channel,
        &stack,
        named,
        head.level,
    );
    Entry {
        offset,
        site: site.map(str::to_owned),
        at: head.when.map(|w| w.exact().unwrap_or(w.ms)),
        level: head.level,
        channel: head.channel.to_owned(),
        message: clip(message.trim(), MESSAGE),
        context: clip(text.trim_matches(['\n', ' ']), CONTEXT),
        thrown,
        stack,
    }
}

fn json_parts(json: &Value) -> (String, String) {
    let text = |v: &Value| v.as_str().map_or_else(|| v.to_string(), str::to_owned);
    let message = ["msg", "message", "event"]
        .iter()
        .find_map(|k| json.get(*k))
        .map(text)
        .unwrap_or_default();
    (
        message,
        serde_json::to_string_pretty(json).unwrap_or_default(),
    )
}

fn json_stack(json: &Value) -> Option<String> {
    ["err", "error", "exception", "exc_info", "stack"]
        .iter()
        .filter_map(|k| json.get(*k))
        .find_map(|v| {
            v.as_str()
                .or_else(|| v.get("stack").and_then(Value::as_str))
                .map(str::to_owned)
        })
}

/// The error an entry tells of.
#[allow(clippy::too_many_arguments)]
fn thrown(
    root: &Path,
    message: &str,
    context: &str,
    channel: &str,
    stack: &[Frame],
    named: Option<(String, String)>,
    level: Level,
) -> Option<Thrown> {
    let text = |m: Option<regex::Match<'_>>| m.map(|m| m.as_str().to_owned());
    let found = if let Some(m) = OBJECT.captures(context) {
        let class = m.get(1)?.as_str().replace("\\\\", "\\");
        let file = m.get(3)?.as_str();
        // The name of an anonymous class is where it is written.
        let class = class.split('@').next().unwrap_or_default().to_owned();
        Some((class, text(m.get(2))?, Some((file, m.get(4)?.as_str()))))
    } else if let Some(m) = PHP_ERROR
        .captures(message)
        .filter(|m| m.get(1).is_some() || !channel.is_empty() || level >= Level::Warning)
        .filter(|m| m.get(3).is_some_and(|f| f.as_str().contains('.')))
    {
        let class = text(m.get(1)).unwrap_or_else(|| channel.to_owned());
        Some((
            class,
            text(m.get(2))?,
            Some((m.get(3)?.as_str(), m.get(4)?.as_str())),
        ))
    } else if let Some(m) = RUST_PANIC.captures(message) {
        let said = context.lines().next().unwrap_or_default().to_owned();
        Some((
            "panic".to_owned(),
            said,
            Some((m.get(1)?.as_str(), m.get(2)?.as_str())),
        ))
    } else if let Some(m) = JS_ERROR
        .captures(message)
        .or_else(|| PY_ERROR.captures(message))
    {
        Some((text(m.get(1))?, text(m.get(2))?, None))
    } else {
        named
            .filter(|_| !stack.is_empty())
            .map(|(class, said)| (class, said, None))
    };
    let (class, said, at) = match found {
        Some(found) => found,
        // An error without a class is one all the same.
        None if level >= Level::Error => (String::new(), message.to_owned(), None),
        None => return None,
    };
    let at = at.map(|(file, line)| {
        let (file, ours) = place(root, file);
        (file, line.parse().unwrap_or(0), ours)
    });
    let ours = stack.iter().find(|f| f.ours);
    let (file, line) = match (at, ours) {
        (Some((file, line, true)), _) | (Some((file, line, false)), None) => (file, line),
        (_, Some(step)) => (step.file.clone(), step.line),
        (None, None) => stack
            .first()
            .map_or((String::new(), 0), |f| (f.file.clone(), f.line)),
    };
    let said = said.trim().trim_matches('"').replace("\\\\", "\\");
    Some(Thrown {
        class,
        message: clip(&said.replace("\\\"", "\""), MESSAGE),
        file,
        line,
    })
}

/// The entries of `text`, which starts at `from` in its file, the first first.
#[must_use]
pub fn parse(whose: Whose<'_>, text: &str, from: u64, written: Option<i64>) -> Vec<Entry> {
    let mut out: Vec<Entry> = Vec::new();
    let mut zoned = true;
    let mut current: Option<(u64, Head<'_>, Vec<&str>)> = None;
    let mut offset = from;
    let mut child = "";
    // A file where nothing ever starts is one entry a line.
    let dated = text.lines().take(400).any(|l| head(l).is_some());
    for line in text.split_inclusive('\n') {
        let at = offset;
        offset += line.len() as u64;
        let line = line.trim_end_matches(['\n', '\r']);
        if line.trim().is_empty() && current.is_none() {
            continue;
        }
        // Rust says why it panicked in the line after the one that says where.
        let reason = current.as_ref().is_some_and(|(_, head, below)| {
            below.is_empty() && !dated && RUST_PANIC.is_match(head.message)
        });
        // PHP-FPM repeats the date and who spoke on every line of what was said.
        if let Some(said) = FPM.captures(line) {
            let part = |i: usize| said.get(i).map_or("", |m| m.as_str());
            let (date, by, text) = (part(1), part(2), part(3));
            let begins = text.strip_prefix("NOTICE: ").unwrap_or(text);
            match (begins.strip_prefix("PHP message: "), &mut current) {
                (None, Some((_, _, below))) if child == by => below.push(text),
                (message, _) => {
                    if let Some((at, head, below)) = current.take() {
                        out.push(entry(whose, at, &head, &below));
                    }
                    child = by;
                    zoned = false;
                    let when = when::php(date);
                    current = Some((at, php_said(when, message.unwrap_or(text)), Vec::new()));
                }
            }
            continue;
        }
        child = "";
        let starts = head(line).or_else(|| {
            (!dated && !reason && !line.starts_with([' ', '\t', '#'])).then(|| Head {
                when: None,
                level: guessed(line),
                channel: "",
                message: line,
                json: None,
            })
        });
        match starts {
            Some(head) => {
                if let Some((at, head, below)) = current.take() {
                    out.push(entry(whose, at, &head, &below));
                }
                zoned &= head.when.is_none_or(|w| w.zone.is_some());
                current = Some((at, head, Vec::new()));
            }
            None => {
                if let Some((_, _, below)) = &mut current {
                    below.push(line);
                }
            }
        }
    }
    if let Some((at, head, below)) = current.take() {
        out.push(entry(whose, at, &head, &below));
    }
    if let (false, Some(written)) = (zoned, written) {
        if let Some(last) = out.iter().rev().find_map(|e| e.at) {
            let ahead = when::guess(last, written) * 60_000;
            for entry in &mut out {
                entry.at = entry.at.map(|at| at - ahead);
            }
        }
    }
    out
}

/// Reads the last `most` bytes of a log that are before `before`, or before
/// its end.
///
/// # Errors
/// The file could not be read.
pub fn read(whose: Whose<'_>, path: &Path, before: Option<u64>, most: u64) -> std::io::Result<Log> {
    let mut file = std::fs::File::open(path)?;
    let about = file.metadata()?;
    let to = before.unwrap_or(u64::MAX).min(about.len());
    let mut from = to.saturating_sub(most);
    file.seek(SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    file.take(to - from).read_to_end(&mut bytes)?;
    // The first line is half of one, and the lines up to the next entry are of
    // one that started before.
    if from > 0 {
        let start = bytes
            .iter()
            .position(|b| *b == b'\n')
            .map_or(0, |at| at + 1);
        bytes.drain(..start);
        from += start as u64;
    }
    let text = String::from_utf8_lossy(&bytes);
    let written = about
        .modified()
        .ok()
        .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
        .and_then(|at| i64::try_from(at.as_millis()).ok())
        .filter(|_| to == about.len());
    let mut entries = parse(whose, &text, from, written);
    let from = entries.first().map_or(from, |e| e.offset);
    entries.reverse();
    Ok(Log { entries, from, to })
}

#[cfg(test)]
#[path = "logs_tests.rs"]
mod tests;
