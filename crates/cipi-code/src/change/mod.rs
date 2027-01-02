//! Changes to the code of a site, everywhere at once. Nothing is written
//! here: a change is a plan, that is looked at before it is done.

mod class;
mod extract;
mod rename;

use std::collections::{BTreeMap, HashSet};
use std::hash::{Hash, Hasher};
use std::ops::Range;

use serde::Serialize;

use crate::ask::at;
use crate::lang::{Family, Lang};
use crate::model::{Kind, What};
use crate::project::Project;
use crate::text::{cut, Lines};

/// A piece of a file, and what goes in its place.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Piece {
    /// Where.
    pub at: Range<usize>,
    /// What is put there.
    pub text: String,
    /// It is known to be part of the change. The others have only the same
    /// name.
    pub sure: bool,
}

/// A change, shown by its line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Shown {
    /// Its number in the plan.
    pub id: usize,
    /// The line, from 1.
    pub line: usize,
    /// The lines as they are.
    pub before: String,
    /// The lines as they will be.
    pub after: String,
    /// Whether it is sure.
    pub sure: bool,
}

/// The changes of a file.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Changed {
    path: String,
    /// What the file was when the plan was made.
    stamp: u64,
    pieces: Vec<(usize, Piece)>,
    shown: Vec<Shown>,
}

/// A file that gets another name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Move {
    /// Where it is.
    pub from: String,
    /// Where it goes.
    pub to: String,
}

/// What a change does.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Plan {
    /// What it is, in words.
    pub title: String,
    files: Vec<Changed>,
    /// The files that move.
    pub moves: Vec<Move>,
    /// What to know before.
    pub notes: Vec<String>,
    /// Where the cursor goes: a byte of the first file.
    pub cursor: Option<(String, usize)>,
}

/// The same, for whoever looks at it.
#[derive(Debug, Clone, Serialize)]
pub struct Preview {
    /// What it is.
    pub title: String,
    /// The files, with their changes.
    pub files: Vec<PreviewFile>,
    /// The files that move.
    pub moves: Vec<Move>,
    /// What to know before.
    pub notes: Vec<String>,
}

/// A file in a preview.
#[derive(Debug, Clone, Serialize)]
pub struct PreviewFile {
    /// The path.
    pub path: String,
    /// Its changes.
    pub changes: Vec<Shown>,
}

/// Why something cannot be done.
pub type No = String;

fn stamp(text: &str) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut hasher);
    hasher.finish()
}

/// The one piece that makes a text another one.
fn between(before: &str, after: &str) -> Option<Piece> {
    if before == after {
        return None;
    }
    let mut from = before
        .bytes()
        .zip(after.bytes())
        .take_while(|(a, b)| a == b)
        .count();
    while !before.is_char_boundary(from) || !after.is_char_boundary(from) {
        from -= 1;
    }
    let most = before.len().min(after.len()) - from;
    let mut end = before
        .bytes()
        .rev()
        .zip(after.bytes().rev())
        .take(most)
        .take_while(|(a, b)| a == b)
        .count();
    while !before.is_char_boundary(before.len() - end) || !after.is_char_boundary(after.len() - end)
    {
        end -= 1;
    }
    Some(Piece {
        at: from..before.len() - end,
        text: cut(after, from..after.len() - end).to_owned(),
        sure: true,
    })
}

