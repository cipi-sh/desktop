//! What can be written at a place: what a value has, the classes there are
//! with the `use` they take, the views, the routes, the keys.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;

use crate::ask::like;
use crate::file::{pascal, read, Said};
use crate::lang::{Family, Lang};
use crate::listed::{self, Listed};
use crate::model::{Def, Kind, Seen, Text, Ty, Want, What};
use crate::other::modules::{folder, tidy};
use crate::php::imports::Imports;
use crate::php::known::{CLASSES, FUNCTIONS};
use crate::php::names::{short, space};
use crate::project::{Place, Project};
use crate::solve::{near, Here};
use crate::text::{cut, Lines};

/// What is put where the cursor is, to see what would be there.
const MARK: &str = "cipiHere";
/// A list longer than this is not read by anybody.
const MOST: usize = 120;
/// A model has hundreds of members: they are given once, and then filtered.
const ALL: usize = 1200;

/// A piece of text to put somewhere else.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Also {
    /// The line.
    pub line: usize,
    /// The column.
    pub column: usize,
    /// What is put there.
    pub text: String,
}

/// Something that can be written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Item {
    /// What is looked for while typing.
    pub name: String,
    /// What is put in the file.
    pub put: String,
    /// What it is.
    pub kind: Option<Kind>,
    /// More about it: its first line, its namespace.
    pub says: String,
    /// It is called: its brackets come with it.
    pub call: bool,
    /// It takes something in its brackets.
    pub takes: bool,
    /// What else has to be written: the `use`.
    pub also: Option<Also>,
    /// The higher, the sooner.
    pub rank: i32,
}

impl Item {
    fn new(name: &str, kind: Option<Kind>, rank: i32) -> Self {
        Self {
            name: name.to_owned(),
            put: name.to_owned(),
            kind,
            says: String::new(),
            call: false,
            takes: false,
            also: None,
            rank,
        }
    }
    fn says(mut self, says: &str) -> Self {
        says.clone_into(&mut self.says);
        self
    }
}

/// What can be written, and in place of what.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Offer {
    /// The line.
    pub line: usize,
    /// Where what is replaced begins.
    pub from: usize,
    /// And where it ends.
    pub to: usize,
    /// The choices, the best first.
    pub items: Vec<Item>,
    /// There are no others: typing more only takes some away.
    pub whole: bool,
}

/// The cursor, and what is around it.
struct Spot<'a> {
    text: &'a str,
    /// Where the word begins, and where it ends.
    from: usize,
    to: usize,
    /// What was typed of it.
    typed: &'a str,
    /// The line up to the word.
    line: &'a str,
}

fn is_word(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || !c.is_ascii()
}

/// Where the word around a byte begins and ends.
fn word(text: &str, at: usize, more: &[char]) -> (usize, usize) {
    let is = |c: char| is_word(c) || more.contains(&c);
    let before = cut(text, 0..at);
    let from = before
        .char_indices()
        .rev()
        .take_while(|(_, c)| is(*c))
        .last()
        .map_or(at, |(i, _)| i);
    let after = cut(text, at..text.len());
    let to = at + after.find(|c: char| !is(c)).unwrap_or(after.len());
    (from, to)
}

/// The quote a line is in at its end.
fn quote(line: &str) -> Option<(char, usize)> {
    let mut open: Option<(char, usize)> = None;
    let mut skip = false;
    for (at, c) in line.char_indices() {
        if skip {
            skip = false;
        } else if c == '\\' {
            skip = true;
        } else if let Some((q, _)) = open {
            if c == q {
                open = None;
            }
        } else if matches!(c, '\'' | '"') {
            open = Some((c, at + 1));
        }
    }
    open
}

/// What is missing for a piece of code that is being written to be whole.
fn closing(text: &str, from: usize, to: usize) -> String {
    let rest = cut(text, to..text.len());
    if !rest
        .split('\n')
        .next()
        .unwrap_or_default()
        .trim()
        .is_empty()
    {
        return String::new();
    }
    let before = cut(text, 0..from);
    let start = before.rfind([';', '{', '}']).map_or(0, |n| n + 1);
    let mut open = Vec::new();
    for c in cut(before, start..before.len()).chars() {
        match c {
            '(' => open.push(')'),
            '[' => open.push(']'),
            ')' | ']' => {
                open.pop();
            }
            _ => {}
        }
    }
    open.into_iter().rev().chain([';']).collect()
}

