//! What a PHP file mentions, and what each thing is asked to.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use tree_sitter::Node;

use super::names::{built_in, join, short, Brings, Names};
use super::outline::{bring, each_import, param, space_of, type_of};
use super::{doc, laravel};
use crate::model::{Def, Given, Kind, Seen, Text, Tie, Ty, Want, What};
use crate::text::cut;
use crate::tree::{child, children, field, text};

/// How many calls in a row are followed before giving up.
const DEEP: usize = 60;

/// Reads the mentions of a file, in the order they are in, and what it gives
/// to views. What a `view` is given is not in it.
pub fn read(root: Node<'_>, all: &str, defs: &[Def], view: bool) -> (Vec<Seen>, Vec<Given>) {
    let mut reader = Reader {
        all,
        defs,
        names: Names::default(),
        classes: Vec::new(),
        scopes: vec![Scope::new(0..all.len(), Closed::Function)],
        pending: None,
        controller: None,
        view,
        given: Vec::new(),
        out: Vec::new(),
    };
    reader.inside(root);
    let (mut out, given) = (reader.out, reader.given);
    for (index, def) in defs.iter().enumerate() {
        if !def.at.is_empty() {
            out.push(Seen {
                at: def.at.clone(),
                whole: def.at.clone(),
                name: def.name.clone(),
                what: What::Def(index),
            });
        }
    }
    out.sort_by_key(|s| (s.at.start, s.at.end));
    (out, given)
}

/// How a function sees what is around it.
#[derive(Clone, Copy, PartialEq)]
enum Closed {
    /// Not at all.
    Function,
    /// What it asks for with `use`.
    Closure,
    /// All of it.
    Arrow,
}

struct Scope {
    range: Range<usize>,
    closed: Closed,
    /// What its variables are.
    vars: HashMap<String, Ty>,
    /// Its parameters; of a closure, what it takes from around.
    mine: HashSet<String>,
}

impl Scope {
    fn new(range: Range<usize>, closed: Closed) -> Self {
        Self {
            range,
            closed,
            vars: HashMap::new(),
            mine: HashSet::new(),
        }
    }
}

struct Reader<'a> {
    all: &'a str,
    defs: &'a [Def],
    names: Names,
    classes: Vec<usize>,
    scopes: Vec<Scope>,
    /// What a comment says of the next variable.
    pending: Option<(Option<String>, Ty)>,
    /// The controller a group of routes is for.
    controller: Option<Ty>,
    /// It is a view.
    view: bool,
    given: Vec<Given>,
    out: Vec<Seen>,
}

/// What a class is asked to, and its name here.
struct Callee {
    ty: Ty,
    name: String,
}

impl<'a> Reader<'a> {
    fn text(&self, node: Node<'_>) -> &'a str {
        text(node, self.all)
    }

    fn see(&mut self, at: Range<usize>, whole: Range<usize>, what: What) {
        let name = cut(self.all, at.clone()).to_owned();
        self.out.push(Seen {
            at,
            whole,
            name,
            what,
        });
    }

    fn own(&self) -> Option<&'a Def> {
        self.classes.last().and_then(|c| self.defs.get(*c))
    }

    fn templates(&self) -> Vec<String> {
        self.own().map_or_else(Vec::new, |d| d.templates.clone())
    }

    fn inside(&mut self, node: Node<'_>) {
        for each in children(node) {
            self.value(each);
        }
    }

    // ── Names ───────────────────────────────────────────────────────────

    /// The last piece of a name is what it is called.
    fn last(&self, node: Node<'_>) -> Range<usize> {
        let whole = node.byte_range();
        whole.end - short(self.text(node)).len()..whole.end
    }

    fn class(&mut self, node: Node<'_>) -> Ty {
        let written = self.text(node);
        let full = match written.to_ascii_lowercase().as_str() {
            "self" | "static" => self.own().map(|d| d.full.clone()),
            "parent" => self.own().and_then(|d| {
                let up = d.parents.iter().find(|p| p.tie == Tie::Extends);
                up.map(|p| p.name.clone())
            }),
            low if node.kind() != "qualified_name" && built_in(low) => None,
            _ => Some(self.names.class(written)),
        };
        let Some(full) = full else { return Ty::Unknown };
        self.see(
            self.last(node),
            node.byte_range(),
            What::Class(full.clone()),
        );
        Ty::Class(full, Vec::new())
    }

    fn named(&mut self, node: Node<'_>) {
        for each in children(node) {
            if matches!(each.kind(), "name" | "qualified_name" | "relative_name") {
                self.class(each);
            } else {
                self.value(each);
            }
        }
    }