impl Plan {
    fn new(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            ..Self::default()
        }
    }

    /// Adds the changes of a file, whose text is `text`.
    fn change(&mut self, path: &str, text: &str, mut pieces: Vec<Piece>) {
        pieces.sort_by_key(|p| (p.at.start, p.at.end));
        pieces.dedup();
        let mut end = 0;
        pieces.retain(|p| {
            let good = p.at.start >= end && cut(text, p.at.clone()) != p.text;
            end = if good { p.at.end } else { end };
            good
        });
        if pieces.is_empty() {
            return;
        }
        let lines = Lines::new(text);
        let next = self.files.iter().map(|f| f.pieces.len()).sum::<usize>();
        let mut shown: Vec<Shown> = Vec::new();
        let mut numbered = Vec::new();
        for (next, piece) in (next..).zip(pieces) {
            let first = lines.place(text, piece.at.start).0;
            let last = lines.place(text, piece.at.end).0;
            let start = lines.start(first);
            let stop = start.max(lines.start(last) + lines.line(text, last).len());
            let after = format!(
                "{}{}{}",
                cut(text, start..piece.at.start),
                piece.text,
                cut(text, piece.at.end..stop)
            );
            shown.push(Shown {
                id: next,
                line: first,
                before: cut(text, start..stop).to_owned(),
                after,
                sure: piece.sure,
            });
            numbered.push((next, piece));
        }
        self.files.push(Changed {
            path: path.to_owned(),
            stamp: stamp(text),
            pieces: numbered,
            shown,
        });
    }

    /// Whether it does nothing.
    pub fn nothing(&self) -> bool {
        self.files.is_empty() && self.moves.is_empty()
    }

    /// The files it changes.
    pub fn paths(&self) -> Vec<String> {
        self.files.iter().map(|f| f.path.clone()).collect()
    }

    /// The file as it will be, without the changes in `skip`. An error when
    /// the file is not what it was.
    pub fn after(&self, path: &str, text: &str, skip: &HashSet<usize>) -> Result<String, No> {
        let Some(file) = self.files.iter().find(|f| f.path == path) else {
            return Ok(text.to_owned());
        };
        if file.stamp != stamp(text) {
            return Err(format!("{path} changed in the meantime. Ask for it again."));
        }
        let mut out = String::with_capacity(text.len() + 64);
        let mut at = 0;
        for (_, piece) in file.pieces.iter().filter(|(id, _)| !skip.contains(id)) {
            out.push_str(cut(text, at..piece.at.start));
            out.push_str(&piece.text);
            at = piece.at.end;
        }
        out.push_str(cut(text, at..text.len()));
        Ok(out)
    }

    /// What it does, to be looked at.
    pub fn preview(&self) -> Preview {
        Preview {
            title: self.title.clone(),
            files: self
                .files
                .iter()
                .map(|f| PreviewFile {
                    path: f.path.clone(),
                    changes: f.shown.clone(),
                })
                .collect(),
            moves: self.moves.clone(),
            notes: self.notes.clone(),
        }
    }
}

/// Something that can be done where the cursor is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Action {
    /// What to ask for.
    pub id: String,
    /// What it is called.
    pub title: String,
    /// What it asks before, if anything: a label, and what to begin with.
    pub asks: Option<(String, String)>,
    /// What it is for: the class to bring in.
    pub with: String,
}

impl Action {
    fn new(id: &str, title: impl Into<String>) -> Self {
        Self {
            id: id.to_owned(),
            title: title.into(),
            asks: None,
            with: String::new(),
        }
    }
    fn asks(mut self, label: &str, value: impl Into<String>) -> Self {
        self.asks = Some((label.to_owned(), value.into()));
        self
    }
    fn with(mut self, with: impl Into<String>) -> Self {
        self.with = with.into();
        self
    }
}

/// A selection: two places, from 1. They are the same when nothing is
/// selected.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Selection {
    /// Where it begins.
    pub from: (usize, usize),
    /// Where it ends.
    pub to: (usize, usize),
}

impl Selection {
    fn bytes(self, text: &str) -> Range<usize> {
        let lines = Lines::new(text);
        lines.byte(text, self.from.0, self.from.1)..lines.byte(text, self.to.0, self.to.1)
    }
}