/// Whether a function takes anything, by its first line.
fn takes(says: &str) -> bool {
    let inside = says.split_once('(').map(|(_, rest)| rest.trim_start());
    inside.is_some_and(|rest| !rest.starts_with(')'))
}

fn visibility(def: &Def) -> u8 {
    if def.private || def.says.starts_with("private") || def.says.contains(" private ") {
        2
    } else {
        u8::from(def.says.starts_with("protected") || def.says.contains(" protected "))
    }
}

static BEFORE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r"(?:^|[^\w$>:])(new|extends|implements|instanceof|use|catch|namespace|function|class|interface|trait|enum|const|fn|#\[)[\s(]*(?:[\w\\]+\s*[,|]\s*)*$").ok()
});
static ENV: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"\benv\(\s*['"][A-Z0-9_]*$"#).ok());
static TAG: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"</?(x-|livewire:)([\w.:-]*)$").ok());

const WORDS: &[&str] = &[
    "abstract",
    "array",
    "as",
    "break",
    "case",
    "catch",
    "class",
    "clone",
    "const",
    "continue",
    "declare",
    "default",
    "do",
    "echo",
    "else",
    "elseif",
    "enum",
    "extends",
    "false",
    "final",
    "finally",
    "fn",
    "for",
    "foreach",
    "function",
    "if",
    "implements",
    "include",
    "instanceof",
    "interface",
    "match",
    "namespace",
    "new",
    "null",
    "private",
    "protected",
    "public",
    "readonly",
    "require",
    "return",
    "self",
    "static",
    "switch",
    "throw",
    "trait",
    "true",
    "try",
    "use",
    "void",
    "while",
    "yield",
    "parent",
    "int",
    "string",
    "bool",
    "float",
    "mixed",
];

impl Project {
    /// What can be written at a place. `asked`: with the keys, and not by
    /// typing.
    pub fn complete(
        &mut self,
        path: &str,
        line: usize,
        column: usize,
        asked: bool,
    ) -> Option<Offer> {
        self.refresh();
        let text = self.text(path)?;
        let lines = Lines::new(&text);
        let at = lines.byte(&text, line, column);
        let lang = Lang::of(path)?;
        let start = lines.start(line);
        let (from, to) = word(&text, at, &[]);
        let spot = Spot {
            text: &text,
            from: from.max(start),
            to,
            typed: cut(&text, from.max(start)..at),
            line: cut(&text, start..from.max(start)),
        };
        let (items, from, to, whole) = match lang.family() {
            Family::Php => self.complete_php(path, lang, &spot, at, asked, &lines)?,
            family => self.complete_other(path, family, &spot, asked, &lines)?,
        };
        let mut items = items;
        items.sort_by(|a, b| {
            b.rank
                .cmp(&a.rank)
                .then_with(|| a.name.len().cmp(&b.name.len()))
                .then_with(|| a.name.cmp(&b.name))
        });
        // More than an editor wants to keep: only what is like the word.
        let whole = whole && {
            let few = items.len() <= ALL;
            if !few {
                items.retain(|i| {
                    like(spot.typed, &i.name).is_some_and(|s| s > 60 || spot.typed.is_empty())
                });
            }
            few
        };
        items.truncate(if whole { ALL } else { MOST });
        if items.is_empty() {
            return None;
        }
        let (line, from) = lines.place(&text, from);
        Some(Offer {
            line,
            from,
            to: lines.place(&text, to).1,
            items,
            whole,
        })
    }

    /// The file as it would be with a word where the cursor is, and what that
    /// word is.
    fn probe(
        &self,
        path: &str,
        text: &str,
        from: usize,
        to: usize,
        end: &str,
    ) -> Option<(Said, Seen)> {
        let mut all = String::with_capacity(text.len() + 20);
        all.push_str(cut(text, 0..from));
        all.push_str(MARK);
        all.push_str(end);
        all.push_str(cut(text, to..text.len()));
        let said = self.roomy(|| read(path, &all, true));
        let seen = said
            .seen
            .iter()
            .filter(|s| s.whole.contains(&from) || s.at.contains(&from))
            .filter(|s| s.name.contains(MARK))
            .min_by_key(|s| s.at.len())
            .cloned()?;
        Some((said, seen))
    }

    // ── PHP ─────────────────────────────────────────────────────────────