    /// Every class in a type.
    fn typed(&mut self, node: Node<'_>) -> Ty {
        fn names<'t>(node: Node<'t>, out: &mut Vec<Node<'t>>) {
            if matches!(node.kind(), "name" | "qualified_name" | "relative_name") {
                out.push(node);
            } else {
                for each in children(node) {
                    names(each, out);
                }
            }
        }
        let mut found = Vec::new();
        names(node, &mut found);
        for each in found {
            self.class(each);
        }
        let own = self.own().map(|d| d.full.as_str());
        match type_of(node, self.all, &self.names, own) {
            Ty::This => own.map_or(Ty::Unknown, Ty::class),
            ty => ty,
        }
    }

    // ── Comments ────────────────────────────────────────────────────────

    fn comment(&mut self, node: Node<'_>) {
        let said = self.text(node);
        if !said.starts_with("/**") {
            return;
        }
        let tags = doc::tags(said, node.start_byte());
        let mut templates = self.templates();
        templates.extend(
            tags.iter()
                .filter(|t| t.name == "template")
                .filter_map(|t| t.text.split_whitespace().next().map(str::to_owned)),
        );
        for tag in &tags {
            for range in doc::classes(tag) {
                let written = cut(self.all, range.clone());
                if templates.iter().any(|t| t == written) {
                    continue;
                }
                let full = self.names.class(written);
                let at = range.end - short(written).len()..range.end;
                self.see(at, range, What::Class(full));
            }
            if tag.name == "var" {
                let own = self.own().map(|d| d.full.as_str());
                let (ty, length) = doc::read(tag.text, &self.names, &templates, own);
                let ty = self.here(ty);
                let rest = tag.text.get(length..).unwrap_or_default().trim_start();
                let named = rest.strip_prefix('$').map(|r| {
                    let end = r.find(|c: char| !(c.is_alphanumeric() || c == '_'));
                    r.get(..end.unwrap_or(r.len()))
                        .unwrap_or_default()
                        .to_owned()
                });
                if let Some(name) = &named {
                    self.set(name, ty.clone());
                }
                self.pending = Some((named, ty));
            }
        }
    }

    /// `static`, where it is known which class that is.
    fn here(&self, ty: Ty) -> Ty {
        match (ty, self.own()) {
            (Ty::This, Some(own)) => Ty::class(&own.full),
            (ty, _) => ty,
        }
    }

    // ── Variables ───────────────────────────────────────────────────────

    /// The scope a variable lives in.
    fn home(&self, name: &str) -> usize {
        for (index, scope) in self.scopes.iter().enumerate().rev() {
            let here = match scope.closed {
                Closed::Function => true,
                Closed::Closure => !scope.mine.contains(name),
                Closed::Arrow => scope.mine.contains(name),
            };
            if here {
                return index;
            }
        }
        0
    }

    fn set(&mut self, name: &str, ty: Ty) {
        let home = self.home(name);
        if let Some(scope) = self.scopes.get_mut(home) {
            scope.vars.insert(name.to_owned(), ty);
        }
    }

    /// A variable, which is `$` and its name.
    fn variable(&mut self, node: Node<'_>) -> Ty {
        let Some(name) = child(node, "name").map(|n| self.text(n)) else {
            self.inside(node);
            return Ty::Unknown;
        };
        if name == "this" {
            return self.own().map_or(Ty::Unknown, |d| Ty::class(&d.full));
        }
        let home = self.home(name);
        let Some(scope) = self.scopes.get(home) else {
            return Ty::Unknown;
        };
        let (range, ty) = (scope.range.clone(), scope.vars.get(name).cloned());
        let at = node.end_byte() - name.len()..node.end_byte();
        self.see(at, node.byte_range(), What::Variable(range));
        match ty {
            None if self.view && home == 0 => Ty::Given(name.to_owned()),
            ty => ty.unwrap_or_default(),
        }
    }

    /// Gives a value to what is on the left.
    fn assign(&mut self, left: Node<'_>, ty: Ty) {
        match left.kind() {
            "variable_name" => {
                self.variable(left);
                if let Some(name) = child(left, "name") {
                    self.set(self.text(name), ty);
                }
            }
            "list_literal" | "array_creation_expression" => {
                for each in children(left) {
                    let each = if each.kind() == "array_element_initializer" {
                        children(each).pop()
                    } else {
                        Some(each)
                    };
                    if let Some(each) = each {
                        self.assign(each, item(ty.clone()));
                    }
                }
            }
            "by_ref" => {
                for each in children(left) {
                    self.assign(each, ty.clone());
                }
            }
            _ => {
                self.value(left);
            }
        }
    }

    // ── Functions ───────────────────────────────────────────────────────

    /// A function with a body. `first` is what its first parameter is when
    /// nobody writes it.
    fn function(&mut self, node: Node<'_>, closed: Closed, first: &Ty) {
        let comment = if closed == Closed::Function {
            node.prev_named_sibling()
                .filter(|n| n.kind() == "comment")
                .map_or("", |n| self.text(n))
        } else {
            ""
        };
        if let Some(attributes) = field(node, "attributes") {
            self.value(attributes);
        }
        let mut scope = Scope::new(node.byte_range(), closed);
        let parameters = field(node, "parameters").map(children).unwrap_or_default();
        if let Some(taken) = child(node, "anonymous_function_use_clause") {
            for each in children(taken) {
                let each = if each.kind() == "by_ref" {
                    child(each, "variable_name").unwrap_or(each)
                } else {
                    each
                };
                self.value(each);
                if let Some(name) = child(each, "name") {
                    scope.mine.insert(self.text(name).to_owned());
                }
            }
        }
        if closed == Closed::Arrow {
            for each in &parameters {
                if let Some(name) = field(*each, "name").and_then(|n| child(n, "name")) {
                    scope.mine.insert(self.text(name).to_owned());
                }
            }
        }
        self.scopes.push(scope);
        let templates = self.templates();
        for (index, each) in parameters.iter().enumerate() {
            if let Some(attributes) = field(*each, "attributes") {
                self.value(attributes);
            }
            let mut ty = field(*each, "type").map_or(Ty::Unknown, |t| self.typed(t));
            let Some(name) = field(*each, "name") else {
                continue;
            };
            let word = child(name, "name").map_or("", |n| self.text(n));
            let own = self.own().map(|d| d.full.as_str());
            let told = param(comment, word, &self.names, &templates, own);
            ty = self.here(told).or(|| ty);
            if each.kind() == "variadic_parameter" {
                ty = Ty::List(Box::new(ty));
            }
            if index == 0 {
                ty = ty.or(|| first.clone());
            }
            if let Some(default) = field(*each, "default_value") {
                self.value(default);
            }
            // One the constructor declares is a property too: it is one name.
            if each.kind() == "property_promotion_parameter" {
                self.set(word, ty);
            } else {
                self.assign(name, ty);
            }
        }
        if let Some(back) = field(node, "return_type") {
            self.typed(back);
        }
        if let Some(body) = field(node, "body") {
            self.value(body);
        }
        self.scopes.pop();
    }

    fn arguments(&mut self, node: Node<'_>, first: &Ty) {
        let Some(list) = field(node, "arguments").or_else(|| child(node, "arguments")) else {
            return;
        };
        for each in children(list) {
            if each.kind() != "argument" {
                continue;
            }
            let label = field(each, "name");
            for value in children(each) {
                if Some(value) == label {
                    continue;
                }
                match value.kind() {
                    "anonymous_function" => self.function(value, Closed::Closure, first),
                    "arrow_function" => self.function(value, Closed::Arrow, first),
                    _ => {
                        self.value(value);
                    }
                }
            }
        }
    }

    /// The argument at a place, when it is written in place.
    fn argument(node: Node<'_>, index: usize) -> Option<Node<'_>> {
        let list = field(node, "arguments").or_else(|| child(node, "arguments"))?;
        children(list)
            .into_iter()
            .filter(|n| n.kind() == "argument")
            .nth(index)
            .and_then(|n| children(n).pop())
    }

    /// The class in `Foo::class`.
    fn class_of(&self, node: Node<'_>) -> Option<Ty> {
        let parts = children(node);
        let [class, word] = parts.as_slice() else {
            return None;
        };
        (node.kind() == "class_constant_access_expression" && self.text(*word) == "class")
            .then(|| match self.text(*class) {
                "static" | "self" => self.own().map(|d| Ty::class(&d.full)),
                written => Some(Ty::class(self.names.class(written))),
            })
            .flatten()
    }

    /// A text that stands for a view, a route or the like.
    fn stands_for(&mut self, what: Option<Text>, node: Node<'_>, index: usize) {
        let (Some(what), Some(value)) = (what, Self::argument(node, index)) else {
            return;
        };
        if let Some(words) = child(value, "string_content").filter(|_| {
            matches!(value.kind(), "string" | "encapsed_string") && children(value).len() == 1
        }) {
            self.see(words.byte_range(), value.byte_range(), What::Text(what));
            if what == Text::View {
                self.gives(
                    self.text(words),
                    words.byte_range(),
                    Self::argument(node, index + 1),
                );
            }
        }
    }

    /// What a view is given: `['orders' => $orders]` or `compact('orders')`.
    fn gives(&mut self, view: &str, at: Range<usize>, what: Option<Node<'_>>) {
        if let Some(own) = self.own() {
            let ty = Ty::class(&own.full);
            self.given.push(Given {
                view: view.to_owned(),
                name: String::new(),
                ty,
                at,
            });
        }
        let Some(what) = what else { return };
        let before = self.out.len();
        if what.kind() == "function_call_expression" {
            for each in field(what, "arguments").map(children).unwrap_or_default() {
                let Some(name) = children(each).first().and_then(|n| words(*n)) else {
                    continue;
                };
                let name_ = self.text(name);
                let home = self.home(name_);
                let ty = self
                    .scopes
                    .get(home)
                    .and_then(|s| s.vars.get(name_))
                    .cloned();
                self.given.push(Given {
                    view: view.to_owned(),
                    name: name_.to_owned(),
                    ty: ty.unwrap_or_default(),
                    at: name.byte_range(),
                });
            }
        } else if what.kind() == "array_creation_expression" {
            for each in children(what) {
                let parts = children(each);
                let [name, value] = parts.as_slice() else {
                    continue;
                };
                let Some(name) = words(*name) else { continue };
                let ty = self.value(*value);
                self.given.push(Given {
                    view: view.to_owned(),
                    name: self.text(name).to_owned(),
                    ty,
                    at: name.byte_range(),
                });
            }
        }
        self.out.truncate(before);
    }

    // ── Everything else ─────────────────────────────────────────────────

    fn member(&mut self, node: Node<'_>, want: Want, of: Ty) -> Ty {
        let Some(name) = field(node, "name") else {
            return Ty::Unknown;
        };
        let word = match name.kind() {
            "name" => name,
            // `X::$last` has one; `$x->$name` is not the name of anything.
            "variable_name" if node.kind() == "scoped_property_access_expression" => {
                match child(name, "name") {
                    Some(word) => word,
                    None => return Ty::Unknown,
                }
            }
            _ => {
                self.value(name);
                return Ty::Unknown;
            }
        };
        let at = word.byte_range();
        self.see(at.clone(), at, What::Member(of.clone(), want));
        member(of, want, self.text(word))
    }

    fn scope_of(&mut self, node: Node<'_>) -> Ty {
        match node.kind() {
            "name" | "qualified_name" | "relative_name" | "relative_scope" => self.class(node),
            _ => self.value(node),
        }
    }

    fn call(&mut self, node: Node<'_>, callee: &Callee) -> Ty {
        let name = callee.name.as_str();
        let given = Self::argument(node, 0).and_then(|a| self.class_of(a));
        let on = match &callee.ty {
            Ty::Class(name, _) => Some(short(name)),
            _ => None,
        };
        let text = laravel::text_of(on, name);
        self.stands_for(text.map(|(t, _)| t), node, text.map_or(0, |(_, i)| i));
        if let (Some(controller), Some("Route")) = (self.controller.clone(), on) {
            self.action(node, &controller);
        }
        let around = self.controller.clone();
        if name == "group" {
            if let Some(class) = self.controller_of(node) {
                self.controller = Some(class);
            }
        }
        let first = match laravel::first_parameter(name, &callee.ty) {
            Ty::Item(of) => item(*of),
            first => first,
        };
        self.arguments(node, &first);
        self.controller = around;
        // What makes an object of the class it is given.
        if let (Some(class), true) = (
            given,
            matches!(name, "make" | "makeWith" | "get" | "resolve"),
        ) {
            return class;
        }
        member(callee.ty.clone(), Want::Method, name)
    }

    /// `Route::get('/', 'index')`, where the controller was said before.
    fn action(&mut self, node: Node<'_>, controller: &Ty) {
        let words = Self::argument(node, 1)
            .filter(|a| a.kind() == "string")
            .and_then(|a| child(a, "string_content"));
        if let Some(words) = words {
            let what = What::Member(controller.clone(), Want::Method);
            self.see(words.byte_range(), words.byte_range(), what);
        }
    }

    /// The class in `Route::controller(X::class)->…->group(…)`.
    fn controller_of(&self, node: Node<'_>) -> Option<Ty> {
        let mut at = Some(node);
        while let Some(call) = at {
            if field(call, "name").is_some_and(|n| self.text(n) == "controller") {
                return Self::argument(call, 0).and_then(|a| self.class_of(a));
            }
            at = field(call, "object");
        }
        None
    }

    fn function_call(&mut self, node: Node<'_>) -> Ty {
        let Some(function) = field(node, "function") else {
            return Ty::Unknown;
        };
        if !matches!(function.kind(), "name" | "qualified_name" | "relative_name") {
            self.value(function);
            self.arguments(node, &Ty::Unknown);
            return Ty::Unknown;
        }
        let word = self.text(function);
        let names = self.names.loose(word, Brings::Function);
        self.see(
            self.last(function),
            function.byte_range(),
            What::Function(names.clone()),
        );
        let text = laravel::text_of(None, word);
        self.stands_for(text.map(|(t, _)| t), node, text.map_or(0, |(_, i)| i));
        let first = Self::argument(node, 0);
        let given = first.and_then(|a| self.class_of(a));
        if let ("app" | "resolve" | "make" | "mock" | "spy", Some(class)) = (word, given) {
            self.arguments(node, &Ty::Unknown);
            return class;
        }
        if let (
            "collect" | "tap" | "array_filter" | "array_values" | "array_reverse" | "end" | "reset"
            | "current" | "array_shift" | "array_pop",
            Some(first),
        ) = (word, first)
        {
            let before = self.out.len();
            let ty = self.value(first);
            self.out.truncate(before);
            self.arguments(
                node,
                &if word == "tap" {
                    ty.clone()
                } else {
                    item(ty.clone())
                },
            );
            return match word {
                "collect" => Ty::Class("Illuminate\\Support\\Collection".into(), vec![item(ty)]),
                "end" | "reset" | "current" | "array_shift" | "array_pop" => item(ty),
                _ => ty,
            };
        }
        self.arguments(node, &Ty::Unknown);
        Ty::Function(names)
    }

    fn class_body(&mut self, node: Node<'_>) {
        let index = self
            .defs
            .iter()
            .position(|d| d.inside.is_none() && d.kind.holds() && d.whole == node.byte_range());
        let Some(index) = index else {
            self.inside(node);
            return;
        };
        self.classes.push(index);
        for each in children(node) {
            match each.kind() {
                "name" => {}
                "base_clause" | "class_interface_clause" => self.named(each),
                "arguments" => {
                    for argument in children(each) {
                        self.inside(argument);
                    }
                }
                "declaration_list" | "enum_declaration_list" => self.members(each),
                _ => {
                    self.value(each);
                }
            }
        }
        self.classes.pop();
    }

    fn members(&mut self, body: Node<'_>) {
        for node in children(body) {
            match node.kind() {
                "use_declaration" => {
                    self.named(node);
                }
                "method_declaration" => {
                    self.function(node, Closed::Function, &Ty::Unknown);
                }
                "property_declaration" | "const_declaration" | "enum_case" => {
                    for part in children(node) {
                        match part.kind() {
                            "property_element" => {
                                if let Some(value) = field(part, "default_value") {
                                    self.value(value);
                                }
                            }
                            "property_hook_list" => self.hooks(part),
                            "const_element" => {
                                for value in children(part).into_iter().skip(1) {
                                    self.value(value);
                                }
                            }
                            "attribute_list" => {
                                self.value(part);
                            }
                            "name" => {}
                            kind if kind.ends_with("_type") => {
                                self.typed(part);
                            }
                            _ => {
                                self.value(part);
                            }
                        }
                    }
                }
                _ => {
                    self.value(node);
                }
            }
            if node.kind() != "comment" {
                self.pending = None;
            }
        }
    }

    fn hooks(&mut self, list: Node<'_>) {
        for hook in children(list) {
            self.scopes
                .push(Scope::new(hook.byte_range(), Closed::Function));
            for part in children(hook) {
                if part.kind() == "formal_parameters" {
                    for each in children(part) {
                        let ty = field(each, "type").map_or(Ty::Unknown, |t| self.typed(t));
                        if let Some(name) = field(each, "name") {
                            self.assign(name, ty);
                        }
                    }
                } else if part.kind() != "name" {
                    self.value(part);
                }
            }
            self.scopes.pop();
        }
    }

    #[allow(clippy::too_many_lines)]
    fn value(&mut self, node: Node<'_>) -> Ty {
        match node.kind() {
            "comment" => {
                self.comment(node);
                return Ty::Unknown;
            }
            "namespace_definition" => {
                self.names = Names::of(space_of(node, self.all));
                if let Some(body) = field(node, "body") {
                    self.inside(body);
                }
            }
            "namespace_use_declaration" => self.imports(node),
            "class_declaration"
            | "interface_declaration"
            | "trait_declaration"
            | "enum_declaration"
            | "anonymous_class" => self.class_body(node),
            "function_definition" => self.function(node, Closed::Function, &Ty::Unknown),
            "anonymous_function" => self.function(node, Closed::Closure, &Ty::Unknown),
            "arrow_function" => self.function(node, Closed::Arrow, &Ty::Unknown),
            "const_declaration" => {
                for each in children(node) {
                    for value in children(each).into_iter().skip(1) {
                        self.value(value);
                    }
                }
            }
            "attribute" => {
                for each in children(node) {
                    if matches!(each.kind(), "name" | "qualified_name") {
                        self.class(each);
                    } else {
                        for argument in children(each) {
                            self.inside(argument);
                        }
                    }
                }
            }
            "catch_clause" => {
                let ty = field(node, "type").map_or(Ty::Unknown, |t| self.typed(t));
                if let Some(name) = field(node, "name") {
                    self.assign(name, ty);
                }
                if let Some(body) = field(node, "body") {
                    self.value(body);
                }
            }
            "foreach_statement" => self.each(node),
            "static_variable_declaration" => {
                let ty = field(node, "value").map_or(Ty::Unknown, |v| self.value(v));
                if let Some(name) = field(node, "name") {
                    self.assign(name, ty);
                }
            }
            "goto_statement"
            | "named_label_statement"
            | "php_tag"
            | "text"
            | "string"
            | "integer"
            | "float"
            | "boolean"
            | "null" => {}
            "variable_name" => return self.variable(node),
            "name" | "qualified_name" | "relative_name" => {
                let names = self.names.loose(self.text(node), Brings::Constant);
                self.see(self.last(node), node.byte_range(), What::Constant(names));
            }
            "assignment_expression" | "reference_assignment_expression" => {
                let told = self.pending.take();
                let right = field(node, "right");
                let mut ty = right.map_or(Ty::Unknown, |r| self.value(r));
                let left = field(node, "left");
                if let (Some((name, told)), Some(left)) = (told, left) {
                    let named = child(left, "name").map(|n| self.text(n).to_owned());
                    if name.is_none() || name == named {
                        ty = told.or(|| ty);
                    }
                }
                if let Some(left) = left {
                    self.assign(left, ty.clone());
                }
                return ty;
            }
            "augmented_assignment_expression" => {
                let ty = field(node, "right").map_or(Ty::Unknown, |r| self.value(r));
                let Some(left) = field(node, "left") else {
                    return ty;
                };
                let now = self.value(left);
                if let ("variable_name", Some(name)) = (left.kind(), child(left, "name")) {
                    self.set(self.text(name), now.clone().or(|| ty.clone()));
                }
                return now.or(|| ty);
            }
            "parenthesized_expression" | "clone_expression" => {
                let mut ty = Ty::Unknown;
                for each in children(node) {
                    ty = self.value(each);
                }
                return ty;
            }
            "conditional_expression" => {
                let condition = field(node, "condition").map_or(Ty::Unknown, |n| self.value(n));
                let body = field(node, "body").map(|n| self.value(n));
                let other = field(node, "alternative").map_or(Ty::Unknown, |n| self.value(n));
                return body.unwrap_or(condition).or(|| other);
            }
            "binary_expression" => return self.binary(node),
            "match_expression" => {
                let mut ty = Ty::Unknown;
                for each in children(node) {
                    if each.kind() != "match_block" {
                        self.value(each);
                        continue;
                    }
                    for arm in children(each) {
                        let back = field(arm, "return_expression");
                        for part in children(arm) {
                            let found = self.value(part);
                            if Some(part) == back {
                                ty = ty.or(|| found);
                            }
                        }
                    }
                }
                return ty;
            }
            "subscript_expression" => {
                let mut parts = children(node).into_iter();
                let ty = parts.next().map_or(Ty::Unknown, |n| self.value(n));
                // In a text, `$a[key]` is a text too.
                let quoted = node
                    .parent()
                    .is_some_and(|p| matches!(p.kind(), "encapsed_string" | "heredoc_body"));
                for each in parts.filter(|n| !(quoted && n.kind() == "name")) {
                    self.value(each);
                }
                return item(ty);
            }
            "array_creation_expression" => return self.array(node),
            "object_creation_expression" => {
                let mut ty = Ty::Unknown;
                for each in children(node) {
                    match each.kind() {
                        "name" | "qualified_name" | "relative_name" | "relative_scope" => {
                            ty = self.class(each);
                        }
                        "anonymous_class" => {
                            self.class_body(each);
                            let own = self.defs.iter().find(|d| d.whole == each.byte_range());
                            ty = own.map_or(Ty::Unknown, |d| Ty::class(&d.full));
                        }
                        "arguments" => self.arguments(node, &Ty::Unknown),
                        _ => {
                            self.value(each);
                        }
                    }
                }
                return ty;
            }
            "member_access_expression" | "nullsafe_member_access_expression" => {
                let of = field(node, "object").map_or(Ty::Unknown, |n| self.value(n));
                return self.member(node, Want::Property, of);
            }
            "member_call_expression" | "nullsafe_member_call_expression" => {
                let of = field(node, "object").map_or(Ty::Unknown, |n| self.value(n));
                return self.called(node, of);
            }
            "scoped_call_expression" => {
                let of = field(node, "scope").map_or(Ty::Unknown, |n| self.scope_of(n));
                return self.called(node, of);
            }
            "scoped_property_access_expression" => {
                let of = field(node, "scope").map_or(Ty::Unknown, |n| self.scope_of(n));
                return self.member(node, Want::Property, of);
            }
            "class_constant_access_expression" => {
                let parts = children(node);
                let (Some(class), Some(word)) = (parts.first(), parts.get(1)) else {
                    return Ty::Unknown;
                };
                let of = self.scope_of(*class);
                let name = self.text(*word);
                if name != "class" && word.kind() == "name" {
                    let at = word.byte_range();
                    self.see(at.clone(), at, What::Member(of.clone(), Want::Constant));
                    return member(of, Want::Constant, name);
                }
            }
            "function_call_expression" => return self.function_call(node),
            _ => {
                let statement = node.kind().ends_with("_statement");
                self.inside(node);
                if statement {
                    self.pending = None;
                }
            }
        }
        Ty::Unknown
    }

    fn called(&mut self, node: Node<'_>, of: Ty) -> Ty {
        let name = field(node, "name").filter(|n| n.kind() == "name");
        self.member(node, Want::Method, of.clone());
        let Some(name) = name else {
            self.arguments(node, &Ty::Unknown);
            return Ty::Unknown;
        };
        let callee = Callee {
            ty: of,
            name: self.text(name).to_owned(),
        };
        self.call(node, &callee)
    }

    fn binary(&mut self, node: Node<'_>) -> Ty {
        let operator = field(node, "operator").map_or("", |n| self.text(n));
        let Some((left, right)) = field(node, "left").zip(field(node, "right")) else {
            self.inside(node);
            return Ty::Unknown;
        };
        let what = self.value(left);
        if operator.eq_ignore_ascii_case("instanceof") {
            let ty = self.scope_of(right);
            // From here on it is one, or the function has gone another way.
            if let ("variable_name", Some(name)) = (left.kind(), child(left, "name")) {
                if ty != Ty::Unknown && self.text(name) != "this" {
                    self.set(self.text(name), ty);
                }
            }
            return Ty::Unknown;
        }
        let other = self.value(right);
        if operator == "??" {
            return what.or(|| other);
        }
        Ty::Unknown
    }

    fn array(&mut self, node: Node<'_>) -> Ty {
        let items = children(node);
        // `[Controller::class, 'index']` is a method.
        if let [class, method] = items.as_slice() {
            let class = children(*class).first().and_then(|n| {
                self.class_of(*n)
                    .or_else(|| (self.text(*n) == "$this").then(|| self.value(*n)))
            });
            let words = children(*method)
                .first()
                .filter(|n| n.kind() == "string")
                .and_then(|n| child(*n, "string_content"));
            let plain = |t: &str| t.chars().all(|c| c.is_alphanumeric() || c == '_');
            if let (Some(class), Some(words)) = (class, words) {
                if plain(self.text(words)) {
                    let at = words.byte_range();
                    self.see(at.clone(), at, What::Member(class, Want::Method));
                }
            }
        }
        let mut ty = Ty::Unknown;
        for each in items {
            let parts = children(each);
            for (index, part) in parts.iter().enumerate() {
                let found = self.value(*part);
                if index + 1 == parts.len() {
                    ty = ty.or(|| found);
                }
            }
        }
        if ty == Ty::Unknown {
            ty
        } else {
            Ty::List(Box::new(ty))
        }
    }

    fn each(&mut self, node: Node<'_>) {
        let body = field(node, "body");
        let parts: Vec<_> = children(node)
            .into_iter()
            .filter(|n| Some(*n) != body && n.kind() != "comment")
            .collect();
        let told = self.pending.take();
        let mut of = parts.first().map_or(Ty::Unknown, |n| self.value(*n));
        of = item(of);
        if let Some(target) = parts.get(1) {
            let target = if target.kind() == "pair" {
                let pair = children(*target);
                if let Some(key) = pair.first() {
                    self.assign(*key, Ty::Unknown);
                }
                pair.last().copied()
            } else {
                Some(*target)
            };
            if let Some(target) = target {
                let named = child(target, "name").map(|n| self.text(n).to_owned());
                if let Some((Some(name), ty)) = told {
                    if Some(&name) == named.as_ref() {
                        of = ty;
                    }
                }
                // A comment before the loop may have said what each one is.
                if let (true, Some(name)) = (matches!(of, Ty::Unknown | Ty::Item(_)), &named) {
                    let home = self.home(name);
                    let known = self.scopes.get(home).and_then(|s| s.vars.get(name));
                    if self.view || of == Ty::Unknown {
                        of = known.cloned().unwrap_or(Ty::Unknown).or(|| of);
                    }
                }
                self.assign(target, of);
            }
        }
        if let Some(body) = body {
            self.value(body);
        }
    }

    fn imports(&mut self, node: Node<'_>) {
        bring(node, self.all, &mut self.names);
        let mut found = Vec::new();
        each_import(node, self.all, |what, full, alias, name, _| {
            found.push((what, full.to_owned(), alias, name));
        });
        for (what, full, alias, name) in found {
            let other = alias.map(|n| self.text(n).to_owned());
            let what = match what {
                Brings::Class => What::Import(full, other),
                Brings::Function => What::Function(vec![full]),
                Brings::Constant => What::Constant(vec![full]),
            };
            if let (What::Import(full, Some(_)), Some(alias)) = (&what, alias) {
                let class = What::Class(full.clone());
                self.see(alias.byte_range(), alias.byte_range(), class);
            }
            self.see(self.last(name), name.byte_range(), what);
        }
    }
}

