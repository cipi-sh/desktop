//! What a PHP file defines.

use std::ops::Range;
use std::sync::LazyLock;

use regex::Regex;
use tree_sitter::Node;

use super::doc;
use super::names::{join, short, Brings, Names};
use crate::model::{Def, Kind, Parent, Tie, Ty};
use crate::text::{cut, squeezed};
use crate::tree::{child, children, field, text};

/// A relation of Eloquent says in its body what it is a relation with.
static RELATION: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r"\$this\s*->\s*(hasOne|hasMany|belongsTo|belongsToMany|morphOne|morphMany|morphToMany|morphedByMany|hasOneThrough|hasManyThrough)\(\s*(?:related:\s*)?([\w\\]+)::class",
    )
    .ok()
});

/// What a file defines, and the names it uses at each point.
pub fn outline(root: Node<'_>, all: &str) -> Vec<Def> {
    let mut reader = Outline {
        all,
        names: Names::default(),
        defs: Vec::new(),
        comment: None,
    };
    reader.block(root, None);
    reader.defs
}

struct Outline<'a> {
    all: &'a str,
    names: Names,
    defs: Vec<Def>,
    comment: Option<Range<usize>>,
}

/// Takes note of a `use` at the top of a file.
pub fn bring(node: Node<'_>, all: &str, names: &mut Names) {
    each_import(node, all, |what, full, alias, _, _| {
        names.bring(what, full, alias.map(|n| text(n, all)));
    });
}

/// Every name a `use` brings in: what it is, its full name, the other name it
/// is given, where it is written, and whether that is in a group.
pub fn each_import<'t>(
    node: Node<'t>,
    all: &str,
    mut told: impl FnMut(Brings, &str, Option<Node<'t>>, Node<'t>, bool),
) {
    let of = |node: Node<'_>, or: Brings| {
        // The word is not a named node.
        let head = text(node, all).trim_start();
        let head = head.strip_prefix("use").unwrap_or(head).trim_start();
        if head.starts_with("function ") {
            Brings::Function
        } else if head.starts_with("const ") {
            Brings::Constant
        } else {
            or
        }
    };
    let what = of(node, Brings::Class);
    let group = field(node, "body").filter(|b| b.kind() == "namespace_use_group");
    let prefix = group
        .and_then(|_| child(node, "namespace_name"))
        .map(|n| text(n, all).trim_matches('\\').to_owned());
    let clauses = group.map_or_else(|| children(node), children);
    for clause in clauses {
        if clause.kind() != "namespace_use_clause" {
            continue;
        }
        let alias = field(clause, "alias");
        let Some(name) = children(clause).into_iter().find(|n| Some(*n) != alias) else {
            continue;
        };
        let written = text(name, all).trim_matches('\\');
        let full = prefix
            .as_ref()
            .map_or_else(|| written.to_owned(), |p| join(p, written));
        told(of(clause, what), &full, alias, name, group.is_some());
    }
}

/// The name of a namespace.
pub fn space_of(node: Node<'_>, all: &str) -> String {
    field(node, "name").map_or_else(String::new, |n| text(n, all).to_owned())
}

