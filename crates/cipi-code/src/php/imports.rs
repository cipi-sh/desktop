//! The `use` of a PHP file: what it brings in, and where one more goes.

use std::ops::Range;

use super::names::{join, short, space, Brings};
use super::outline::{each_import, space_of};
use crate::lang::Lang;
use crate::text::cut;
use crate::tree::{children, parse};

/// One thing a file brings in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Clause {
    /// Its full name.
    pub full: String,
    /// What it is called here.
    pub alias: String,
    /// It has another name here.
    pub renamed: bool,
    /// What it is.
    pub what: Brings,
    /// The name and its alias.
    pub at: Range<usize>,
    /// All of the statement.
    pub whole: Range<usize>,
    /// It is in a `{ … }` with others.
    pub group: bool,
}

/// What a file brings in.
#[derive(Debug, Clone, Default)]
pub struct Imports {
    /// Its namespace.
    pub space: String,
    /// In the order they are written.
    pub all: Vec<Clause>,
    /// Where the first one goes when there are none. None: nowhere, as in a view.
    first: Option<usize>,
}

/// A piece of text to put at a byte.
pub type Put = (usize, String);

impl Imports {
    /// Reads the beginning of a file.
    pub fn read(text: &str) -> Self {
        let mut out = Self::default();
        let Some(tree) = parse(&Lang::Php.grammar(), text) else {
            return out;
        };
        let mut nodes = children(tree.root_node());
        if let Some(body) = nodes
            .iter()
            .find(|n| n.kind() == "namespace_definition")
            .and_then(|n| n.child_by_field_name("body"))
        {
            out.space = body.parent().map(|n| space_of(n, text)).unwrap_or_default();
            out.first = Some(body.start_byte() + 1);
            nodes = children(body);
        }
        for node in nodes {
            match node.kind() {
                "php_tag" | "declare_statement" => out.first = Some(node.end_byte()),
                "namespace_definition" => {
                    out.space = space_of(node, text);
                    out.first = Some(node.end_byte());
                }
                "namespace_use_declaration" => {
                    each_import(node, text, |what, full, alias, name, group| {
                        let other = alias.map(|a| cut(text, a.byte_range()).to_owned());
                        let end = alias.map_or(name.end_byte(), |a| a.end_byte());
                        out.all.push(Clause {
                            full: full.to_owned(),
                            renamed: other.is_some(),
                            alias: other.unwrap_or_else(|| short(full).to_owned()),
                            what,
                            at: name.start_byte()..end,
                            whole: node.byte_range(),
                            group,
                        });
                    });
                }
                _ => {}
            }
        }
        out
    }

    fn classes(&self) -> impl Iterator<Item = &Clause> {
        self.all.iter().filter(|c| c.what == Brings::Class)
    }

    /// What a class is called here already, without bringing it in.
    pub fn called(&self, full: &str) -> Option<String> {
        if let Some(clause) = self.classes().find(|c| c.full.eq_ignore_ascii_case(full)) {
            return Some(clause.alias.clone());
        }
        let free = !self
            .classes()
            .any(|c| c.alias.eq_ignore_ascii_case(short(full)));
        (free && space(full).eq_ignore_ascii_case(&self.space)).then(|| short(full).to_owned())
    }

    /// How to write a class here, and the `use` it takes, if it takes one.
    pub fn name(
        &self,
        text: &str,
        full: &str,
        free: impl Fn(&str) -> bool,
    ) -> (String, Option<Put>) {
        if let Some(called) = self.called(full) {
            return (called, None);
        }
        let name = short(full);
        let taken = self.classes().any(|c| c.alias.eq_ignore_ascii_case(name)) || !free(name);
        if taken || self.first.is_none() {
            return (format!("\\{full}"), None);
        }
        (name.to_owned(), self.put(text, full))
    }

    /// Where one more goes: in its place when the others are in order, or
    /// after the last.
    pub fn put(&self, text: &str, full: &str) -> Option<Put> {
        let alone: Vec<&Clause> = self.classes().filter(|c| !c.group).collect();
        let low = full.to_lowercase();
        let ordered = alone.windows(2).all(|w| match w {
            [a, b] => a.full.to_lowercase() <= b.full.to_lowercase(),
            _ => true,
        });
        let next = alone
            .iter()
            .find(|c| ordered && c.full.to_lowercase() > low);
        if let Some(next) = next {
            return Some((next.whole.start, format!("use {full};\n")));
        }
        if let Some(last) = self.classes().last() {
            return Some((last.whole.end, format!("\nuse {full};")));
        }
        let at = self.first?;
        if let Some(any) = self.all.first() {
            return Some((any.whole.start, format!("use {full};\n")));
        }
        // An empty line before, and one after.
        let rest = cut(text, at..text.len());
        let after = if rest.starts_with("\n\n") || rest.trim().is_empty() {
            ""
        } else {
            "\n"
        };
        Some((at, format!("\n\nuse {full};{after}")))
    }