    #[allow(clippy::type_complexity)]
    fn complete_php(
        &mut self,
        path: &str,
        lang: Lang,
        spot: &Spot<'_>,
        at: usize,
        asked: bool,
        lines: &Lines,
    ) -> Option<(Vec<Item>, usize, usize, bool)> {
        let Spot {
            text,
            from,
            to,
            line,
            ..
        } = *spot;
        let here = Here::new(path, Family::Php);
        let upto = cut(text, from - line.len()..at);
        // `<x-card`, in a view.
        if let Some(found) = TAG
            .as_ref()
            .filter(|_| lang == Lang::Blade)
            .and_then(|t| t.captures(upto))
        {
            let what = if found.get(1).is_some_and(|m| m.as_str() == "x-") {
                Text::Component
            } else {
                Text::Livewire
            };
            let begins = found.get(2).map_or(at, |m| from - line.len() + m.start());
            let (_, ends) = word(text, at, &['.', '-', ':']);
            return Some((
                named(listed::all(self, what), Kind::File),
                begins,
                ends,
                true,
            ));
        }
        if let Some((_, open)) = quote(upto) {
            let begins = from - line.len() + open;
            return self.complete_text(path, text, begins, at, upto);
        }
        // In a comment there is nothing to write, except classes.
        let bare = line.trim_start();
        if (bare.starts_with("//") || bare.starts_with('#') && !bare.starts_with("#[")) && !asked {
            return None;
        }
        if line.ends_with('$') {
            return Some((self.variables(path, lang, spot), from, to, true));
        }
        let member = ["?->", "->", "::$", "::"]
            .iter()
            .find_map(|op| line.trim_end().strip_suffix(op).map(|rest| (*op, rest)));
        if let Some((op, rest)) = member {
            let (_, seen) = self.probe(path, text, from, to, &closing(text, from, to))?;
            let What::Member(of, _) = &seen.what else {
                return None;
            };
            let own = ["$this", "self", "static", "parent"]
                .iter()
                .any(|w| rest.ends_with(w));
            let of = self.solve(of, &here);
            return Some((
                self.members_of(&of, op, own, rest.ends_with("parent"), &here),
                from,
                to,
                true,
            ));
        }
        // A name with what comes before it: `App\Models\Us`.
        let (begins, _) = word(text, at, &['\\']);
        let typed = cut(text, begins..at);
        if typed.starts_with(|c: char| c.is_ascii_digit()) {
            return None;
        }
        let line = cut(line, 0..line.len().saturating_sub(from - begins));
        let after = BEFORE
            .as_ref()
            .and_then(|b| b.captures(line))
            .and_then(|c| c.get(1))
            .map_or("", |m| m.as_str());
        if matches!(
            after,
            "function" | "class" | "interface" | "trait" | "enum" | "const" | "namespace"
        ) {
            return self
                .own_name(path, after)
                .map(|i| (vec![i], begins, to, false));
        }
        if typed.is_empty() && !asked {
            return None;
        }
        let import = after == "use" && !spot.line.starts_with([' ', '\t']);
        let mut items = self.classes_like(path, text, typed, after, import, lines);
        if after.is_empty() && !typed.contains('\\') {
            items.extend(self.functions_like(path, typed));
            items.extend(
                WORDS
                    .iter()
                    .filter(|w| !typed.is_empty() && w.starts_with(typed))
                    .map(|w| Item::new(w, None, 120 + i32::from(typed.len() > 1) * 30)),
            );
        }
        Some((items, begins, to, false))
    }

    /// The name of a class is the one of its file.
    fn own_name(&self, path: &str, after: &str) -> Option<Item> {
        let full = self.composer.name_of(path)?;
        let name = match after {
            "namespace" => space(&full),
            "class" | "interface" | "trait" | "enum" => short(&full),
            _ => return None,
        };
        (!name.is_empty())
            .then(|| Item::new(name, Some(Kind::Class), 200).says("the name its file asks for"))
    }

    #[allow(clippy::type_complexity)]
    fn complete_text(
        &mut self,
        path: &str,
        text: &str,
        from: usize,
        at: usize,
        upto: &str,
    ) -> Option<(Vec<Item>, usize, usize, bool)> {
        let rest = cut(text, at..text.len());
        let to = at
            + rest
                .find(['\'', '"', '\n', ',', ')', ' '])
                .unwrap_or(rest.len());
        if ENV.as_ref().is_some_and(|e| e.is_match(upto)) {
            let items = listed::env(self)
                .iter()
                .map(|n| Item::new(n, Some(Kind::Constant), 0))
                .collect();
            return Some((items, from, to, true));
        }
        // The quotes may have only just been opened.
        let quote = cut(text, from - 1..from);
        let closed = cut(text, to..to + 1) == quote;
        let end = if closed {
            String::new()
        } else {
            format!("{quote}{}", closing(text, from, to))
        };
        let (_, seen) = self.probe(path, text, from, to, &end)?;
        let What::Text(what) = seen.what else {
            return None;
        };
        let kind = match what {
            Text::View | Text::Component | Text::Livewire | Text::Page | Text::Module => Kind::File,
            Text::Route | Text::Config | Text::Translation => Kind::Constant,
        };
        Some((named(listed::all(self, what), kind), from, to, true))
    }