impl Project {
    /// What can be done at a place, or with what is selected.
    pub fn actions(&mut self, path: &str, selection: Selection) -> Vec<Action> {
        self.refresh();
        let Some((text, lang)) = self.text(path).zip(Lang::of(path)) else {
            return Vec::new();
        };
        let range = selection.bytes(&text);
        let mut out = Vec::new();
        let php = lang == Lang::Php;
        if !range.is_empty() {
            if let Ok(name) = extract::variable_name(&text, lang, &range) {
                out.push(
                    Action::new("extract_variable", "Extract variable")
                        .asks("Name of the variable", name),
                );
            }
            if php && extract::takes_method(&text, &range) {
                out.push(
                    Action::new("extract_method", "Extract method")
                        .asks("Name of the method", "extracted"),
                );
            }
            return out;
        }
        let Some(said) = self.said(path) else {
            return out;
        };
        let seen = at(&said.seen, range.start).cloned();
        if let Some(seen) = &seen {
            let target = self.target(path, seen);
            let first = target.places.first().and_then(|p| self.def(p)).cloned();
            let ours = target
                .places
                .first()
                .and_then(|p| self.file(&p.path))
                .is_some_and(|f| f.ours);
            if target.variable.is_some()
                || ours
                || target.files.iter().any(|f| f.ends_with(".blade.php"))
            {
                let name = match &seen.what {
                    What::Text(_) => seen.name.clone(),
                    _ => first.as_ref().map_or_else(
                        || seen.name.trim_start_matches('$').to_owned(),
                        |d| d.name.clone(),
                    ),
                };
                out.push(Action::new("rename", format!("Rename {name}")).asks("New name", name));
            }
            if target.variable.is_some() && extract::inlines(&text, lang, &said, seen).is_ok() {
                out.push(Action::new(
                    "inline",
                    format!(
                        "Put the value of {} in its place",
                        seen.name.trim_start_matches('$')
                    ),
                ));
            }
            if php {
                if let (true, Some(def)) = (
                    ours,
                    first
                        .as_ref()
                        .filter(|d| d.kind.holds() && !d.full.is_empty()),
                ) {
                    let space = crate::php::names::space(&def.full);
                    out.push(
                        Action::new("move", format!("Move {} to another namespace", def.name))
                            .asks("Namespace", space),
                    );
                }
                if target.nothing_found() {
                    if let What::Class(full) = &seen.what {
                        for class in self.import_choices(full).into_iter().take(8) {
                            out.insert(
                                0,
                                Action::new("import", format!("Import {class}")).with(class),
                            );
                        }
                    }
                }
            }
        }
        if php {
            if let Some((name, missing)) = self.missing(path, range.start) {
                out.push(Action::new(
                    "implement",
                    format!(
                        "Write the {} {} is missing",
                        if missing == 1 {
                            "method".into()
                        } else {
                            format!("{missing} methods")
                        },
                        name
                    ),
                ));
            }
            if crate::php::imports::Imports::read(&text)
                .tidied(&text)
                .is_some()
            {
                out.push(Action::new("tidy", "Put the imports in order"));
            }
        }
        out
    }

    /// The plan of an action. `value` is what was asked, `with` what the
    /// action carries.
    pub fn plan(
        &mut self,
        path: &str,
        selection: Selection,
        id: &str,
        value: &str,
        with: &str,
    ) -> Result<Plan, No> {
        self.refresh();
        let text = self.text(path).ok_or("The file is not there any more.")?;
        let lang = Lang::of(path).ok_or("This language is not one that can be changed.")?;
        let range = selection.bytes(&text);
        let value = value.trim();
        let plan = match id {
            "rename" => self.rename(path, range.start, value),
            "move" => self.move_class(path, range.start, value),
            "extract_variable" => extract::variable(path, &text, lang, &range, value),
            "extract_method" => self.extract_method(path, &text, &range, value),
            "inline" => {
                let said = self.said(path).ok_or("The file is not there any more.")?;
                let seen = at(&said.seen, range.start).ok_or("There is nothing here.")?;
                extract::inline(path, &text, lang, &said, seen)
            }
            "import" => Ok(self.import(path, &text, &range, with)),
            "tidy" => Self::tidy(path, &text),
            "implement" => self.implement(path, &text, range.start),
            _ => Err("This is not something that can be done.".to_owned()),
        }?;
        if plan.nothing() {
            return Err("There is nothing to change.".to_owned());
        }
        Ok(plan)
    }

    fn tidy(path: &str, text: &str) -> Result<Plan, No> {
        let found = crate::php::imports::Imports::read(text).tidied(text);
        let (at, now, gone) = found.ok_or("The imports are in order.")?;
        let mut plan = Plan::new("Put the imports in order");
        if !gone.is_empty() {
            plan.notes
                .push(format!("Not used, so taken away: {}.", gone.join(", ")));
        }
        plan.change(
            path,
            text,
            vec![Piece {
                at,
                text: now,
                sure: true,
            }],
        );
        Ok(plan)
    }
}

