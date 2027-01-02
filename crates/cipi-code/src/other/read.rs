//! Reads a file: what it defines and what it mentions, in one go.

use std::collections::HashMap;
use std::ops::Range;

use tree_sitter::Node;

use super::define::{define, Found, Place};
use super::modules::from;
use crate::lang::Family;
use crate::model::{Def, Kind, Parent, Role, Seen, Tie, Ty, Want, What};
use crate::text::{cut, squeezed};
use crate::tree::{child, children, field, text};

/// What a file says.
#[derive(Debug, Default)]
pub struct Read {
    /// What it defines.
    pub defs: Vec<Def>,
    /// What it mentions, in order.
    pub seen: Vec<Seen>,
}

/// Reads the file at `path`, whose tree begins at `root`.
pub fn read(root: Node<'_>, all: &str, path: &str, family: Family) -> Read {
    let mut reader = Reader {
        all,
        path,
        family,
        out: Read::default(),
        scopes: vec![Scope {
            range: 0..all.len(),
            names: HashMap::new(),
        }],
        classes: Vec::new(),
        taken: HashMap::new(),
        inside: 0,
    };
    for each in children(root) {
        reader.import(each);
    }
    for each in children(root) {
        reader.visit(each);
    }
    let mut out = reader.out;
    out.seen.sort_by_key(|s| (s.at.start, s.at.end));
    out.seen.dedup_by(|b, a| a.at == b.at);
    out
}

struct Scope {
    range: Range<usize>,
    names: HashMap<String, Ty>,
}

struct Reader<'a> {
    all: &'a str,
    path: &'a str,
    family: Family,
    out: Read,
    scopes: Vec<Scope>,
    classes: Vec<usize>,
    /// What was brought in: its module, and its name there. `*` is all of it.
    taken: HashMap<String, (String, String)>,
    /// How many functions are around.
    inside: usize,
}

/// Types that are only around others: what they hold is what matters.
const AROUND: &[&str] = &[
    "Option",
    "Result",
    "Box",
    "Rc",
    "Arc",
    "Vec",
    "RefCell",
    "Cell",
    "Mutex",
    "RwLock",
    "Cow",
    "Promise",
    "Array",
    "ReadonlyArray",
    "Ref",
    "ComputedRef",
    "Readonly",
    "Partial",
    "Required",
    "Optional",
    "List",
    "Set",
    "Map",
    "HashMap",
    "BTreeMap",
    "HashSet",
    "BTreeSet",
    "VecDeque",
    "Record",
    "String",
    "ArrayList",
    "Collection",
    "Stream",
    "Iterable",
    "Iterator",
    "Dict",
    "Sequence",
    "Union",
    "Any",
    "string",
    "int",
    "str",
    "bool",
    "float",
    "float64",
    "float32",
    "int64",
    "int32",
    "uint",
    "uint64",
    "uint32",
    "byte",
    "rune",
    "error",
    "any",
    "var",
    "list",
    "dict",
    "tuple",
    "set",
    "Integer",
    "Long",
    "Boolean",
    "Object",
    "Pin",
    "Weak",
    "Annotated",
];

fn own_type(word: &str) -> bool {
    matches!(word, "Self" | "self" | "this")
}

/// Whether what it holds runs somewhere else, with names of its own.
fn opens(family: Family, kind: &str) -> bool {
    let many = matches!(
        kind,
        "list_comprehension"
            | "set_comprehension"
            | "dictionary_comprehension"
            | "generator_expression"
    );
    if matches!(family, Family::Python | Family::Ruby) {
        // There a name lives in its function, wherever it is given a value.
        return runs(kind)
            || many
            || (family == Family::Ruby && matches!(kind, "block" | "do_block"));
    }
    runs(kind)
        || matches!(
            kind,
            "block"
                | "statement_block"
                | "match_arm"
                | "for_expression"
                | "if_expression"
                | "while_expression"
                | "let_chain"
                | "if_statement"
                | "for_statement"
                | "expression_case"
                | "type_case"
                | "type_switch_statement"
                | "for_in_statement"
                | "catch_clause"
                | "enhanced_for_statement"
                | "try_with_resources_statement"
        )
}

fn runs(kind: &str) -> bool {
    matches!(
        kind,
        "function_item"
            | "function_signature_item"
            | "closure_expression"
            | "function_declaration"
            | "method_declaration"
            | "func_literal"
            | "method_elem"
            | "generator_function_declaration"
            | "function_expression"
            | "generator_function"
            | "arrow_function"
            | "method_definition"
            | "function_signature"
            | "method_signature"
            | "abstract_method_signature"
            | "function_definition"
            | "lambda"
            | "method"
            | "singleton_method"
            | "lambda_expression"
            | "constructor_declaration"
    )
}