impl Outline<'_> {
    fn text(&self, node: Node<'_>) -> &str {
        text(node, self.all)
    }

    fn block(&mut self, node: Node<'_>, inside: Option<usize>) {
        for each in children(node) {
            self.statement(each, inside);
        }
    }

    fn statement(&mut self, node: Node<'_>, inside: Option<usize>) {
        match node.kind() {
            "comment" => {
                self.comment = Some(node.byte_range());
                return;
            }
            "namespace_definition" => {
                self.names = Names::of(space_of(node, self.all));
                if let Some(body) = field(node, "body") {
                    self.block(body, inside);
                }
            }
            "namespace_use_declaration" => bring(node, self.all, &mut self.names),
            "class_declaration" => self.class(node, Kind::Class),
            "interface_declaration" => self.class(node, Kind::Interface),
            "trait_declaration" => self.class(node, Kind::Trait),
            "enum_declaration" => self.class(node, Kind::Enum),
            "function_definition" => {
                self.function(node, Kind::Function, None);
            }
            "const_declaration" => self.constants(node, None),
            // Only what can hold a definition: the rest is not for an outline.
            "if_statement"
            | "compound_statement"
            | "else_clause"
            | "colon_block"
            | "expression_statement"
            | "return_statement"
            | "assignment_expression" => {
                self.block(node, inside);
            }
            "object_creation_expression" => {
                if let Some(body) = child(node, "anonymous_class") {
                    self.class(body, Kind::Class);
                }
            }
            "arguments"
            | "argument"
            | "function_call_expression"
            | "member_call_expression"
            | "scoped_call_expression" => self.block(node, inside),
            _ => {}
        }
        self.comment = None;
    }

    /// The comment right before a definition.
    fn comment_of(&self, node: Node<'_>) -> Option<Range<usize>> {
        self.comment.clone().filter(|c| {
            cut(self.all, c.clone()).starts_with("/**")
                && cut(self.all, c.end..node.start_byte()).trim().is_empty()
        })
    }

    fn class(&mut self, node: Node<'_>, kind: Kind) {
        let named = field(node, "name");
        let name = named.map_or("", |n| text(n, self.all)).to_owned();
        let full = if name.is_empty() {
            format!("class@{}", node.start_byte())
        } else {
            join(&self.names.space, &name)
        };
        let at = named.map_or(node.start_byte()..node.start_byte(), |n| n.byte_range());
        let comment = self.comment_of(node);
        let said = comment.clone().map_or("", |c| cut(self.all, c)).to_owned();
        let from = comment.as_ref().map_or(0, |c| c.start);
        let tags = doc::tags(&said, from);
        let templates: Vec<String> = tags
            .iter()
            .filter(|t| t.name == "template")
            .filter_map(|t| t.text.split_whitespace().next().map(str::to_owned))
            .collect();

        let mut def = Def::new(&name, kind, at, node.byte_range());
        def.full.clone_from(&full);
        def.open = text(node, self.all).starts_with("abstract")
            || child(node, "abstract_modifier").is_some();
        def.about = doc::words(&said);
        let body = field(node, "body");
        def.says = squeezed(
            cut(
                self.all,
                node.start_byte()..body.map_or(node.end_byte(), |b| b.start_byte()),
            ),
            200,
        );
        for part in children(node) {
            let tie = match (part.kind(), kind) {
                ("base_clause", _) => Tie::Extends,
                ("class_interface_clause", _) => Tie::Implements,
                _ => continue,
            };
            def.parents
                .extend(children(part).into_iter().map(|n| Parent {
                    name: self.names.class(text(n, self.all)),
                    tie,
                    of: Vec::new(),
                }));
        }
        let mut before = None;
        for part in body.map(children).unwrap_or_default() {
            if part.kind() == "use_declaration" {
                let first = def.parents.len();
                let used = children(part).into_iter();
                let used = used.filter(|n| matches!(n.kind(), "name" | "qualified_name"));
                def.parents.extend(used.map(|n| Parent {
                    name: self.names.class(text(n, self.all)),
                    tie: Tie::Uses,
                    of: Vec::new(),
                }));
                // `/** @use HasFactory<OrderFactory> */`
                let said = before.map_or("", |n| text(n, self.all));
                for tag in doc::tags(said, 0).iter().filter(|t| t.name == "use") {
                    let read = doc::read(tag.text, &self.names, &templates, Some(&full)).0;
                    let Ty::Class(name, of) = read else { continue };
                    for parent in def.parents.iter_mut().skip(first) {
                        if parent.name.eq_ignore_ascii_case(&name) {
                            parent.of.clone_from(&of);
                        }
                    }
                }
            }
            before = Some(part).filter(|n| n.kind() == "comment");
        }
        // What a comment knows of them: `@extends Builder<User>`.
        for tag in &tags {
            if !matches!(
                tag.name,
                "extends"
                    | "implements"
                    | "use"
                    | "mixin"
                    | "template-extends"
                    | "template-implements"
                    | "see"
            ) {
                continue;
            }
            let (ty, _) = doc::read(tag.text, &self.names, &templates, Some(&full));
            let Ty::Class(name, of) = ty else { continue };
            let known = def
                .parents
                .iter_mut()
                .find(|p| p.name.eq_ignore_ascii_case(&name));
            match known {
                Some(known) => known.of = of,
                // What a facade is for is in its `@see`.
                None if tag.name == "mixin" || (tag.name == "see" && !tag.text.contains("::")) => {
                    def.parents.push(Parent {
                        name,
                        tie: Tie::Mixin,
                        of,
                    });
                }
                None => {}
            }
        }
        def.templates = templates;
        self.defs.push(def);
        let index = self.defs.len() - 1;
        self.told(&tags, index);
        self.comment = None;
        if let Some(body) = body {
            self.members(body, index);
        }
    }

    /// The members only a comment says: `@property`, `@method`.
    fn told(&mut self, tags: &[doc::Tag<'_>], class: usize) {
        let (full, templates) = self
            .defs
            .get(class)
            .map_or_else(Default::default, |d| (d.full.clone(), d.templates.clone()));
        for tag in tags {
            let (kind, mark) = match tag.name {
                "property" => (Kind::Property, '$'),
                "method" => (Kind::Method, '('),
                _ => continue,
            };
            let Some(end) = tag.text.find(mark) else {
                continue;
            };
            let (start, name) = if kind == Kind::Property {
                let after = tag.text.get(end + 1..).unwrap_or_default();
                let length = after
                    .find(|c: char| !(c.is_alphanumeric() || c == '_'))
                    .unwrap_or(after.len());
                (end + 1, after.get(..length).unwrap_or_default())
            } else {
                let before = tag.text.get(..end).unwrap_or_default().trim_end();
                let start = before
                    .rfind(|c: char| !(c.is_alphanumeric() || c == '_'))
                    .map_or(0, |n| n + 1);
                (start, before.get(start..).unwrap_or_default())
            };
            if name.is_empty() {
                continue;
            }
            let fixed = tag.text.starts_with("static ")
                && tag
                    .text
                    .get(..start)
                    .unwrap_or_default()
                    .split_whitespace()
                    .count()
                    > 1;
            let typed = tag
                .text
                .strip_prefix("static ")
                .filter(|_| fixed)
                .unwrap_or(tag.text);
            let at = tag.at + start..tag.at + start + name.len();
            let mut def = Def::new(name, kind, at, tag.at..tag.at + tag.text.len());
            def.inside = Some(class);
            def.told = true;
            def.fixed = fixed;
            def.says = squeezed(tag.text, 200);
            if !typed.trim_start().starts_with(name) {
                def.ty = doc::read(typed, &self.names, &templates, Some(&full)).0;
            }
            self.defs.push(def);
        }
    }

    fn members(&mut self, body: Node<'_>, class: usize) {
        for node in children(body) {
            match node.kind() {
                "comment" => {
                    self.comment = Some(node.byte_range());
                    continue;
                }
                "method_declaration" => {
                    let method = self.function(node, Kind::Method, Some(class));
                    self.promoted(node, class);
                    if let (Some(method), None) = (self.defs.get_mut(method), field(node, "body")) {
                        method.open = true;
                    }
                }
                "property_declaration" => self.properties(node, class),
                "const_declaration" => self.constants(node, Some(class)),
                "enum_case" => {
                    if let Some(name) = field(node, "name") {
                        let mut def = Def::new(
                            self.text(name),
                            Kind::Case,
                            name.byte_range(),
                            node.byte_range(),
                        );
                        def.inside = Some(class);
                        def.fixed = true;
                        def.says = squeezed(self.text(node), 200);
                        def.ty = Ty::This;
                        self.defs.push(def);
                    }
                }
                _ => {}
            }
            self.comment = None;
        }
    }

    fn context(&self, class: Option<usize>) -> (String, Vec<String>) {
        class
            .and_then(|c| self.defs.get(c))
            .map_or_else(Default::default, |d| (d.full.clone(), d.templates.clone()))
    }

    /// What a comment says with `tag`, or the code with `written`.
    fn typed(
        &self,
        comment: Option<&Range<usize>>,
        tag: &str,
        written: Option<Node<'_>>,
        class: Option<usize>,
    ) -> Ty {
        let (full, mut templates) = self.context(class);
        let own = (!full.is_empty()).then_some(full.as_str());
        let said = comment.map_or("", |c| cut(self.all, c.clone()));
        let tags = doc::tags(said, 0);
        templates.extend(
            tags.iter()
                .filter(|t| t.name == "template")
                .filter_map(|t| t.text.split_whitespace().next().map(str::to_owned)),
        );
        let told = tags
            .iter()
            .find(|t| t.name == tag)
            .map_or(Ty::Unknown, |t| {
                doc::read(t.text, &self.names, &templates, own).0
            });
        let written = written.map_or(Ty::Unknown, |n| type_of(n, self.all, &self.names, own));
        // A comment often says more: what a collection is of.
        match (told, written) {
            (Ty::Unknown, written) => written,
            (told, _) => told,
        }
    }

    fn function(&mut self, node: Node<'_>, kind: Kind, class: Option<usize>) -> usize {
        let Some(name) = field(node, "name") else {
            return self.defs.len();
        };
        let comment = self.comment_of(node);
        let body = field(node, "body");
        let mut def = Def::new(self.text(name), kind, name.byte_range(), node.byte_range());
        if kind == Kind::Function {
            def.full = join(&self.names.space, &def.name);
        }
        def.inside = class;
        def.fixed = child(node, "static_modifier").is_some();
        def.private = child(node, "visibility_modifier").is_some_and(|v| self.text(v) == "private");
        def.open = child(node, "abstract_modifier").is_some();
        def.says = squeezed(
            cut(
                self.all,
                node.start_byte()..body.map_or(node.end_byte(), |b| b.start_byte()),
            )
            .trim_end_matches(';'),
            300,
        );
        def.about = comment
            .clone()
            .map_or_else(String::new, |c| doc::words(cut(self.all, c)));
        def.ty = self.typed(
            comment.as_ref(),
            "return",
            field(node, "return_type"),
            class,
        );
        if let Some(body) = body {
            if let Some(relation) = self.relation(body) {
                let bare = match &def.ty {
                    Ty::Unknown => true,
                    Ty::Class(name, of) => {
                        of.is_empty()
                            && name.starts_with("Illuminate\\Database\\Eloquent\\Relations\\")
                    }
                    _ => false,
                };
                if bare {
                    def.ty = relation;
                }
            }
        }
        if def.name == "__construct" {
            def.ty = Ty::This;
        }
        self.defs.push(def);
        self.defs.len() - 1
    }

    fn relation(&self, body: Node<'_>) -> Option<Ty> {
        let found = RELATION.as_ref()?.captures(self.text(body))?;
        let mut of = found.get(1)?.as_str().to_owned();
        of.replace_range(..1, &of.get(..1)?.to_uppercase());
        Some(Ty::Class(
            format!("Illuminate\\Database\\Eloquent\\Relations\\{of}"),
            vec![Ty::class(self.names.class(found.get(2)?.as_str()))],
        ))
    }

    /// The properties a constructor declares in its parameters.
    fn promoted(&mut self, node: Node<'_>, class: usize) {
        let comment = self.comment_of(node);
        let (full, templates) = self.context(Some(class));
        for each in field(node, "parameters").map(children).unwrap_or_default() {
            if each.kind() != "property_promotion_parameter" {
                continue;
            }
            let Some(name) = field(each, "name").and_then(|n| child(n, "name")) else {
                continue;
            };
            let mut def = Def::new(
                self.text(name),
                Kind::Property,
                name.byte_range(),
                each.byte_range(),
            );
            def.inside = Some(class);
            def.private = self.text(each).starts_with("private");
            def.says = squeezed(self.text(each), 200);
            let written = field(each, "type").map_or(Ty::Unknown, |t| {
                type_of(t, self.all, &self.names, Some(&full))
            });
            let said = comment.clone().map_or("", |c| cut(self.all, c));
            let told = param(said, &def.name, &self.names, &templates, Some(&full));
            def.ty = told.or(|| written);
            self.defs.push(def);
        }
    }

    fn properties(&mut self, node: Node<'_>, class: usize) {
        let comment = self.comment_of(node);
        let ty = self.typed(comment.as_ref(), "var", field(node, "type"), Some(class));
        let fixed = child(node, "static_modifier").is_some();
        let private = child(node, "visibility_modifier").is_some_and(|v| self.text(v) == "private");
        for each in children(node) {
            let Some(name) = (each.kind() == "property_element")
                .then(|| field(each, "name").and_then(|n| child(n, "name")))
                .flatten()
            else {
                continue;
            };
            let mut def = Def::new(
                self.text(name),
                Kind::Property,
                name.byte_range(),
                node.byte_range(),
            );
            def.inside = Some(class);
            def.fixed = fixed;
            def.private = private;
            def.ty = ty.clone();
            def.about = comment
                .clone()
                .map_or_else(String::new, |c| doc::words(cut(self.all, c)));
            def.says = squeezed(self.text(node).trim_end_matches(';'), 200);
            self.defs.push(def);
        }
    }

    fn constants(&mut self, node: Node<'_>, class: Option<usize>) {
        for each in children(node) {
            let Some(name) = (each.kind() == "const_element")
                .then(|| child(each, "name"))
                .flatten()
            else {
                continue;
            };
            let mut def = Def::new(
                self.text(name),
                Kind::Constant,
                name.byte_range(),
                node.byte_range(),
            );
            if class.is_none() {
                def.full = join(&self.names.space, &def.name);
            }
            def.inside = class;
            def.fixed = true;
            def.says = squeezed(self.text(node).trim_end_matches(';'), 200);
            self.defs.push(def);
        }
    }
}