/// The pieces of many files, before they are in a plan.
#[derive(Default)]
struct Pieces(BTreeMap<String, Vec<Piece>>);

impl Pieces {
    fn put(&mut self, path: &str, at: Range<usize>, text: impl Into<String>, sure: bool) {
        self.0.entry(path.to_owned()).or_default().push(Piece {
            at,
            text: text.into(),
            sure,
        });
    }
    fn plan(self, project: &Project, plan: &mut Plan) {
        for (path, pieces) in self.0 {
            if let Some(text) = project.text(&path) {
                plan.change(&path, &text, pieces);
            }
        }
    }
}

/// Whether a name can be one in a language.
fn good_name(name: &str, family: Family, kind: Option<Kind>) -> Result<(), No> {
    let mut letters = name.chars();
    let first = letters
        .next()
        .is_some_and(|c| c.is_alphabetic() || c == '_' || (family == Family::Js && c == '$'));
    let rest =
        letters.all(|c| c.is_alphanumeric() || c == '_' || (family == Family::Js && c == '$'));
    if !first || !rest {
        return Err(if name.is_empty() {
            "It needs a name.".to_owned()
        } else {
            format!("“{name}” cannot be a name: letters, digits and _ only, and not a digit first.")
        });
    }
    let taken: &[&str] = match family {
        // A method of PHP can be called anything.
        Family::Php if kind.is_none_or(Kind::holds) => &[
            "abstract",
            "and",
            "array",
            "as",
            "bool",
            "break",
            "callable",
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
            "empty",
            "enum",
            "extends",
            "false",
            "final",
            "finally",
            "float",
            "fn",
            "for",
            "foreach",
            "function",
            "global",
            "goto",
            "if",
            "implements",
            "include",
            "instanceof",
            "int",
            "interface",
            "isset",
            "iterable",
            "list",
            "match",
            "mixed",
            "namespace",
            "never",
            "new",
            "null",
            "object",
            "or",
            "parent",
            "print",
            "private",
            "protected",
            "public",
            "readonly",
            "require",
            "return",
            "self",
            "static",
            "string",
            "switch",
            "throw",
            "trait",
            "true",
            "try",
            "unset",
            "use",
            "var",
            "void",
            "while",
            "xor",
            "yield",
        ],
        Family::Php if kind == Some(Kind::Variable) => &["this"],
        Family::Php => &[],
        Family::Js => &[
            "await",
            "break",
            "case",
            "catch",
            "class",
            "const",
            "continue",
            "debugger",
            "default",
            "delete",
            "do",
            "else",
            "enum",
            "export",
            "extends",
            "false",
            "finally",
            "for",
            "function",
            "if",
            "import",
            "in",
            "instanceof",
            "let",
            "new",
            "null",
            "return",
            "static",
            "super",
            "switch",
            "this",
            "throw",
            "true",
            "try",
            "typeof",
            "var",
            "void",
            "while",
            "with",
            "yield",
        ],
        Family::Rust => &[
            "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum",
            "extern", "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod",
            "move", "mut", "pub", "ref", "return", "self", "Self", "static", "struct", "super",
            "trait", "true", "type", "unsafe", "use", "where", "while",
        ],
        Family::Go => &[
            "break",
            "case",
            "chan",
            "const",
            "continue",
            "default",
            "defer",
            "else",
            "fallthrough",
            "for",
            "func",
            "go",
            "goto",
            "if",
            "import",
            "interface",
            "map",
            "package",
            "range",
            "return",
            "select",
            "struct",
            "switch",
            "type",
            "var",
        ],
        Family::Python => &[
            "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class",
            "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global",
            "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise",
            "return", "try", "while", "with", "yield",
        ],
        _ => &[
            "class", "def", "do", "else", "end", "for", "if", "in", "new", "nil", "null", "return",
            "self", "super", "this", "true", "false", "while",
        ],
    };
    let low = name.to_lowercase();
    let same = if family == Family::Php {
        taken.contains(&low.as_str())
    } else {
        taken.contains(&name)
    };
    if same {
        return Err(format!("“{name}” is a word of the language."));
    }
    Ok(())
}
