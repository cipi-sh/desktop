//! What the comments of PHP say: types PHP has no words for, and members that
//! are nowhere else.

use std::ops::Range;

use super::names::{built_in, Names};
use crate::model::Ty;

/// A line of a comment that begins with `@`.
#[derive(Debug, Clone, PartialEq)]
pub struct Tag<'a> {
    /// Its name, without `@` and what tools put before it: `return`.
    pub name: &'a str,
    /// What follows.
    pub text: &'a str,
    /// Where that is, in the file.
    pub at: usize,
}

/// The tags of a comment that is at `from` in the file.
pub fn tags(comment: &str, from: usize) -> Vec<Tag<'_>> {
    let mut out: Vec<Tag<'_>> = Vec::new();
    let mut at = 0;
    for line in comment.split_inclusive('\n') {
        let body = line.trim_start_matches([' ', '\t', '*', '/']);
        let start = at + line.len() - body.len();
        at += line.len();
        let body = body.trim_end().trim_end_matches("*/").trim_end();
        let Some(tag) = body.strip_prefix('@') else {
            continue;
        };
        let end = tag
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '-'))
            .unwrap_or(tag.len());
        let (name, rest) = tag.split_at(end);
        let text = rest.trim_start();
        out.push(Tag {
            name: name
                .trim_start_matches("phpstan-")
                .trim_start_matches("psalm-")
                .trim_end_matches("-covariant")
                .trim_end_matches("-contravariant")
                .trim_end_matches("-read")
                .trim_end_matches("-write"),
            text,
            at: from + start + 1 + end + rest.len() - text.len(),
        });
    }
    out
}

/// What a comment says in words, before its tags.
pub fn words(comment: &str) -> String {
    let mut out = String::new();
    for line in comment.lines() {
        let line = line.trim_start_matches([' ', '\t', '*', '/']).trim_end();
        let line = line.trim_end_matches("*/").trim_end();
        if line.starts_with('@') {
            break;
        }
        if line.is_empty() {
            if !out.is_empty() {
                break;
            }
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(line);
    }
    out.chars().take(400).collect()
}

/// Reads the type a text begins with, and how long it is.
pub fn read(text: &str, names: &Names, templates: &[String], own: Option<&str>) -> (Ty, usize) {
    let mut reader = Reader {
        text,
        at: 0,
        names,
        templates,
        own,
        depth: 0,
    };
    let ty = reader.union();
    (ty, reader.at)
}

struct Reader<'a> {
    text: &'a str,
    at: usize,
    names: &'a Names,
    templates: &'a [String],
    own: Option<&'a str>,
    depth: usize,
}