/// What a comment says of a parameter.
pub fn param(
    comment: &str,
    name: &str,
    names: &Names,
    templates: &[String],
    own: Option<&str>,
) -> Ty {
    for tag in doc::tags(comment, 0) {
        if tag.name != "param" {
            continue;
        }
        let (ty, length) = doc::read(tag.text, names, templates, own);
        let rest = tag.text.get(length..).unwrap_or_default();
        let rest = rest.trim_start().trim_start_matches(['&', '.']);
        if rest
            .strip_prefix('$')
            .and_then(|r| r.strip_prefix(name))
            .is_some_and(|r| !r.starts_with(|c: char| c.is_alphanumeric() || c == '_'))
        {
            return ty;
        }
    }
    Ty::Unknown
}

/// A type as the code writes it.
pub fn type_of(node: Node<'_>, all: &str, names: &Names, own: Option<&str>) -> Ty {
    let written = text(node, all).trim_start_matches('?');
    match node.kind() {
        "named_type" | "name" | "qualified_name" | "relative_name" => {
            match written.to_ascii_lowercase().as_str() {
                "static" => Ty::This,
                "self" => own.map_or(Ty::Unknown, Ty::class),
                // Never the name of a class, whatever it looks like.
                _ if super::names::built_in(short(written)) => Ty::Unknown,
                _ => Ty::class(names.class(written)),
            }
        }
        "primitive_type" => Ty::Unknown,
        _ => children(node)
            .into_iter()
            .map(|n| type_of(n, all, names, own))
            .find(|t| *t != Ty::Unknown)
            .unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;
    use crate::tree::parse;

    pub fn defs(code: &str) -> Vec<Def> {
        let tree = parse(&tree_sitter_php::LANGUAGE_PHP.into(), code).unwrap();
        outline(tree.root_node(), code)
    }
    fn named<'a>(defs: &'a [Def], name: &str) -> &'a Def {
        defs.iter().find(|d| d.name == name).unwrap()
    }

    #[test]
    fn reads_a_class_and_what_it_is_tied_to() {
        let all = defs(
            "<?php
namespace App\\Models;
use Illuminate\\Database\\Eloquent\\{Model, Builder as B};
use App\\Concerns\\HasPrice;
/**
 * An order.
 * @property-read User $owner
 * @method static B<static> paid(int $x)
 * @mixin \\Foo<self>
 */
#[X]
final class Order extends Model implements \\Countable {
    /** @use HasPrice<User> */
    use HasPrice, Other;
    const A = 1;
    /** @var Line[] */
    protected $lines = [];
    public static ?self $last = null;
    public function __construct(private readonly User $user, int $n) {}
    /** Who pays. */
    public function payer(): ?User { return null; }
    public function items() { return $this->hasMany(Item::class); }
    public function shop(): BelongsTo { return $this->belongsTo(\\App\\Shop::class); }
    abstract protected function x(): static;
}",
        );
        let order = named(&all, "Order");
        assert_eq!(
            (order.full.as_str(), order.kind, order.about.as_str()),
            ("App\\Models\\Order", Kind::Class, "An order.")
        );
        let ties: Vec<_> = order
            .parents
            .iter()
            .map(|p| (p.name.as_str(), p.tie))
            .collect();
        assert_eq!(
            ties,
            [
                ("Illuminate\\Database\\Eloquent\\Model", Tie::Extends),
                ("Countable", Tie::Implements),
                ("App\\Concerns\\HasPrice", Tie::Uses),
                ("App\\Models\\Other", Tie::Uses),
                ("Foo", Tie::Mixin),
            ]
        );
        let user = Ty::class("App\\Models\\User");
        assert_eq!(order.parents[2].of, [Ty::class("App\\Models\\User")]);
        assert_eq!(
            (named(&all, "owner").told, &named(&all, "owner").ty),
            (true, &user)
        );
        let paid = named(&all, "paid");
        assert!(paid.fixed && paid.told);
        assert_eq!(
            paid.ty,
            Ty::Class(
                "Illuminate\\Database\\Eloquent\\Builder".into(),
                vec![Ty::This]
            )
        );
        assert_eq!(
            named(&all, "lines").ty,
            Ty::List(Box::new(Ty::class("App\\Models\\Line")))
        );
        assert_eq!(named(&all, "last").ty, Ty::class("App\\Models\\Order"));
        assert_eq!(
            (
                named(&all, "user").kind,
                named(&all, "user").private,
                &named(&all, "user").ty
            ),
            (Kind::Property, true, &user)
        );
        assert_eq!(
            (
                &named(&all, "payer").ty,
                named(&all, "payer").about.as_str()
            ),
            (&user, "Who pays.")
        );
        assert_eq!(
            named(&all, "items").ty,
            Ty::Class(
                "Illuminate\\Database\\Eloquent\\Relations\\HasMany".into(),
                vec![Ty::class("App\\Models\\Item")]
            )
        );
        assert!(named(&all, "x").open);
        assert_eq!(named(&all, "payer").says, "public function payer(): ?User");
    }

    #[test]
    fn reads_what_is_not_in_a_class() {
        let all = defs(
            "<?php
if (! function_exists('money')) { /** @return Order */ function money() {} }
const RATE = 2;
enum Suit: string { case Hearts = 'h'; const Wild = self::Hearts; }
return new class extends Migration { public function up() {} };
",
        );
        assert_eq!(
            (named(&all, "money").full.as_str(), &named(&all, "money").ty),
            ("money", &Ty::class("Order"))
        );
        assert_eq!(named(&all, "RATE").kind, Kind::Constant);
        assert_eq!(
            (named(&all, "Hearts").kind, &named(&all, "Hearts").ty),
            (Kind::Case, &Ty::This)
        );
        let up = named(&all, "up");
        assert_eq!(all[up.inside.unwrap()].parents[0].name, "Migration");
    }
}