    /// The `use` statements again: in order, each once, without the ones
    /// nobody needs. None when there is nothing to do.
    pub fn tidied(&self, text: &str) -> Option<(Range<usize>, String, Vec<String>)> {
        let (first, last) = (self.all.first()?, self.all.last()?);
        let whole = first.whole.start..last.whole.end;
        // What is between them is left where it is: a comment, a trait.
        let between = self.all.windows(2).any(|w| match w {
            [a, b] => {
                !cut(text, a.whole.end..b.whole.start).trim().is_empty() && a.whole != b.whole
            }
            _ => false,
        });
        if between {
            return None;
        }
        let rest = cut(text, whole.end..text.len());
        let mut kept: Vec<&Clause> = Vec::new();
        let mut gone = Vec::new();
        for clause in &self.all {
            let same = kept.iter().any(|k| {
                k.what == clause.what
                    && k.full.eq_ignore_ascii_case(&clause.full)
                    && k.alias == clause.alias
            });
            if same || !mentioned(rest, &clause.alias) {
                if !same {
                    gone.push(clause.full.clone());
                }
                continue;
            }
            kept.push(clause);
        }
        let order = |c: &Clause| match c.what {
            Brings::Class => 0,
            Brings::Function => 1,
            Brings::Constant => 2,
        };
        kept.sort_by_key(|c| (order(c), c.full.to_lowercase(), c.alias.to_lowercase()));
        let mut out = String::new();
        let mut before = None;
        for clause in kept {
            if before.is_some_and(|b| b != order(clause)) {
                out.push('\n');
            }
            before = Some(order(clause));
            out.push_str(match clause.what {
                Brings::Class => "use ",
                Brings::Function => "use function ",
                Brings::Constant => "use const ",
            });
            out.push_str(&clause.full);
            if clause.renamed {
                out.push_str(" as ");
                out.push_str(&clause.alias);
            }
            out.push_str(";\n");
        }
        let out = out.trim_end().to_owned();
        let mut whole = whole;
        if out.is_empty() {
            // Nothing is left: neither the empty line after it.
            let space = rest.len() - rest.trim_start().len();
            whole.end += space;
        }
        (cut(text, whole.clone()) != out).then_some((whole, out, gone))
    }
}

fn mentioned(text: &str, alias: &str) -> bool {
    let low = text.to_lowercase();
    let found = crate::text::words(&low, &alias.to_lowercase())
        .next()
        .is_some();
    found
}

/// The full name of a class in another namespace.
pub fn moved(space: &str, full: &str) -> String {
    join(space, short(full))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    fn put(text: &str, full: &str) -> String {
        let imports = Imports::read(text);
        let (name, put) = imports.name(text, full, |_| true);
        let mut out = text.to_owned();
        if let Some((at, what)) = put {
            out.insert_str(at, &what);
        }
        format!("{out}|{name}")
    }

    #[test]
    fn puts_a_class_where_it_goes() {
        assert_eq!(
            put(
                "<?php\n\nnamespace App;\n\nuse A\\B;\nuse C\\D;\n\nclass X {}\n",
                "B\\Mid"
            ),
            "<?php\n\nnamespace App;\n\nuse A\\B;\nuse B\\Mid;\nuse C\\D;\n\nclass X {}\n|Mid"
        );
        assert_eq!(
            put(
                "<?php\n\nnamespace App;\n\nuse Z\\B;\nuse C\\D;\n\nclass X {}\n",
                "B\\Mid"
            ),
            "<?php\n\nnamespace App;\n\nuse Z\\B;\nuse C\\D;\nuse B\\Mid;\n\nclass X {}\n|Mid"
        );
        assert_eq!(
            put("<?php\n\nnamespace App;\n\nclass X {}\n", "B\\Mid"),
            "<?php\n\nnamespace App;\n\nuse B\\Mid;\n\nclass X {}\n|Mid"
        );
        assert_eq!(
            put("<?php\n$a = 1;\n", "B\\Mid"),
            "<?php\n\nuse B\\Mid;\n\n$a = 1;\n|Mid"
        );
        // It is there already, it is near, or its name is taken.
        assert_eq!(
            put("<?php\nnamespace App;\nuse A\\B as C;\n", "a\\b"),
            "<?php\nnamespace App;\nuse A\\B as C;\n|C"
        );
        assert_eq!(
            put("<?php\nnamespace App;\n", "App\\User"),
            "<?php\nnamespace App;\n|User"
        );
        assert_eq!(
            put("<?php\nnamespace App;\nuse X\\User;\n", "Y\\User"),
            "<?php\nnamespace App;\nuse X\\User;\n|\\Y\\User"
        );
    }

    #[test]
    fn tidies_what_is_brought_in() {
        let text = "<?php\n\nnamespace App;\n\nuse Z\\Last;\nuse A\\{One, Two as Deux};\nuse function A\\help;\nuse Never\\Used;\nuse Z\\Last;\n\nclass X { /** @var One */ public Last $l; function a() { help(new Deux); } }\n";
        let (at, now, gone) = Imports::read(text).tidied(text).unwrap();
        assert_eq!(
            now,
            "use A\\One;\nuse A\\Two as Deux;\nuse Z\\Last;\n\nuse function A\\help;"
        );
        assert_eq!(gone, ["Never\\Used"]);
        let mut out = text.to_owned();
        out.replace_range(at, &now);
        assert!(Imports::read(&out).tidied(&out).is_none());
    }
}