impl Reader<'_> {
    fn rest(&self) -> &str {
        self.text.get(self.at..).unwrap_or_default()
    }
    fn next(&self) -> Option<char> {
        self.rest().chars().next()
    }
    fn skip(&mut self) {
        // Inside brackets a type may have spaces; outside, one ends it.
        if self.depth > 0 {
            self.at += self.rest().len() - self.rest().trim_start().len();
        }
    }
    fn takes(&mut self, c: char) -> bool {
        let yes = self.next() == Some(c);
        if yes {
            self.at += c.len_utf8();
        }
        yes
    }

    /// The one of many that says the most: not null, and not a plain value.
    fn union(&mut self) -> Ty {
        let mut found: Vec<Ty> = Vec::new();
        loop {
            self.skip();
            found.push(self.one());
            let before = self.at;
            self.skip();
            if !(self.takes('|') || (self.next() == Some('&') && self.takes('&'))) {
                self.at = before;
                break;
            }
        }
        // `Collection|User[]` is a collection of users.
        let item = found.iter().find_map(|t| match t {
            Ty::List(of) => Some((**of).clone()),
            _ => None,
        });
        let class = found
            .iter()
            .find(|t| !matches!(t, Ty::Unknown | Ty::List(_)));
        match (class, item) {
            (Some(Ty::Class(name, of)), Some(item)) if of.is_empty() => {
                Ty::Class(name.clone(), vec![item])
            }
            (Some(class), _) => class.clone(),
            (None, Some(item)) => Ty::List(Box::new(item)),
            (None, None) => Ty::Unknown,
        }
    }

    fn one(&mut self) -> Ty {
        self.takes('?');
        let mut ty = if self.takes('(') {
            self.depth += 1;
            let ty = self.choice();
            self.depth -= 1;
            ty
        } else {
            self.name()
        };
        while self.rest().starts_with("[]") {
            self.at += 2;
            ty = Ty::List(Box::new(ty));
        }
        ty
    }

    /// What is in round brackets: `(A|B)`, or `($x is null ? A : B)`, of which
    /// the first answer is taken.
    fn choice(&mut self) -> Ty {
        let inside = self.rest();
        let end = closing(inside, '(', ')');
        let body = inside.get(..end).unwrap_or_default();
        let ty = if let Some(q) = body.find('?').filter(|_| body.contains(" is ")) {
            // `find($id)` gives many only when it is asked for many.
            let many = body
                .get(..q)
                .is_some_and(|c| c.to_lowercase().contains("array"));
            let yes = body.get(q + 1..).unwrap_or_default().trim_start();
            let read = |t| read(t, self.names, self.templates, self.own);
            let (ty, length) = read(yes);
            let other = yes.get(length..).unwrap_or_default().trim_start();
            let ty = match other.strip_prefix(':').filter(|_| many) {
                Some(no) => read(no.trim_start()).0,
                None => ty,
            };
            self.at += end;
            ty
        } else {
            let ty = self.union();
            self.skip();
            ty
        };
        self.takes(')');
        ty
    }

    fn name(&mut self) -> Ty {
        if let Some(quote @ ('\'' | '"')) = self.next() {
            self.at += 1;
            self.at += self.rest().find(quote).map_or(0, |n| n + 1);
            return Ty::Unknown;
        }
        let end = self
            .rest()
            .find(|c: char| {
                !(c.is_alphanumeric() || matches!(c, '_' | '\\' | '$' | '-' | '*' | ':' | '.'))
            })
            .unwrap_or(self.rest().len());
        let word = self
            .rest()
            .get(..end)
            .unwrap_or_default()
            .trim_end_matches([':', '.'])
            .to_owned();
        self.at += word.len();
        let of = if self.takes('<') {
            self.depth += 1;
            let mut of = Vec::new();
            loop {
                self.skip();
                of.push(self.union());
                self.skip();
                if !self.takes(',') {
                    break;
                }
            }
            self.takes('>');
            self.depth -= 1;
            of
        } else {
            if self.takes('{') {
                self.at += closing(self.rest(), '{', '}');
                self.takes('}');
            } else if self.next() == Some('(') && word.to_lowercase().ends_with("callable")
                || word.ends_with("Closure") && self.next() == Some('(')
            {
                self.at += 1;
                self.at += closing(self.rest(), '(', ')');
                self.takes(')');
                if self.takes(':') {
                    self.depth += 1;
                    self.skip();
                    self.one();
                    self.depth -= 1;
                }
            }
            Vec::new()
        };
        self.meant(&word, of)
    }

    fn meant(&self, word: &str, mut of: Vec<Ty>) -> Ty {
        let low = word.to_ascii_lowercase();
        match low.as_str() {
            "$this" | "static" if of.is_empty() => return Ty::This,
            "$this" | "static" => return Ty::Class("static".to_owned(), of),
            "self" => return self.own.map_or(Ty::Unknown, Ty::class),
            "class-string" | "value-of" | "key-of" | "interface-string" => return Ty::Unknown,
            "array" | "list" | "iterable" | "non-empty-array" | "non-empty-list" => {
                return of.pop().map_or(Ty::Unknown, |t| Ty::List(Box::new(t)));
            }
            _ => {}
        }
        if self.templates.iter().any(|t| t == word) {
            return Ty::Template(word.to_owned());
        }
        let starts = |c: char| c.is_alphabetic() || c == '_' || c == '\\';
        if !word.starts_with(starts) || word.contains(['-', '$', '*', ':']) || built_in(word) {
            return Ty::Unknown;
        }
        Ty::Class(self.names.class(word), of)
    }
}

/// Where what was opened before `text` is closed.
fn closing(text: &str, open: char, close: char) -> usize {
    let mut depth = 1;
    for (at, c) in text.char_indices() {
        if c == open {
            depth += 1;
        } else if c == close {
            depth -= 1;
            if depth == 0 {
                return at;
            }
        }
    }
    text.len()
}