    fn variables(&mut self, path: &str, lang: Lang, spot: &Spot<'_>) -> Vec<Item> {
        let mut out = Vec::new();
        let mut known = HashSet::new();
        if let Some((said, seen)) = self.probe(
            path,
            spot.text,
            spot.from,
            spot.to,
            &closing(spot.text, spot.from, spot.to),
        ) {
            let What::Variable(scope) = &seen.what else {
                return out;
            };
            for each in said
                .seen
                .iter()
                .filter(|s| s.what == What::Variable(scope.clone()))
            {
                let name = each.name.trim_start_matches('$');
                if !name.contains(MARK) && known.insert(name.to_owned()) {
                    // The nearest above is the likeliest.
                    let near = i32::try_from(spot.from.abs_diff(each.at.start) / 40)
                        .unwrap_or(99)
                        .min(60);
                    out.push(Item::new(name, Some(Kind::Variable), 100 - near));
                }
            }
            let inside = said
                .defs
                .iter()
                .any(|d| d.kind == Kind::Method && !d.fixed && d.whole.contains(&spot.from));
            if inside && known.insert("this".into()) {
                out.push(Item::new("this", Some(Kind::Variable), 130));
            }
        }
        if lang == Lang::Blade {
            for name in self.given_names(path) {
                if known.insert(name.clone()) {
                    out.push(
                        Item::new(&name, Some(Kind::Variable), 110).says("given to this view"),
                    );
                }
            }
            for name in ["loop", "slot", "attributes", "errors"] {
                if known.insert(name.into()) {
                    out.push(Item::new(name, Some(Kind::Variable), 20));
                }
            }
        }
        for name in [
            "_GET", "_POST", "_SERVER", "_COOKIE", "_FILES", "_SESSION", "_ENV", "GLOBALS",
        ] {
            out.push(Item::new(name, Some(Kind::Variable), 0));
        }
        out
    }

    /// What a value has, asked with `->` or with `::`.
    fn members_of(&mut self, of: &Ty, op: &str, own: bool, parent: bool, here: &Here) -> Vec<Item> {
        let Ty::Class(class, _) = of else {
            return Vec::new();
        };
        let fixed = op.starts_with("::");
        let model = self.is(class, "Illuminate\\Database\\Eloquent\\Model");
        let facade = self.is(class, "Illuminate\\Support\\Facades\\Facade");
        let mut out: Vec<Item> = Vec::new();
        let mut known: HashSet<(bool, String)> = HashSet::new();
        for (place, far) in self.every(of, here) {
            let Some(def) = self.def(&place).cloned() else {
                continue;
            };
            // What is protected is for who is in the class.
            if visibility(&def) > u8::from(own) && !(own && far == 0) || def.name.is_empty() {
                continue;
            }
            let method = def.kind == Kind::Method;
            let good = match (op, def.kind) {
                ("::$", Kind::Property) => def.fixed,
                ("::$", _) => false,
                ("::", Kind::Method) => def.fixed || own || parent || facade || (model && far >= 9),
                ("::", Kind::Property) => false,
                (_, Kind::Method) => !def.fixed || def.told,
                (_, Kind::Property) => !def.fixed,
                (_, _) => fixed,
            };
            let mut name = def.name.clone();
            let mut says = def.says.clone();
            // `scopeActive` is asked as `active`.
            if model && method && name.starts_with("scope") && name.len() > 5 && !own {
                let bare = name.get(5..).unwrap_or_default();
                let mut letters = bare.chars();
                name = letters
                    .next()
                    .map(|c| c.to_lowercase().chain(letters).collect())
                    .unwrap_or_default();
                says = format!("a scope, {says}");
            } else if !good {
                continue;
            }
            if method && name.starts_with("__") && !(own || parent) {
                continue;
            }
            if !known.insert((method, name.clone())) {
                continue;
            }
            let mut item = Item::new(
                &name,
                Some(def.kind),
                100 - i32::try_from(far).unwrap_or(50) * 6 - i32::from(name.starts_with("__")) * 60,
            )
            .says(&says);
            item.call = method;
            item.takes = method && takes(&def.says);
            out.push(item);
        }
        if op == "::" {
            out.push(Item::new("class", None, 90).says("its full name"));
        } else if !fixed {
            for column in listed::columns(self, class) {
                if known.insert((false, column.name.clone())) {
                    out.push(
                        Item::new(&column.name, Some(Kind::Property), 104)
                            .says(&format!("a column, {}", column.says)),
                    );
                }
            }
            if model {
                // `getFullNameAttribute` is asked as `full_name`.
                let more: Vec<Item> = out
                    .iter()
                    .filter_map(|i| {
                        i.name
                            .strip_prefix("get")?
                            .strip_suffix("Attribute")
                            .filter(|n| !n.is_empty())
                    })
                    .map(|n| {
                        Item::new(&listed::dashed(n, '_'), Some(Kind::Property), 103)
                            .says("made by the model")
                    })
                    .filter(|i| known.insert((false, i.name.clone())))
                    .collect();
                out.extend(more);
            }
        }
        out
    }