/// What a text between quotes says.
fn words(node: Node<'_>) -> Option<Node<'_>> {
    child(node, "string_content").filter(|_| node.kind() == "string")
}

/// One of many: of a list it is known at once.
fn item(ty: Ty) -> Ty {
    match ty {
        Ty::Unknown => Ty::Unknown,
        Ty::List(of) => *of,
        ty if deep(&ty) >= DEEP => Ty::Unknown,
        ty => Ty::Item(Box::new(ty)),
    }
}

fn member(of: Ty, want: Want, name: &str) -> Ty {
    if of == Ty::Unknown || deep(&of) >= DEEP {
        return Ty::Unknown;
    }
    Ty::Member(Box::new(of), want, name.to_owned())
}

fn deep(ty: &Ty) -> usize {
    let mut depth = 0;
    let mut at = ty;
    while let Ty::Member(of, _, _) | Ty::Item(of) | Ty::List(of) = at {
        depth += 1;
        at = of;
    }
    depth
}

/// The full name a definition has, members with their class.
pub fn full(defs: &[Def], index: usize) -> String {
    let Some(def) = defs.get(index) else {
        return String::new();
    };
    match def.inside.and_then(|c| defs.get(c)) {
        Some(class) if class.kind != Kind::Module => {
            let mark = if def.kind == Kind::Property { "$" } else { "" };
            format!("{}::{mark}{}", class.full, def.name)
        }
        Some(module) => join(&module.full, &def.name),
        None => def.full.clone(),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;
    use crate::php::outline;
    use crate::tree::parse;

    fn seen(code: &str) -> Vec<Seen> {
        let tree = parse(&tree_sitter_php::LANGUAGE_PHP.into(), code).unwrap();
        assert!(
            !tree.root_node().has_error(),
            "{}",
            tree.root_node().to_sexp()
        );
        read(
            tree.root_node(),
            code,
            &outline(tree.root_node(), code),
            false,
        )
        .0
    }
    fn of<'a>(seen: &'a [Seen], name: &str) -> &'a What {
        &seen.iter().rfind(|s| s.name == name).unwrap().what
    }
    fn member_of(ty: Ty, want: Want) -> What {
        What::Member(ty, want)
    }

    #[test]
    fn knows_what_each_name_is() {
        let all = seen(
            "<?php
namespace App\\Http;
use App\\Models\\{User, Order as O};
use function App\\money;
/** @see \\App\\Shop */
#[Fast(level: O::TOP)]
class C extends Base {
    /** @param User[] $users */
    public function index(Request $request, $users, private Shop $shop): View {
        $x = new O(1);
        $x->pay(money(2))->to;
        foreach ($users as $user) { $user->name; }
        /** @var User $who */
        $who = thing();
        $who->email;
        $a = $users->map(fn ($one) => $one->alias + $x->up);
        $f = function (User $u) use ($x) { return $x->down . $u->mail; };
        [self::class, 'store'];
        return view('orders.index', ['z' => $this->shop->total, 'y' => static::KEY]);
    }
}
Route::get('/', [C::class, 'show']);
Route::controller(C::class)->group(function () { Route::get('/x', 'edit'); });
if ($it instanceof User) { $it->phone; }
app(User::class)->born;
parent::x();
",
        );
        let user = || Ty::class("App\\Models\\User");
        let order = || Ty::class("App\\Models\\Order");
        let c = || Ty::class("App\\Http\\C");
        assert_eq!(*of(&all, "Base"), What::Class("App\\Http\\Base".into()));
        assert_eq!(*of(&all, "Shop"), What::Class("App\\Http\\Shop".into()));
        assert!(all
            .iter()
            .any(|s| s.what == What::Class("App\\Shop".into())));
        assert_eq!(*of(&all, "Fast"), What::Class("App\\Http\\Fast".into()));
        assert_eq!(*of(&all, "TOP"), member_of(order(), Want::Constant));
        assert_eq!(*of(&all, "pay"), member_of(order(), Want::Method));
        assert_eq!(
            *of(&all, "to"),
            member_of(
                Ty::Member(Box::new(order()), Want::Method, "pay".into()),
                Want::Property
            )
        );
        assert_eq!(
            *of(&all, "money"),
            What::Function(vec!["App\\money".into()])
        );
        for name in ["name", "email", "mail", "phone", "born"] {
            assert_eq!(*of(&all, name), member_of(user(), Want::Property), "{name}");
        }
        for name in ["up", "down"] {
            assert_eq!(
                *of(&all, name),
                member_of(order(), Want::Property),
                "{name}"
            );
        }
        assert_eq!(*of(&all, "alias"), member_of(user(), Want::Property));
        for name in ["store", "show", "edit"] {
            assert_eq!(*of(&all, name), member_of(c(), Want::Method), "{name}");
        }
        assert_eq!(*of(&all, "orders.index"), What::Text(Text::View));
        assert_eq!(*of(&all, "KEY"), member_of(c(), Want::Constant));
        assert_eq!(
            *of(&all, "total"),
            member_of(
                Ty::Member(Box::new(c()), Want::Property, "shop".into()),
                Want::Property
            )
        );
    }

    #[test]
    fn a_variable_lives_in_its_function() {
        let code = "<?php function a($x) { $f = fn ($y) => $x + $y; $g = function () use ($x) { $x; $y = 1; }; } $x = 2;";
        let all = seen(code);
        let homes = |name: &str| {
            let mut all: Vec<_> = all
                .iter()
                .filter(|s| s.name == name)
                .filter_map(|s| match &s.what {
                    What::Variable(r) => Some(r.start),
                    _ => None,
                })
                .collect();
            all.dedup();
            all
        };
        let a = code.find("function a").unwrap();
        assert_eq!(homes("x"), [a, 0]);
        assert_eq!(
            homes("y"),
            [
                code.find("fn (").unwrap(),
                code.find("function ()").unwrap()
            ]
        );
    }
}