/// The names of classes in the type a tag begins with: for who looks for
/// every mention of one.
pub fn classes(tag: &Tag<'_>) -> Vec<Range<usize>> {
    let all = matches!(tag.name, "method" | "template");
    let typed = matches!(
        tag.name,
        "param"
            | "return"
            | "var"
            | "throws"
            | "property"
            | "extends"
            | "implements"
            | "mixin"
            | "use"
            | "see"
            | "uses"
            | "template-extends"
            | "template-implements"
    );
    if !(all || typed) {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut depth = 0_i32;
    let mut start: Option<usize> = None;
    for (at, c) in tag.text.char_indices().chain([(tag.text.len(), ' ')]) {
        if c.is_alphanumeric() || matches!(c, '_' | '\\' | '$' | '-') {
            start.get_or_insert(at);
            continue;
        }
        if let Some(from) = start.take() {
            let word = tag.text.get(from..at).unwrap_or_default();
            let named = word.starts_with(|c: char| c.is_uppercase() || c == '\\');
            let called = c == '(' && !word.contains('\\');
            if named && !called && !word.contains(['-', '$']) && !built_in(word) {
                out.push(tag.at + from..tag.at + at);
            }
        }
        match c {
            '<' | '(' | '{' | '[' => depth += 1,
            '>' | ')' | '}' | ']' => depth -= 1,
            // What follows the type is a name and a description.
            ' ' | '\t' if depth <= 0 && !all => break,
            ':' if tag.name == "see" => break,
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::php::names::Brings;

    fn names() -> Names {
        let mut names = Names::of("App");
        names.bring(Brings::Class, "Illuminate\\Support\\Collection", None);
        names
    }
    fn ty(text: &str) -> Ty {
        read(text, &names(), &["TModel".into()], Some("App\\Me")).0
    }
    fn user() -> Ty {
        Ty::class("App\\User")
    }

    #[test]
    fn reads_types() {
        assert_eq!(ty("User|null the one"), user());
        assert_eq!(ty("?\\App\\User $user"), user());
        assert_eq!(ty("null|int"), Ty::Unknown);
        assert_eq!(ty("User[] all"), Ty::List(Box::new(user())));
        assert_eq!(ty("array<int, User>"), Ty::List(Box::new(user())));
        let users = Ty::Class(
            "Illuminate\\Support\\Collection".into(),
            vec![Ty::Unknown, user()],
        );
        assert_eq!(ty("Collection<int, User>"), users);
        assert_eq!(
            ty("Collection|User[]"),
            Ty::Class("Illuminate\\Support\\Collection".into(), vec![user()])
        );
        assert_eq!(ty("TModel|null"), Ty::Template("TModel".into()));
        assert_eq!(ty("$this"), Ty::This);
        assert_eq!(ty("self"), Ty::class("App\\Me"));
        assert_eq!(ty("class-string<User>"), Ty::Unknown);
        assert_eq!(ty("array{a: int, b: User}|User"), user());
        assert_eq!(ty("($key is null ? \\App\\User : mixed)"), user());
        assert_eq!(ty("(User|null)"), user());
        assert_eq!(
            ty("($id is (Arrayable<int, mixed>|array<mixed>) ? Collection<int, User> : User|null)"),
            user()
        );
        assert_eq!(
            ty("static<int, User>"),
            Ty::Class("static".into(), vec![Ty::Unknown, user()])
        );
        assert_eq!(ty("callable(int, User): bool|User"), user());
        let (_, length) = read("array<int, User> $users", &names(), &[], None);
        assert_eq!(length, "array<int, User>".len());
    }

    #[test]
    fn reads_tags_and_words() {
        let comment =
            "/**\n * Finds one.\n * Or none.\n *\n * @param  User  $u\n * @phpstan-return Order */";
        assert_eq!(words(comment), "Finds one. Or none.");
        let tags = tags(comment, 10);
        assert_eq!(
            tags.iter().map(|t| (t.name, t.text)).collect::<Vec<_>>(),
            [("param", "User  $u"), ("return", "Order")]
        );
        assert_eq!(
            tags.first().map(|t| t.at),
            comment.find("User  $u").map(|n| n + 10)
        );
    }

    #[test]
    fn finds_the_classes_of_a_tag() {
        let found = |text: &str| {
            tags(text, 0)
                .iter()
                .flat_map(classes)
                .filter_map(|r| text.get(r).map(str::to_owned))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            found("/** @param Foo|\\A\\Bar<int, Baz> $x The User */"),
            ["Foo", "\\A\\Bar", "Baz"]
        );
        assert_eq!(
            found("/** @method static Foo make(Bar $x, int $y) */"),
            ["Foo", "Bar"]
        );
        assert_eq!(found("/** @see Foo::bar() */"), ["Foo"]);
        assert_eq!(found("/** @author Foo */"), Vec::<String>::new());
    }
}