    /// The classes with a name like what was typed.
    fn classes_like(
        &mut self,
        path: &str,
        text: &str,
        typed: &str,
        after: &str,
        import: bool,
        lines: &Lines,
    ) -> Vec<Item> {
        let wanted = short(typed);
        let before = space(typed).trim_start_matches('\\').to_lowercase();
        let mut found: Vec<(i32, String, Option<Kind>)> = Vec::new();
        let mut known: HashSet<String> = HashSet::new();
        let fits = |kind: Kind| match after {
            "implements" => kind == Kind::Interface,
            "new" => kind == Kind::Class,
            "extends" => matches!(kind, Kind::Class | Kind::Interface),
            _ => true,
        };
        let inside = |full: &str| {
            before.is_empty()
                || space(full).to_lowercase().ends_with(&before)
                || full.to_lowercase().starts_with(&before)
        };
        for (file, entry) in self.files().filter(|(_, f)| f.family == Family::Php) {
            for def in entry
                .defs
                .iter()
                .filter(|d| d.kind.holds() && !d.at.is_empty() && !d.full.is_empty())
            {
                let Some(score) =
                    like(wanted, &def.name).filter(|_| inside(&def.full) && fits(def.kind))
                else {
                    continue;
                };
                if known.insert(def.full.to_lowercase()) {
                    let ours = if entry.ours {
                        25 + i32::try_from(near(file, path)).unwrap_or(0)
                    } else {
                        4
                    };
                    found.push((score + ours, def.full.clone(), Some(def.kind)));
                }
            }
        }
        for class in CLASSES {
            if let Some(score) =
                like(wanted, class).filter(|_| before.is_empty() && !wanted.is_empty())
            {
                if known.insert(class.to_lowercase()) {
                    found.push((score + 12, (*class).to_owned(), None));
                }
            }
        }
        // All of the packages, once there is something to look for.
        if wanted.len() > 1 || !before.is_empty() {
            for class in self.packages().iter() {
                let name = short(class);
                let Some(score) =
                    like(wanted, name).filter(|s| (*s > 70 || wanted.len() > 3) && inside(class))
                else {
                    continue;
                };
                if known.insert(class.to_lowercase()) {
                    let usual = [
                        "Illuminate\\Support\\Facades\\",
                        "Illuminate\\Http\\",
                        "Illuminate\\Database\\Eloquent\\",
                        "Symfony\\Component\\HttpFoundation\\",
                        "Carbon\\",
                    ];
                    let bonus = match usual.iter().position(|u| class.starts_with(u)) {
                        Some(_) => 8,
                        None => {
                            i32::from(
                                class.starts_with("Illuminate\\")
                                    || class.starts_with("Symfony\\Component\\"),
                            ) * 4
                        }
                    };
                    found.push((score + bonus, class.clone(), None));
                }
            }
        }
        if after == "catch" || after == "new" {
            for (score, full, _) in &mut found {
                *score += i32::from(
                    after == "catch"
                        && (full.ends_with("Exception")
                            || full.ends_with("Error")
                            || full == "Throwable"),
                ) * 40;
            }
        }
        found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.len().cmp(&b.1.len())));
        found.truncate(MOST);
        let imports = Imports::read(text);
        let mine: HashSet<String> = self
            .file(path)
            .map(|f| {
                f.defs
                    .iter()
                    .filter(|d| d.kind.holds())
                    .map(|d| d.name.to_lowercase())
                    .collect()
            })
            .unwrap_or_default();
        let whole = typed.starts_with('\\');
        found
            .into_iter()
            .map(|(rank, full, kind)| {
                let mut item =
                    Item::new(short(&full), kind.or(Some(Kind::Class)), rank).says(space(&full));
                if import {
                    item.put.clone_from(&full);
                } else if whole {
                    item.put = format!("\\{full}");
                } else {
                    let (name, put) =
                        imports.name(text, &full, |n| !mine.contains(&n.to_lowercase()));
                    item.rank += i32::from(put.is_none() && !name.starts_with('\\')) * 30;
                    item.put = name;
                    item.also = put.map(|(at, text_)| {
                        let (line, column) = lines.place(text, at);
                        Also {
                            line,
                            column,
                            text: text_,
                        }
                    });
                }
                if typed.contains('\\') {
                    // It is looked for with all that was typed.
                    item.name = if whole { format!("\\{full}") } else { full };
                }
                item
            })
            .collect()
    }

    fn functions_like(&mut self, path: &str, typed: &str) -> Vec<Item> {
        if typed.is_empty() {
            return Vec::new();
        }
        // The helpers of Laravel are read the first time they are needed.
        self.php("route", |k| k == Kind::Function);
        let mut known = HashSet::new();
        let mut out = Vec::new();
        let mine = self
            .file(path)
            .and_then(|f| {
                f.defs
                    .iter()
                    .find(|d| !d.full.is_empty())
                    .map(|d| space(&d.full).to_owned())
            })
            .unwrap_or_default();
        for entry in self
            .files()
            .map(|(_, f)| f)
            .filter(|f| f.family == Family::Php)
        {
            for def in entry
                .defs
                .iter()
                .filter(|d| d.kind == Kind::Function && d.inside.is_none())
            {
                let near = space(&def.full);
                if !(near.is_empty() || near == mine)
                    || def.name.starts_with("__") && !typed.starts_with("__") && def.name != "__"
                {
                    continue;
                }
                let Some(score) = like(typed, &def.name).filter(|s| *s > 60) else {
                    continue;
                };
                if known.insert(def.name.to_lowercase()) {
                    let mut item = Item::new(
                        &def.name,
                        Some(Kind::Function),
                        score + if entry.ours { 20 } else { 14 },
                    )
                    .says(&def.says);
                    item.call = true;
                    item.takes = takes(&def.says);
                    out.push(item);
                }
            }
        }
        for name in FUNCTIONS {
            if let Some(score) = like(typed, name).filter(|s| *s > 60 && !known.contains(*name)) {
                let mut item = Item::new(name, Some(Kind::Function), score + 10).says("PHP");
                item.call = true;
                item.takes = true;
                out.push(item);
            }
        }
        out
    }

    // ── The other languages ─────────────────────────────────────────────

    #[allow(clippy::type_complexity)]
    fn complete_other(
        &mut self,
        path: &str,
        family: Family,
        spot: &Spot<'_>,
        asked: bool,
        lines: &Lines,
    ) -> Option<(Vec<Item>, usize, usize, bool)> {
        let Spot {
            text,
            from,
            to,
            typed,
            line,
        } = *spot;
        if quote(line).is_some() {
            return None;
        }
        let here = Here::new(path, family);
        let end = if matches!(family, Family::Python | Family::Ruby) {
            String::new()
        } else {
            closing(text, from, to)
        };
        let member = line.ends_with('.') && !line.ends_with("..")
            || line.ends_with("::")
            || line.ends_with("->");
        if member {
            let (_, seen) = self.probe(path, text, from, to, &end)?;
            let What::Member(of, _) = &seen.what else {
                return None;
            };
            let of = self.solve(of, &here);
            let own = ["this", "self", "cls"]
                .iter()
                .any(|w| line.trim_end_matches(['.', ':']).ends_with(w));
            let mut known = HashSet::new();
            let mut out = Vec::new();
            for (place, far) in self.every(&of, &here) {
                let Some(def) = self.def(&place).cloned() else {
                    continue;
                };
                if def.private && !own
                    || def.name.is_empty()
                    || def.name == "constructor"
                    || !known.insert(def.name.clone())
                {
                    continue;
                }
                let call = Want::Method.is(def.kind);
                let mut item = Item::new(
                    &def.name,
                    Some(def.kind),
                    100 - i32::try_from(far).unwrap_or(50),
                )
                .says(&def.says);
                item.call = call;
                item.takes = call
                    && takes(
                        def.says
                            .trim_start_matches("func ")
                            .trim_start_matches(|c| c != '(' && !is_word(c)),
                    );
                out.push(item);
            }
            return (!out.is_empty()).then_some((out, from, to, true));
        }
        if typed.is_empty() && !asked || typed.starts_with(|c: char| c.is_ascii_digit()) {
            return None;
        }
        let mut found: Vec<(i32, Place, Def)> = Vec::new();
        for (file, entry) in self.files().filter(|(_, f)| f.family == family && f.ours) {
            let same = file.as_ref() == path;
            let beside = folder(file) == folder(path);
            for (index, def) in entry.defs.iter().enumerate() {
                let top = def.inside.is_none()
                    && !def.at.is_empty()
                    && !matches!(
                        def.kind,
                        Kind::Method | Kind::Property | Kind::Case | Kind::Module
                    );
                if !top
                    || !(same
                        || family == Family::Js
                        || family == Family::Go && beside
                        || family == Family::Rust)
                {
                    continue;
                }
                let Some(score) = like(typed, &def.name).filter(|s| *s > 60 || typed.len() > 2)
                else {
                    continue;
                };
                let place = Place {
                    path: file.clone(),
                    def: index,
                };
                found.push((
                    score + i32::from(same) * 30 + i32::try_from(near(file, path)).unwrap_or(0),
                    place,
                    def.clone(),
                ));
            }
        }
        found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.path.cmp(&b.1.path)));
        let mut known = HashSet::new();
        let mut out = Vec::new();
        let taken = taken(text);
        for (rank, place, def) in found {
            if out.len() >= MOST {
                break;
            }
            let same = place.path.as_ref() == path;
            let mut item = Item::new(&def.name, Some(def.kind), rank).says(&def.says);
            item.call = def.kind == Kind::Function;
            item.takes = item.call && takes(&def.says);
            if !same && family == Family::Js {
                if taken.contains(&def.name) {
                    continue;
                }
                let Some(other) = self.text(&place.path) else {
                    continue;
                };
                let before = cut(
                    &other,
                    other
                        .get(..def.whole.start)
                        .and_then(|t| t.rfind('\n'))
                        .map_or(0, |n| n + 1)..def.at.start,
                );
                if !before.trim_start().starts_with("export ") {
                    continue;
                }
                let module = self.module_name(path, &place.path, text);
                item.says.clone_from(&module);
                let whole = before.contains(" default ");
                item.also = bring(text, &def.name, &module, whole, lines);
            } else if !same {
                item.says = place.path.to_string();
            }
            if known.insert((item.name.clone(), item.says.clone())) {
                out.push(item);
            }
        }
        if family == Family::Js && typed.starts_with(char::is_uppercase) {
            // A component is called as its file.
            let files: Vec<String> = self
                .files()
                .filter(|(p, _)| p.ends_with(".vue") || p.ends_with(".svelte"))
                .map(|(p, _)| p.to_string())
                .collect();
            for file in files.into_iter().filter(|p| p != path) {
                let name = pascal(
                    file.rsplit('/')
                        .next()
                        .and_then(|n| n.split('.').next())
                        .unwrap_or_default(),
                );
                let Some(score) = like(typed, &name).filter(|_| !taken.contains(&name)) else {
                    continue;
                };
                let module = self.module_name(path, &file, text);
                let mut item = Item::new(&name, Some(Kind::File), score + 10).says(&module);
                item.also = bring(text, &name, &module, true, lines);
                out.push(item);
            }
        }
        for name in taken {
            if let Some(score) = like(typed, &name)
                .filter(|s| *s > 60 && known.insert((name.clone(), String::new())))
            {
                out.push(Item::new(&name, None, score + 30).says("brought in above"));
            }
        }
        Some((out, from, to, false))
    }

    /// How a file is called from another: with the short way, when the file
    /// already uses it.
    fn module_name(&self, from: &str, to: &str, text: &str) -> String {
        let bare = match to.rsplit_once('.') {
            Some((bare, "ts" | "tsx" | "js" | "jsx" | "mts" | "mjs")) => {
                bare.strip_suffix("/index").unwrap_or(bare)
            }
            _ => to,
        };
        for (short, folder_) in self.short_ways() {
            if let Some(rest) = bare.strip_prefix(&folder_) {
                let beside = folder(from) == folder(to);
                if !beside
                    || text.contains(&format!("{short}{}", folder(rest)))
                        && !text.contains("\"./")
                        && !text.contains("'./")
                {
                    return format!("{short}{rest}");
                }
            }
        }
        let here: Vec<&str> = folder(from).split('/').filter(|p| !p.is_empty()).collect();
        let there: Vec<&str> = bare.split('/').collect();
        let same = here.iter().zip(&there).take_while(|(a, b)| a == b).count();
        let up = "../".repeat(here.len() - same);
        format!(
            "{}{}",
            if up.is_empty() { "./" } else { &up },
            there.get(same..).unwrap_or_default().join("/")
        )
    }

    /// `@/` is `resources/js/`: what the settings of the site say.
    fn short_ways(&self) -> Vec<(String, String)> {
        static WAYS: LazyLock<Option<Regex>> =
            LazyLock::new(|| Regex::new(r#""([@~#][^"*]*)/\*"\s*:\s*\[\s*"([^"*]*)/\*""#).ok());
        let mut out = Vec::new();
        for path in ["tsconfig.json", "tsconfig.app.json", "jsconfig.json"] {
            let text = self.text(path).unwrap_or_default();
            for found in WAYS
                .as_ref()
                .into_iter()
                .flat_map(|w| w.captures_iter(&text))
            {
                if let (Some(short), Some(to)) = (found.get(1), found.get(2)) {
                    out.push((
                        format!("{}/", short.as_str()),
                        format!("{}/", tidy(to.as_str())),
                    ));
                }
            }
        }
        if out.is_empty() && self.root.join("artisan").is_file() {
            out.push(("@/".into(), "resources/js/".into()));
        }
        out
    }
}

fn named(all: Vec<Listed>, kind: Kind) -> Vec<Item> {
    all.into_iter()
        .map(|l| Item::new(&l.name, Some(kind), 0).says(&l.says))
        .collect()
}

static IMPORT: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r#"(?m)^[ \t]*import\s+(type\s+)?([^'"]*?)\s+from\s+['"]([^'"]+)['"];?"#).ok()
});