impl<'a> Reader<'a> {
    fn text(&self, node: Node<'_>) -> &'a str {
        text(node, self.all)
    }

    fn see(&mut self, node: Node<'_>, what: What) {
        self.out.seen.push(Seen {
            at: node.byte_range(),
            whole: node.byte_range(),
            name: self.text(node).to_owned(),
            what,
        });
    }

    fn own(&self) -> Ty {
        let class = self.classes.last().and_then(|c| self.out.defs.get(*c));
        match class {
            // A part of a type knows which module the type is of.
            Some(d) if d.at.is_empty() && d.ty != Ty::Unknown => d.ty.clone(),
            Some(d) => Ty::class(&d.full),
            None => Ty::Unknown,
        }
    }

    // ── What is brought in ──────────────────────────────────────────────

    fn take(&mut self, module: &str, name: &str, local: &str) {
        let module = from(self.path, module, self.family);
        self.taken
            .insert(local.to_owned(), (module, name.to_owned()));
    }

    fn import(&mut self, node: Node<'_>) {
        match (self.family, node.kind()) {
            (Family::Js, "import_statement") => {
                let module = self.quoted(field(node, "source"));
                let Some(clause) = child(node, "import_clause") else {
                    return;
                };
                for each in children(clause) {
                    match each.kind() {
                        "identifier" => self.take(&module, "default", self.text(each)),
                        "namespace_import" => {
                            if let Some(name) = child(each, "identifier") {
                                self.take(&module, "*", self.text(name));
                            }
                        }
                        _ => {
                            for one in children(each) {
                                let Some(name) = field(one, "name") else {
                                    continue;
                                };
                                let local = field(one, "alias").unwrap_or(name);
                                self.take(&module, self.text(name), self.text(local));
                            }
                        }
                    }
                }
            }
            (Family::Python, "import_from_statement") => {
                let module = field(node, "module_name").map_or("", |n| self.text(n));
                let mut cursor = node.walk();
                let names: Vec<_> = node.children_by_field_name("name", &mut cursor).collect();
                for each in names {
                    let name = field(each, "name").unwrap_or(each);
                    let local = field(each, "alias").unwrap_or(name);
                    self.take(module, self.text(name), self.text(local));
                }
            }
            (Family::Python, "import_statement") => {
                for each in children(node) {
                    let name = field(each, "name").unwrap_or(each);
                    let written = self.text(name);
                    let first = written.split('.').next().unwrap_or(written);
                    let local = field(each, "alias").map_or(first, |n| self.text(n));
                    self.take(written, "*", local);
                }
            }
            (Family::Rust, "use_declaration") => {
                if let Some(argument) = field(node, "argument") {
                    self.uses(argument, "");
                }
            }
            (Family::Go, "import_declaration") => {
                let mut specs = children(node);
                if let Some(list) = child(node, "import_spec_list") {
                    specs = children(list);
                }
                for spec in specs {
                    let path = self.quoted(field(spec, "path"));
                    let last = path.rsplit('/').next().unwrap_or_default().to_owned();
                    let local = field(spec, "name").map_or(last, |n| self.text(n).to_owned());
                    self.take(&path, "*", &local);
                }
            }
            (Family::Java, "import_declaration") => {
                if let Some(name) = child(node, "scoped_identifier") {
                    let written = self.text(name);
                    if let Some((module, last)) = written.rsplit_once('.') {
                        self.take(module, last, last);
                    }
                }
            }
            _ => {}
        }
    }

    /// The text inside quotes.
    fn quoted(&self, node: Option<Node<'_>>) -> String {
        let text = node.map_or("", |n| self.text(n));
        text.trim_matches(['"', '\'', '`']).to_owned()
    }

    fn uses(&mut self, node: Node<'_>, before: &str) {
        let join = |name: &str| {
            if before.is_empty() {
                name.to_owned()
            } else {
                format!("{before}::{name}")
            }
        };
        match node.kind() {
            "scoped_use_list" => {
                let path = join(field(node, "path").map_or("", |n| self.text(n)));
                for each in field(node, "list").map(children).unwrap_or_default() {
                    self.uses(each, &path);
                }
            }
            "use_list" => {
                for each in children(node) {
                    self.uses(each, before);
                }
            }
            "use_as_clause" => {
                let path = join(field(node, "path").map_or("", |n| self.text(n)));
                let local = field(node, "alias").map_or("", |n| self.text(n));
                let (module, name) = path.rsplit_once("::").unwrap_or(("", &path));
                self.take(module, name, local);
            }
            "self" => {
                let last = before.rsplit("::").next().unwrap_or(before);
                self.take(before, "*", last);
            }
            "scoped_identifier" | "identifier" => {
                let path = join(self.text(node));
                let (module, name) = path.rsplit_once("::").unwrap_or(("", &path));
                self.take(module, name, name);
            }
            _ => {}
        }
    }

    // ── Names ───────────────────────────────────────────────────────────

    fn home(&self, name: &str) -> Option<usize> {
        self.scopes.iter().rposition(|s| s.names.contains_key(name))
    }

    /// A name by itself, and what it is.
    fn name(&mut self, node: Node<'_>, role: Role) -> Ty {
        let word = self.text(node);
        if own_type(word) {
            return self.own();
        }
        if let Some(scope) = self.home(word).and_then(|h| self.scopes.get(h)) {
            let (range, ty) = (scope.range.clone(), scope.names.get(word).cloned());
            self.see(node, What::Variable(range));
            return ty.unwrap_or_default();
        }
        if let Some((module, name)) = self.taken.get(word).cloned() {
            let ty = if name == "*" {
                Ty::class(format!("{module}#*"))
            } else if name == "default" {
                Ty::class(format!("{module}#{word}"))
            } else {
                Ty::class(format!("{module}#{name}"))
            };
            self.see(node, What::Taken(module, name));
            return ty;
        }
        // There a class asks itself without saying so.
        let bare = matches!(self.family, Family::Ruby | Family::Java)
            && role == Role::Value
            && !self.classes.is_empty()
            && word.starts_with(char::is_lowercase);
        if bare {
            let own = self.own();
            let want = if self.family == Family::Ruby {
                Want::Method
            } else {
                Want::Property
            };
            self.see(node, What::Member(own.clone(), want));
            return Ty::Member(Box::new(own), want, word.to_owned());
        }
        self.see(node, What::Name(role));
        Ty::class(word)
    }

    fn bind(&mut self, node: Node<'_>, ty: Ty) {
        let word = self.text(node).to_owned();
        if word == "_" || word.is_empty() {
            return;
        }
        // Python and Ruby give a new value to a name that is already there.
        let again = matches!(self.family, Family::Python | Family::Ruby);
        let home = if again { self.home(&word) } else { None };
        let home = home.unwrap_or(self.scopes.len().saturating_sub(1));
        if let Some(scope) = self.scopes.get_mut(home) {
            scope.names.insert(word, ty);
            let range = scope.range.clone();
            self.see(node, What::Variable(range));
        }
    }

    /// The names a pattern gives.
    fn pattern(&mut self, node: Node<'_>, ty: Ty) {
        match node.kind() {
            "identifier"
            | "shorthand_property_identifier_pattern"
            | "shorthand_field_identifier" => {
                let word = self.text(node);
                let constant = self.family == Family::Rust && word.starts_with(char::is_uppercase);
                if constant {
                    self.name(node, Role::Value);
                } else {
                    self.bind(node, ty);
                }
            }
            "instance_variable"
            | "global_variable"
            | "constant"
            | "call"
            | "attribute"
            | "member_expression"
            | "selector_expression"
            | "field_expression"
            | "subscript_expression"
            | "index_expression"
            | "subscript"
            | "element_reference"
            | "scoped_identifier" => {
                self.visit(node);
            }
            "tuple_struct_pattern" | "struct_pattern" => {
                let head = field(node, "type");
                if let Some(head) = head {
                    self.visit(head);
                }
                let only = children(node).len() == 2 && node.kind() == "tuple_struct_pattern";
                for each in children(node) {
                    if Some(each) != head {
                        self.pattern(each, if only { ty.clone() } else { Ty::Unknown });
                    }
                }
            }
            "field_pattern" => {
                let inner = field(node, "pattern");
                if let Some(name) = field(node, "name") {
                    if inner.is_some() {
                        self.see(name, What::Member(Ty::Unknown, Want::Property));
                    } else {
                        self.pattern(name, Ty::Unknown);
                    }
                }
                if let Some(inner) = inner {
                    self.pattern(inner, Ty::Unknown);
                }
            }
            "pair_pattern" => {
                if let Some(key) = field(node, "key").filter(|k| k.kind() == "property_identifier")
                {
                    self.see(key, What::Member(Ty::Unknown, Want::Property));
                }
                if let Some(value) = field(node, "value") {
                    self.pattern(value, Ty::Unknown);
                }
            }
            "assignment_pattern" | "object_assignment_pattern" => {
                if let Some(right) = field(node, "right") {
                    self.visit(right);
                }
                if let Some(left) = field(node, "left") {
                    self.pattern(left, ty);
                }
            }
            "mutable_specifier" | "ref" => {}
            kind if kind.ends_with("literal") || kind.ends_with("integer") => {}
            _ => {
                let parts = children(node);
                let only = parts
                    .iter()
                    .filter(|n| n.kind() != "mutable_specifier")
                    .count()
                    == 1;
                for each in parts {
                    self.pattern(each, if only { ty.clone() } else { Ty::Unknown });
                }
            }
        }
    }

    /// The first type worth knowing in an annotation, and a mention of each.
    fn typed(&mut self, node: Node<'_>) -> Ty {
        let mut best = Ty::Unknown;
        self.types(node, &mut best);
        best
    }

    fn types(&mut self, node: Node<'_>, best: &mut Ty) {
        match node.kind() {
            "type_identifier" | "constant" | "identifier" => {
                let word = self.text(node);
                let ty = self.name(node, Role::Type);
                if *best == Ty::Unknown && !AROUND.contains(&word) {
                    *best = ty;
                }
            }
            "qualified_type"
            | "scoped_type_identifier"
            | "nested_type_identifier"
            | "scoped_identifier"
            | "attribute"
            | "scope_resolution" => {
                let ty = self.visit(node);
                if *best == Ty::Unknown {
                    *best = ty;
                }
            }
            "property_signature" | "method_signature" | "string" => {
                self.visit(node);
            }
            "parameter" | "required_parameter" | "optional_parameter" => {
                if let Some(ty) = field(node, "type") {
                    self.types(ty, best);
                }
            }
            "struct_type" | "interface_type" => {
                self.visit(node);
            }
            _ => {
                for each in children(node) {
                    self.types(each, best);
                }
            }
        }
    }

    // ── Definitions ─────────────────────────────────────────────────────

    fn place(&self) -> Place {
        if self.inside > 0 {
            return Place::Inside;
        }
        if self.classes.is_empty() {
            return Place::Top;
        }
        Place::Member
    }

    fn about(&self, node: Node<'_>) -> String {
        if self.family == Family::Python {
            let first = field(node, "body").and_then(|b| b.named_child(0));
            let says = first
                .filter(|n| n.kind() == "expression_statement")
                .and_then(|n| n.named_child(0))
                .filter(|n| n.kind() == "string");
            let says = says.map_or("", |n| self.text(n)).trim_matches(['"', '\'']);
            return says
                .lines()
                .map(str::trim)
                .take_while(|l| !l.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
        }
        let outer = node.parent().filter(|p| {
            matches!(
                p.kind(),
                "export_statement"
                    | "type_declaration"
                    | "lexical_declaration"
                    | "decorated_definition"
            )
        });
        let outer = outer.map(|o| {
            o.parent()
                .filter(|p| p.kind() == "export_statement")
                .unwrap_or(o)
        });
        let mut lines: Vec<String> = Vec::new();
        let mut at = outer.unwrap_or(node).prev_named_sibling();
        let mut next = outer.unwrap_or(node).start_byte();
        while let Some(before) = at {
            let gap = cut(self.all, before.end_byte()..next);
            let comment = before.kind().ends_with("comment");
            if gap.matches('\n').count() > 1 || !(comment || before.kind() == "attribute_item") {
                break;
            }
            if comment {
                let words = self.text(before).lines().map(|l| {
                    l.trim()
                        .trim_start_matches(['/', '*', '#', '!'])
                        .trim_end_matches("*/")
                        .trim()
                        .to_owned()
                });
                let mut words: Vec<_> = words.collect();
                words.append(&mut lines);
                lines = words;
            }
            next = before.start_byte();
            at = before.prev_named_sibling();
        }
        lines
            .into_iter()
            .skip_while(String::is_empty)
            .take_while(|l| !l.is_empty() && !l.starts_with('@'))
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(400)
            .collect()
    }

    fn push(&mut self, node: Node<'_>, found: &Found<'_>, parents: Vec<Parent>, ty: Ty) -> usize {
        let mut def = Def::new(
            self.text(found.name),
            found.kind,
            found.name.byte_range(),
            node.byte_range(),
        );
        let member =
            self.place() == Place::Member && !found.kind.holds() && found.kind != Kind::Module;
        // A method of Go is outside of its type, and says which one it is of.
        def.inside = if member {
            self.classes.last().copied()
        } else {
            None
        };
        let loose = matches!(found.kind, Kind::Method | Kind::Property | Kind::Case) && !member;
        if !member && !loose && self.inside == 0 {
            def.full.clone_from(&def.name);
        }
        def.parents = parents;
        def.open = found.open;
        def.fixed = found.fixed;
        def.ty = ty;
        let end = field(node, "body")
            .map_or(node.end_byte(), |b| b.start_byte())
            .max(found.name.end_byte());
        let head = cut(self.all, node.start_byte()..end);
        // Without a body, its first line says enough.
        let head = if field(node, "body").is_some() {
            head
        } else {
            head.lines().next().unwrap_or(head)
        };
        let head = head.trim_end().trim_end_matches(['{', ';', ':', ',']);
        let go = matches!(node.kind(), "type_spec" | "type_alias");
        def.says = format!("{}{}", if go { "type " } else { "" }, squeezed(head, 300));
        def.about = self.about(node);
        let index = self.out.defs.len();
        self.out.defs.push(def);
        self.see(found.name, What::Def(index));
        index
    }

    /// A part of a type that is written outside of it, for its members.
    fn part(&mut self, name: &str, node: Node<'_>, parents: Vec<Parent>) -> usize {
        let start = node.start_byte();
        let short = name.rsplit('#').next().unwrap_or(name);
        let mut def = Def::new(short, Kind::Struct, start..start, node.byte_range());
        short.clone_into(&mut def.full);
        def.ty = Ty::class(name);
        def.parents = parents;
        self.out.defs.push(def);
        self.out.defs.len() - 1
    }

    fn parent_of(&mut self, node: Node<'_>, tie: Tie) -> Option<Parent> {
        match self.typed(node) {
            Ty::Class(name, _) => Some(Parent {
                name,
                tie,
                of: Vec::new(),
            }),
            _ => None,
        }
    }

    fn defined(&mut self, node: Node<'_>, all: Vec<Found<'_>>) {
        let holds = all
            .iter()
            .find(|f| f.kind.holds() || f.kind == Kind::Module)
            .map(|f| f.kind);
        let runs_here = runs(node.kind());
        if holds.is_some() || runs_here {
            self.scopes.push(Scope {
                range: node.byte_range(),
                names: HashMap::new(),
            });
        }
        if let Some(list) = field(node, "type_parameters") {
            self.parameters_of_type(list);
        }
        let mut receiver = None;
        if let Some(of) = field(node, "receiver") {
            receiver = self.receiver(of, node);
        }
        let mut index = 0;
        let many = all.len() > 1;
        for found in &all {
            let parents = found
                .parents
                .iter()
                .filter_map(|(n, tie)| self.parent_of(*n, *tie))
                .collect();
            let mut ty = match found.typed {
                // What a type is another name of is its parent.
                Some(t) if !found.kind.holds() => self.typed(t),
                _ => Ty::Unknown,
            };
            if ty == Ty::Unknown
                && !many
                && matches!(found.kind, Kind::Constant | Kind::Property)
                && !runs_here
            {
                let value = field(node, "value").or_else(|| field(node, "right"));
                if let Some(value) = value {
                    ty = self.visit(value);
                }
            }
            if found.kind == Kind::Case {
                ty = Ty::This;
            }
            index = self.push(node, found, parents, ty);
        }
        let class = holds.is_some_and(Kind::holds);
        let around = self.inside;
        if class {
            self.classes.push(index);
            self.inside = 0;
        } else if runs_here {
            self.inside += 1;
        }
        let skip: Vec<_> = all
            .iter()
            .flat_map(|f| {
                f.parents
                    .iter()
                    .map(|(n, _)| *n)
                    .chain([f.name])
                    .chain(f.typed)
            })
            .collect();
        let valued = all
            .iter()
            .any(|f| matches!(f.kind, Kind::Constant | Kind::Property))
            && !many;
        for each in children(node) {
            let value = Some(each) == field(node, "value") || Some(each) == field(node, "right");
            let seen = Some(each) == field(node, "type_parameters")
                || Some(each) == field(node, "receiver")
                || skip.contains(&each)
                || (valued && value && !runs_here && self.typed_of(&all, index));
            if seen {
                continue;
            }
            if self.family == Family::Java && each.kind() == "variable_declarator" {
                self.rest(each, &["name"]);
            } else {
                self.visit(each);
            }
        }
        if class {
            self.classes.pop();
        }
        self.inside = around;
        if receiver.is_some() {
            self.classes.pop();
        }
        if holds.is_some() || runs_here {
            self.scopes.pop();
        }
    }

    /// Whether the value was read already, to know the type.
    fn typed_of(&self, all: &[Found<'_>], index: usize) -> bool {
        let said = all.iter().any(|f| f.typed.is_some());
        let ty = self.out.defs.get(index).map(|d| &d.ty);
        // With an annotation that says nothing the value was read too.
        !said || ty.is_some_and(|t| !matches!(t, Ty::Class(..)))
    }

    /// The type a method of Go is of: it becomes one of its members.
    fn receiver(&mut self, of: Node<'_>, node: Node<'_>) -> Option<usize> {
        let parameter = children(of).into_iter().next()?;
        let ty = self.typed(field(parameter, "type")?);
        if let Some(name) = field(parameter, "name") {
            self.bind(name, ty.clone());
        }
        let Ty::Class(name, _) = ty else { return None };
        let part = self.part(&name, node, Vec::new());
        self.classes.push(part);
        Some(part)
    }

    fn parameters_of_type(&mut self, list: Node<'_>) {
        for each in children(list) {
            let name = field(each, "name").or_else(|| child(each, "type_identifier"));
            if let Some(name) = name.filter(|n| n.kind().ends_with("identifier")) {
                self.bind(name, Ty::Unknown);
            }
            for part in children(each) {
                if Some(part) != name {
                    self.typed(part);
                }
            }
        }
    }

    // ── Everything else ─────────────────────────────────────────────────

    fn all(&mut self, node: Node<'_>) {
        for each in children(node) {
            self.visit(each);
        }
    }

    /// `of.name`, and what it is.
    fn member(&mut self, of: Option<Node<'_>>, name: Option<Node<'_>>, called: bool) -> Ty {
        let of = of.map_or(Ty::Unknown, |n| self.visit(n));
        let Some(name) = name else { return Ty::Unknown };
        let word = self.text(name).to_owned();
        // `model.Order`, where `model` is a module.
        if let Ty::Class(module, _) = &of {
            if let Some(module) = module.strip_suffix("#*") {
                self.see(name, What::Taken(module.to_owned(), word.clone()));
                return Ty::class(format!("{module}#{word}"));
            }
        }
        let want = if called { Want::Method } else { Want::Property };
        self.see(name, What::Member(of.clone(), want));
        if self.family == Family::Ruby && word == "new" {
            return of;
        }
        if of == Ty::Unknown || deep(&of) > 40 {
            return Ty::Unknown;
        }
        Ty::Member(Box::new(of), want, word)
    }

    fn called(node: Node<'_>) -> bool {
        node.parent().is_some_and(|p| {
            matches!(p.kind(), "call_expression" | "call" | "generic_function")
                && p.child_by_field_name("function") == Some(node)
        })
    }

    fn parameter(&mut self, node: Node<'_>) {
        let ty = field(node, "type").map_or(Ty::Unknown, |t| self.typed(t));
        for name in ["value", "default_value"] {
            if let Some(default) = field(node, name) {
                self.visit(default);
            }
        }
        let mut cursor = node.walk();
        let mut names: Vec<_> = node.children_by_field_name("name", &mut cursor).collect();
        names.extend(field(node, "pattern"));
        if names.is_empty() {
            let all = children(node).into_iter();
            names.extend(all.filter(|n| {
                matches!(
                    n.kind(),
                    "identifier" | "list_splat_pattern" | "dictionary_splat_pattern"
                )
            }));
        }
        for name in names {
            self.pattern(name, ty.clone());
        }
    }

    #[allow(clippy::too_many_lines)]
    fn visit(&mut self, node: Node<'_>) -> Ty {
        let kind = node.kind();
        let found = define(self.family, node, self.place());
        if !found.is_empty() {
            self.defined(node, found);
            return Ty::Unknown;
        }
        if opens(self.family, kind) {
            self.scopes.push(Scope {
                range: node.byte_range(),
                names: HashMap::new(),
            });
            self.inside += usize::from(runs(kind));
            self.opened(node);
            self.inside -= usize::from(runs(kind));
            self.scopes.pop();
            return Ty::Unknown;
        }
        match kind {
            "comment"
            | "line_comment"
            | "block_comment"
            | "string_content"
            | "string_fragment"
            | "statement_identifier"
            | "label"
            | "lifetime"
            | "package_clause"
            | "package_declaration" => {}
            "identifier" | "constant" | "shorthand_property_identifier" => {
                return self.name(node, Role::Value);
            }
            "type_identifier" => return self.name(node, Role::Type),
            "self" | "this" | "super" => return self.own(),
            "field_identifier"
            | "property_identifier"
            | "private_property_identifier"
            | "package_identifier" => {
                self.see(node, What::Member(Ty::Unknown, Want::Property));
            }
            "instance_variable" => {
                let home = self.classes.first().and_then(|c| self.out.defs.get(*c));
                let range = home.map_or(0..self.all.len(), |d| d.whole.clone());
                self.see(node, What::Variable(range));
            }
            "import_statement"
            | "import_from_statement"
            | "use_declaration"
            | "import_declaration" => {
                self.imported(node);
            }
            "export_statement" => {
                if field(node, "source").is_some() {
                    self.imported(node);
                } else {
                    self.all(node);
                }
            }
            "impl_item" => self.implements(node),
            // ── Of something ────────────────────────────────────────────
            "field_expression" if self.family == Family::Rust => {
                let called = Self::called(node);
                return self.member(field(node, "value"), field(node, "field"), called);
            }
            "scoped_identifier" | "scoped_type_identifier" => {
                let called = Self::called(node)
                    || self
                        .text(node)
                        .split("::")
                        .last()
                        .is_some_and(|w| w.starts_with(char::is_lowercase));
                let path = field(node, "path").or_else(|| field(node, "scope"));
                return self.scoped(path, field(node, "name"), called);
            }
            "selector_expression" => {
                let called = Self::called(node);
                return self.member(field(node, "operand"), field(node, "field"), called);
            }
            "qualified_type" => {
                let package = field(node, "package");
                let of = package.map_or(Ty::Unknown, |n| self.name(n, Role::Value));
                return self.within(of, field(node, "name"));
            }
            "member_expression" | "attribute" if field(node, "object").is_some() => {
                let called = Self::called(node);
                let name = field(node, "property").or_else(|| field(node, "attribute"));
                // What Python gives to `self` is a property of the class.
                self.given(node, name);
                return self.member(field(node, "object"), name, called);
            }
            "field_access" => {
                return self.member(field(node, "object"), field(node, "field"), false)
            }
            "scope_resolution" => {
                let of = field(node, "scope").map_or(Ty::Unknown, |n| self.visit(n));
                if let Some(name) = field(node, "name") {
                    self.see(name, What::Name(Role::Value));
                    return Ty::class(self.text(name));
                }
                return of;
            }
            "method_invocation" => {
                let ty = if let Some(object) = field(node, "object") {
                    self.member(Some(object), field(node, "name"), true)
                } else {
                    let own = self.own();
                    if let Some(name) = field(node, "name") {
                        self.see(name, What::Member(own.clone(), Want::Method));
                        Ty::Member(Box::new(own), Want::Method, self.text(name).to_owned())
                    } else {
                        Ty::Unknown
                    }
                };
                self.rest(node, &["object", "name"]);
                return ty;
            }
            "call" if self.family == Family::Ruby => return self.ruby_call(node),
            // ── Values ──────────────────────────────────────────────────
            "call_expression" | "call" => {
                let function = field(node, "function");
                let ty = function.map_or(Ty::Unknown, |f| self.visit(f));
                self.rest(node, &["function"]);
                return match ty {
                    // A class that is called gives one of it; a function, what it says.
                    Ty::Class(name, of) => {
                        let last = name.rsplit('#').next().unwrap_or(&name);
                        if last.starts_with(char::is_uppercase) && self.family == Family::Python {
                            Ty::Class(name, of)
                        } else {
                            Ty::Function(vec![name])
                        }
                    }
                    ty => ty,
                };
            }
            "new_expression" | "object_creation_expression" => {
                let class = field(node, "constructor").or_else(|| field(node, "type"));
                let ty = class.map_or(Ty::Unknown, |n| self.typed(n));
                self.rest(node, &["constructor", "type"]);
                return ty;
            }
            "struct_expression" => {
                let ty = field(node, "name").map_or(Ty::Unknown, |n| self.visit(n));
                for each in field(node, "body").map(children).unwrap_or_default() {
                    if let Some(name) = field(each, "field") {
                        self.see(name, What::Member(ty.clone(), Want::Property));
                    }
                    self.rest(each, &["field"]);
                }
                return ty;
            }
            "composite_literal" => {
                let ty = field(node, "type").map_or(Ty::Unknown, |n| self.typed(n));
                for each in field(node, "body").map(children).unwrap_or_default() {
                    let key = field(each, "key").and_then(|k| child(k, "identifier"));
                    if let Some(key) = key {
                        self.see(key, What::Member(ty.clone(), Want::Property));
                        self.rest(each, &["key"]);
                    } else {
                        self.visit(each);
                    }
                }
                return ty;
            }
            "parenthesized_expression"
            | "await_expression"
            | "try_expression"
            | "await"
            | "reference_expression"
            | "unary_expression"
            | "generic_function"
            | "non_null_expression"
            | "expression_list"
            | "satisfies_expression"
            | "expression_statement"
            | "index_expression" => {
                let mut ty = Ty::Unknown;
                for (index, each) in children(node).into_iter().enumerate() {
                    let found = self.visit(each);
                    if index == 0 {
                        ty = found;
                    }
                }
                return ty;
            }
            "as_expression"
            | "type_cast_expression"
            | "type_assertion_expression"
            | "cast_expression" => {
                let mut ty = Ty::Unknown;
                for each in children(node) {
                    ty = if Some(each) == field(node, "type") || each.kind().contains("type") {
                        self.typed(each)
                    } else {
                        self.visit(each)
                    };
                }
                return ty;
            }
            // ── Variables ───────────────────────────────────────────────
            "let_declaration" | "let_condition" | "variable_declarator" => {
                let ty = field(node, "type").map_or(Ty::Unknown, |t| self.typed(t));
                let value = field(node, "value").map_or(Ty::Unknown, |v| self.visit(v));
                if let Some(other) = field(node, "alternative") {
                    self.visit(other);
                }
                let name = field(node, "pattern").or_else(|| field(node, "name"));
                if let Some(name) = name {
                    self.pattern(name, ty.or(|| value));
                }
            }
            "local_variable_declaration" => {
                let ty = field(node, "type").map_or(Ty::Unknown, |t| self.typed(t));
                for each in children(node)
                    .into_iter()
                    .filter(|n| n.kind() == "variable_declarator")
                {
                    let value = field(each, "value").map_or(Ty::Unknown, |v| self.visit(v));
                    if let Some(name) = field(each, "name") {
                        self.pattern(name, ty.clone().or(|| value));
                    }
                }
            }
            "short_var_declaration" | "range_clause" | "var_spec" | "const_spec" => {
                let right = field(node, "right").or_else(|| field(node, "value"));
                let value = right.map_or(Ty::Unknown, |v| self.visit(v));
                let ty = field(node, "type")
                    .map_or(Ty::Unknown, |t| self.typed(t))
                    .or(|| value);
                let left = field(node, "left").map(children);
                let names = left.unwrap_or_else(|| {
                    children(node)
                        .into_iter()
                        .filter(|n| n.kind() == "identifier")
                        .collect()
                });
                // `value, err := …` and `index, value := range …`.
                let main = usize::from(kind == "range_clause" && names.len() > 1);
                for (index, name) in names.into_iter().enumerate() {
                    self.pattern(
                        name,
                        if index == main {
                            ty.clone()
                        } else {
                            Ty::Unknown
                        },
                    );
                }
            }
            "assignment" | "for_in_clause" | "operator_assignment" => {
                let ty = field(node, "type").map_or(Ty::Unknown, |t| self.typed(t));
                let value = field(node, "right").map_or(Ty::Unknown, |v| self.visit(v));
                if let Some(left) = field(node, "left") {
                    self.pattern(left, ty.or(|| value));
                }
            }
            // Only Python's comes here: in the others it opens a scope.
            "for_statement" | "for" => {
                let value = field(node, "right").or_else(|| field(node, "value"));
                let ty = value.map_or(Ty::Unknown, |v| self.visit(v));
                if let Some(left) = field(node, "left").or_else(|| field(node, "pattern")) {
                    self.pattern(left, ty);
                }
                self.rest(node, &["left", "right", "pattern", "value"]);
            }
            "as_pattern" => {
                let parts = children(node);
                let ty = parts.first().map_or(Ty::Unknown, |n| self.visit(*n));
                if let Some(alias) = field(node, "alias") {
                    self.pattern(alias, ty);
                }
            }
            "parameters"
            | "formal_parameters"
            | "parameter_list"
            | "closure_parameters"
            | "lambda_parameters"
            | "method_parameters"
            | "block_parameters"
            | "inferred_parameters" => {
                for (index, each) in children(node).into_iter().enumerate() {
                    self.one_parameter(each, index);
                }
            }
            // ── Words that are not names ────────────────────────────────
            "pair" | "keyword_argument" | "jsx_attribute" => {
                let parts = children(node);
                for each in parts.iter().skip(1) {
                    self.visit(*each);
                }
                if let Some(first) = parts
                    .first()
                    .filter(|n| kind == "pair" && !n.kind().ends_with("identifier"))
                {
                    self.visit(*first);
                }
            }
            "jsx_opening_element" | "jsx_closing_element" | "jsx_self_closing_element" => {
                let name = field(node, "name");
                if let Some(name) = name {
                    if name.kind() != "identifier"
                        || self.text(name).starts_with(char::is_uppercase)
                    {
                        self.visit(name);
                    }
                }
                self.rest(node, &["name"]);
            }
            "macro_invocation" => {
                if let Some(name) = field(node, "macro") {
                    self.visit(name);
                }
                self.rest(node, &["macro"]);
            }
            "token_tree" => self.tokens(node),
            "type_annotation" | "type_arguments" | "generic_type" | "reference_type"
            | "pointer_type" | "array_type" | "slice_type" | "map_type" | "union_type" | "type"
            | "where_clause" | "trait_bounds" | "tuple_type" | "function_type" | "catch_type"
            | "throws" => {
                return self.typed(node);
            }
            "marker_annotation" | "annotation" => {
                if let Some(name) = field(node, "name") {
                    self.name(name, Role::Type);
                }
                self.rest(node, &["name"]);
            }
            "global_statement" | "nonlocal_statement" => {}
            _ => self.all(node),
        }
        Ty::Unknown
    }

    fn rest(&mut self, node: Node<'_>, done: &[&str]) {
        let done: Vec<_> = done.iter().filter_map(|n| field(node, n)).collect();
        for each in children(node) {
            if !done.contains(&each) {
                self.visit(each);
            }
        }
    }

    fn one_parameter(&mut self, node: Node<'_>, index: usize) {
        if self.family == Family::Java {
            let found = define(self.family, node, Place::Member);
            if !found.is_empty() {
                self.defined(node, found);
                return;
            }
        }
        match node.kind() {
            "self_parameter" | "comment" | "line_comment" => {}
            "identifier" => {
                // The first one of a method of Python is the object itself.
                let me = self.family == Family::Python
                    && index == 0
                    && matches!(self.text(node), "self" | "cls");
                let ty = if me { self.own() } else { Ty::Unknown };
                if me {
                    let word = self.text(node).to_owned();
                    if let Some(scope) = self.scopes.last_mut() {
                        scope.names.insert(word, ty);
                    }
                } else {
                    self.pattern(node, ty);
                }
            }
            "required_parameter" | "optional_parameter" => {
                // The one a constructor declares is a property: one name.
                let declared = define(self.family, node, Place::Member);
                if let (Some(found), Some(class)) = (declared.first(), self.classes.last().copied())
                {
                    let ty = found.typed.map_or(Ty::Unknown, |t| self.typed(t));
                    let inside = std::mem::take(&mut self.inside);
                    let at = self.push(node, found, Vec::new(), ty.clone());
                    self.inside = inside;
                    if let Some(def) = self.out.defs.get_mut(at) {
                        def.inside = Some(class);
                    }
                    let word = self.text(found.name).to_owned();
                    if let Some(scope) = self.scopes.last_mut() {
                        scope.names.insert(word, ty);
                    }
                } else {
                    self.parameter(node);
                }
            }
            kind if kind.ends_with("parameter")
                || kind == "parameter_declaration"
                || kind == "parameter" =>
            {
                self.parameter(node);
            }
            _ => self.pattern(node, Ty::Unknown),
        }
    }

    fn opened(&mut self, node: Node<'_>) {
        let kind = node.kind();
        if let Some(list) = field(node, "type_parameters") {
            self.parameters_of_type(list);
        }
        match kind {
            "arrow_function" => {
                if let Some(one) = field(node, "parameter") {
                    self.pattern(one, Ty::Unknown);
                }
                self.rest(node, &["parameter"]);
            }
            "lambda_expression" => {
                if let Some(given) = field(node, "parameters") {
                    if given.kind() == "identifier" {
                        self.pattern(given, Ty::Unknown);
                    } else {
                        self.visit(given);
                    }
                }
                self.rest(node, &["parameters"]);
            }
            "match_arm"
            | "catch_clause"
            | "for_expression"
            | "for_in_statement"
            | "enhanced_for_statement" => {
                let value = field(node, "right")
                    .or_else(|| field(node, "value"))
                    .filter(|_| kind.contains("for_") || kind.starts_with("for"));
                let mut ty = value.map_or(Ty::Unknown, |v| self.visit(v));
                if let Some(said) = field(node, "type") {
                    ty = self.typed(said);
                }
                let names = ["pattern", "left", "parameter", "name"];
                for name in names.iter().filter_map(|n| field(node, n)) {
                    // `for (x of xs)` can give a value to one that is there.
                    self.pattern(name, ty.clone());
                }
                let each = child(node, "catch_formal_parameter");
                if let Some(each) = each {
                    let ty = child(each, "catch_type").map_or(Ty::Unknown, |t| self.typed(t));
                    if let Some(name) = field(each, "name") {
                        self.pattern(name, ty);
                    }
                }
                for part in children(node) {
                    let seen = value == Some(part)
                        || each == Some(part)
                        || Some(part) == field(node, "type")
                        || names.iter().any(|n| field(node, n) == Some(part));
                    if !seen {
                        self.visit(part);
                    }
                }
            }
            "type_switch_statement" => {
                let value = field(node, "value").map_or(Ty::Unknown, |v| self.visit(v));
                let alias = field(node, "alias").map(children).unwrap_or_default();
                for name in &alias {
                    self.pattern(*name, value.clone());
                }
                let word = alias.first().map(|n| self.text(*n).to_owned());
                for case in children(node) {
                    if case.kind() != "type_case" {
                        continue;
                    }
                    let ty = field(case, "type").map_or(Ty::Unknown, |t| self.typed(t));
                    if let (Some(word), Some(scope)) = (&word, self.scopes.last_mut()) {
                        scope.names.insert(word.clone(), ty);
                    }
                    self.rest(case, &["type"]);
                }
            }
            kind if kind.ends_with("comprehension") || kind == "generator_expression" => {
                for each in children(node)
                    .into_iter()
                    .filter(|n| n.kind() == "for_in_clause")
                {
                    self.visit(each);
                }
                for each in children(node)
                    .into_iter()
                    .filter(|n| n.kind() != "for_in_clause")
                {
                    self.visit(each);
                }
            }
            _ => self.rest(node, &["type_parameters"]),
        }
    }

    fn implements(&mut self, node: Node<'_>) {
        self.scopes.push(Scope {
            range: node.byte_range(),
            names: HashMap::new(),
        });
        if let Some(list) = field(node, "type_parameters") {
            self.parameters_of_type(list);
        }
        let parents = field(node, "trait").and_then(|t| self.parent_of(t, Tie::Implements));
        let ty = field(node, "type").map_or(Ty::Unknown, |t| self.typed(t));
        let name = match &ty {
            Ty::Class(name, _) => name.clone(),
            _ => format!("impl@{}", node.start_byte()),
        };
        let part = self.part(&name, node, parents.into_iter().collect());
        self.classes.push(part);
        if let Some(body) = field(node, "body") {
            self.visit(body);
        }
        self.classes.pop();
        self.scopes.pop();
    }

    /// `path::name`: the path is a type or a module.
    fn scoped(&mut self, path: Option<Node<'_>>, name: Option<Node<'_>>, called: bool) -> Ty {
        let Some(path) = path else {
            return name.map_or(Ty::Unknown, |n| self.name(n, Role::Value));
        };
        let of = match path.kind() {
            "crate" | "super" => Ty::class("crate#*"),
            "self" if self.family == Family::Rust => Ty::class("self#*"),
            _ => self.visit(path),
        };
        let Some(name) = name else { return of };
        let written = self.text(path);
        let last = written.rsplit("::").next().unwrap_or(written);
        // Modules are written in small letters, and types are not.
        let module = last.starts_with(char::is_lowercase);
        if module && !matches!(of, Ty::Member(..)) {
            let word = self.text(name).to_owned();
            let full = match &of {
                Ty::Class(m, _) if m.ends_with("#*") => m.trim_end_matches("#*").to_owned(),
                _ => written.to_owned(),
            };
            self.see(name, What::Taken(full.clone(), word.clone()));
            let deeper = word.starts_with(char::is_lowercase) && !called;
            return Ty::class(if deeper {
                format!("{full}::{word}#*")
            } else {
                format!("{full}#{word}")
            });
        }
        let want = if called { Want::Method } else { Want::Constant };
        self.see(name, What::Member(of.clone(), want));
        if of == Ty::Unknown {
            return of;
        }
        Ty::Member(Box::new(of), want, self.text(name).to_owned())
    }

    fn within(&mut self, of: Ty, name: Option<Node<'_>>) -> Ty {
        let Some(name) = name else { return of };
        let word = self.text(name).to_owned();
        let module = match of {
            Ty::Class(m, _) => m.trim_end_matches("#*").to_owned(),
            _ => String::new(),
        };
        self.see(name, What::Taken(module.clone(), word.clone()));
        Ty::class(format!("{module}#{word}"))
    }

    /// `self.total = 1` in a method: the first one defines it.
    fn given(&mut self, node: Node<'_>, name: Option<Node<'_>>) {
        let (Some(name), Some(class)) = (name, self.classes.last().copied()) else {
            return;
        };
        let set = node
            .parent()
            .filter(|p| p.kind() == "assignment" && field(*p, "left") == Some(node));
        let me = field(node, "object").is_some_and(|o| self.text(o) == "self");
        let Some(set) = set.filter(|_| me && self.family == Family::Python) else {
            return;
        };
        let word = self.text(name);
        if self
            .out
            .defs
            .iter()
            .any(|d| d.inside == Some(class) && d.name == word)
        {
            return;
        }
        let ty = field(set, "type").map(|t| {
            let before = self.out.seen.len();
            let ty = self.typed(t);
            self.out.seen.truncate(before);
            ty
        });
        let ty = ty.or_else(|| {
            field(set, "right").map(|v| {
                let before = self.out.seen.len();
                let ty = self.visit(v);
                self.out.seen.truncate(before);
                ty
            })
        });
        let mut def = Def::new(word, Kind::Property, name.byte_range(), set.byte_range());
        def.inside = Some(class);
        def.ty = ty.unwrap_or_default();
        def.says = squeezed(self.text(set).lines().next().unwrap_or_default(), 200);
        self.out.defs.push(def);
        let index = self.out.defs.len() - 1;
        self.see(name, What::Def(index));
    }

    fn ruby_call(&mut self, node: Node<'_>) -> Ty {
        let (receiver, name) = (field(node, "receiver"), field(node, "method"));
        let word = name.map_or("", |n| self.text(n));
        if receiver.is_none() && word.starts_with("attr_") {
            for each in field(node, "arguments").map(children).unwrap_or_default() {
                let Some(class) = self.classes.last().copied() else {
                    break;
                };
                let name = self.text(each).trim_start_matches(':');
                let at = each.end_byte() - name.len()..each.end_byte();
                let mut def = Def::new(name, Kind::Method, at.clone(), node.byte_range());
                def.inside = Some(class);
                def.says = squeezed(self.text(node), 200);
                self.out.defs.push(def);
                let index = self.out.defs.len() - 1;
                self.out.seen.push(Seen {
                    at: at.clone(),
                    whole: at,
                    name: name.to_owned(),
                    what: What::Def(index),
                });
            }
            return Ty::Unknown;
        }
        let ty = if receiver.is_some() {
            self.member(receiver, name, true)
        } else if let Some(name) = name {
            self.name(name, Role::Value)
        } else {
            Ty::Unknown
        };
        self.rest(node, &["receiver", "method"]);
        ty
    }

    /// What is given to a macro is not a tree: only its names are seen.
    fn tokens(&mut self, node: Node<'_>) {
        let mut before: Option<Node<'_>> = None;
        let mut cursor = node.walk();
        let all: Vec<_> = node.children(&mut cursor).collect();
        for each in all {
            match each.kind() {
                "identifier" => {
                    let after = before.map_or("", |b| self.text(b));
                    if matches!(after, "." | "::") {
                        self.see(each, What::Member(Ty::Unknown, Want::Property));
                    } else {
                        self.name(each, Role::Value);
                    }
                }
                "token_tree" => self.tokens(each),
                _ => {}
            }
            before = Some(each);
        }
    }

    /// Every name of an import is a mention of what it brings in.
    fn imported(&mut self, node: Node<'_>) {
        if let Some(source) = field(node, "source").or_else(|| field(node, "path")) {
            let inside = children(source).into_iter().next();
            if let Some(words) = inside {
                let module = from(self.path, self.text(words), self.family);
                self.see(words, What::Taken(module, "*".to_owned()));
            }
            if node.kind() == "export_statement" {
                let module = from(self.path, &self.quoted(Some(source)), self.family);
                for clause in children(node)
                    .into_iter()
                    .filter(|n| n.kind() == "export_clause")
                {
                    for each in children(clause) {
                        if let Some(name) = field(each, "name") {
                            self.see(
                                name,
                                What::Taken(module.clone(), self.text(name).to_owned()),
                            );
                        }
                    }
                }
                return;
            }
        }
        self.names_of(node);
    }

    fn names_of(&mut self, node: Node<'_>) {
        for each in children(node) {
            match each.kind() {
                "identifier" | "type_identifier" => {
                    let word = self.text(each);
                    // `Order as O`: both are the same thing.
                    let local = each
                        .parent()
                        .and_then(|p| field(p, "alias"))
                        .map_or(word, |a| self.text(a));
                    if let Some((module, name)) = self.taken.get(local).cloned() {
                        self.see(each, What::Taken(module, name));
                    }
                }
                "import_spec" => {
                    let path = field(each, "path");
                    if let Some(words) = path.and_then(|p| children(p).into_iter().next()) {
                        self.see(
                            words,
                            What::Taken(self.text(words).to_owned(), "*".to_owned()),
                        );
                    }
                }
                "string" => {}
                _ => self.names_of(each),
            }
        }
    }
}

fn deep(ty: &Ty) -> usize {
    let mut depth = 0;
    let mut at = ty;
    while let Ty::Member(of, _, _) | Ty::Item(of) = at {
        depth += 1;
        at = of;
    }
    depth
}