/// The names a file of JavaScript brings in.
fn taken(text: &str) -> HashSet<String> {
    let mut out = HashSet::new();
    for found in IMPORT
        .as_ref()
        .into_iter()
        .flat_map(|i| i.captures_iter(text))
    {
        let names = found.get(2).map_or("", |m| m.as_str());
        for name in names.split([',', '{', '}']) {
            let name = name
                .trim()
                .trim_start_matches("type ")
                .rsplit(" as ")
                .next()
                .unwrap_or_default()
                .trim();
            if !name.is_empty() {
                out.insert(name.to_owned());
            }
        }
    }
    out
}

/// The `import` a name takes.
fn bring(text: &str, name: &str, module: &str, whole: bool, lines: &Lines) -> Option<Also> {
    let put = |at: usize, text_: String| {
        let (line, column) = lines.place(text, at);
        Some(Also {
            line,
            column,
            text: text_,
        })
    };
    let mut last = None;
    let mut mark = '"';
    for found in IMPORT.as_ref()?.captures_iter(text) {
        let all = found.get(0)?;
        mark = if all.as_str().contains('\'') {
            '\''
        } else {
            '"'
        };
        last = Some(all.end());
        // One more from where others are from already.
        if !whole && found.get(1).is_none() && found.get(3).is_some_and(|m| m.as_str() == module) {
            let names = found.get(2)?;
            if let Some(close) = names.as_str().rfind('}') {
                let before = names.as_str().get(..close)?.trim_end();
                let comma = if before.ends_with(['{', ',']) {
                    " "
                } else {
                    ", "
                };
                return put(names.start() + before.len(), format!("{comma}{name}"));
            }
        }
    }
    let end = if text.contains("';") || text.contains("\";") || last.is_none() {
        ";"
    } else {
        ""
    };
    let said = if whole {
        name.to_owned()
    } else {
        format!("{{ {name} }}")
    };
    let statement = format!("import {said} from {mark}{module}{mark}{end}");
    if let Some(at) = last {
        return put(at, format!("\n{statement}"));
    }
    // The first one: in the script of a component, or on the first line.
    match text.find("<script") {
        Some(script) => put(
            script + text.get(script..)?.find('\n')? + 1,
            format!("{statement}\n\n"),
        ),
        None if text.trim_start().starts_with('<') => None,
        None => put(0, format!("{statement}\n\n")),
    }
}
