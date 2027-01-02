//! What a piece of code defines, in each language.

use tree_sitter::Node;

use crate::lang::Family;
use crate::model::{Kind, Tie};
use crate::tree::{child, children, field};

/// A definition found in the code.
pub struct Found<'t> {
    /// What it is.
    pub kind: Kind,
    /// Its name.
    pub name: Node<'t>,
    /// What says its type.
    pub typed: Option<Node<'t>>,
    /// What it is tied to.
    pub parents: Vec<(Node<'t>, Tie)>,
    /// It has no body: others write it.
    pub open: bool,
    /// It is asked to the type, not to one of it.
    pub fixed: bool,
}

impl<'t> Found<'t> {
    fn new(kind: Kind, name: Node<'t>) -> Self {
        Self {
            kind,
            name,
            typed: None,
            parents: Vec::new(),
            open: false,
            fixed: false,
        }
    }
    fn typed(mut self, node: Option<Node<'t>>) -> Self {
        self.typed = node;
        self
    }
    fn tied(mut self, parents: Vec<Node<'t>>, tie: Tie) -> Self {
        self.parents.extend(parents.into_iter().map(|n| (n, tie)));
        self
    }
    fn open(mut self, open: bool) -> Self {
        self.open = open;
        self
    }
}

/// Where a definition is.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Place {
    /// Outside of everything.
    Top,
    /// In something that has members.
    Member,
    /// In a function: what it defines is its own.
    Inside,
}

/// What `node` defines by itself: not what is in it.
pub fn define(family: Family, node: Node<'_>, place: Place) -> Vec<Found<'_>> {
    match family {
        Family::Rust => rust(node, place),
        Family::Go => go(node, place),
        Family::Js => js(node, place),
        Family::Python => python(node, place),
        Family::Ruby => ruby(node, place),
        Family::Java => java(node),
        Family::Php => Vec::new(),
    }
}

fn function(place: Place) -> Kind {
    if place == Place::Member {
        Kind::Method
    } else {
        Kind::Function
    }
}

fn rust(node: Node<'_>, place: Place) -> Vec<Found<'_>> {
    let kind = match node.kind() {
        "struct_item" | "union_item" => Kind::Struct,
        "enum_item" => Kind::Enum,
        "trait_item" => Kind::Trait,
        "type_item" | "associated_type" => Kind::Type,
        "mod_item" => Kind::Module,
        "function_item" | "function_signature_item" => function(place),
        "const_item" | "static_item" => Kind::Constant,
        "field_declaration" => Kind::Property,
        "enum_variant" => Kind::Case,
        "macro_definition" => Kind::Macro,
        _ => return Vec::new(),
    };
    let Some(name) = field(node, "name") else {
        return Vec::new();
    };
    let mut bounds = field(node, "bounds").map(children).unwrap_or_default();
    let mut typed = field(node, "return_type").or_else(|| field(node, "type"));
    if kind == Kind::Type {
        // Another name of a type has what the type has.
        bounds.extend(typed.take());
    }
    vec![Found::new(kind, name)
        .typed(typed)
        .tied(bounds, Tie::Extends)
        .open(node.kind() == "function_signature_item")]
}

fn go(node: Node<'_>, place: Place) -> Vec<Found<'_>> {
    let mut cursor = node.walk();
    let names: Vec<_> = node
        .children_by_field_name("name", &mut cursor)
        .filter(Node::is_named)
        .collect();
    let ty = field(node, "type");
    match node.kind() {
        "type_spec" | "type_alias" => {
            let Some(name) = names.first().copied() else {
                return Vec::new();
            };
            let kind = match ty.map(|t| t.kind()) {
                Some("struct_type") => Kind::Struct,
                Some("interface_type") => Kind::Interface,
                _ => Kind::Type,
            };
            let parts = ty.map(children).unwrap_or_default();
            let embedded: Vec<_> = if kind == Kind::Struct {
                let list = parts.into_iter().flat_map(children);
                list.filter(|f| f.kind() == "field_declaration" && field(*f, "name").is_none())
                    .filter_map(|f| field(f, "type"))
                    .collect()
            } else if kind == Kind::Interface {
                parts
                    .into_iter()
                    .filter(|p| p.kind() == "type_elem")
                    .collect()
            } else {
                ty.into_iter().collect()
            };
            vec![Found::new(kind, name).tied(embedded, Tie::Extends)]
        }
        "function_declaration" => named(names, Kind::Function, field(node, "result")),
        "method_declaration" => named(names, Kind::Method, field(node, "result")),
        "method_elem" => named(names, Kind::Method, field(node, "result"))
            .into_iter()
            .map(|f| f.open(true))
            .collect(),
        "field_declaration" => named(names, Kind::Property, ty),
        "const_spec" | "var_spec" if place == Place::Top => named(names, Kind::Constant, ty),
        _ => Vec::new(),
    }
}

fn named<'t>(names: Vec<Node<'t>>, kind: Kind, ty: Option<Node<'t>>) -> Vec<Found<'t>> {
    let all = names.into_iter();
    all.map(|n| Found::new(kind, n).typed(ty)).collect()
}

fn js(node: Node<'_>, place: Place) -> Vec<Found<'_>> {
    let name = field(node, "name").or_else(|| field(node, "property"));
    let typed = field(node, "return_type").or_else(|| field(node, "type"));
    let kind = match node.kind() {
        "class_declaration" | "abstract_class_declaration" | "class" => Kind::Class,
        "interface_declaration" => Kind::Interface,
        "type_alias_declaration" => Kind::Type,
        "enum_declaration" => Kind::Enum,
        "internal_module" | "module" => Kind::Module,
        "function_declaration" | "generator_function_declaration" | "function_signature" => {
            Kind::Function
        }
        "method_definition" | "method_signature" | "abstract_method_signature" => Kind::Method,
        "public_field_definition" | "field_definition" | "property_signature" => Kind::Property,
        "enum_assignment" => Kind::Case,
        "property_identifier" if node.parent().is_some_and(|p| p.kind() == "enum_body") => {
            return vec![Found::new(Kind::Case, node)];
        }
        "pair" => {
            let makes = field(node, "value").is_some_and(runs);
            let key = field(node, "key").filter(|k| k.kind() == "property_identifier");
            return match key {
                Some(key) if makes => vec![Found::new(Kind::Method, key)],
                _ => Vec::new(),
            };
        }
        "required_parameter" | "optional_parameter" => {
            // One the constructor declares is a property too.
            let declares = child(node, "accessibility_modifier").is_some()
                || (0..node.child_count() as u32)
                    .any(|i| node.child(i).is_some_and(|c| c.kind() == "readonly"));
            let name = field(node, "pattern").filter(|n| declares && n.kind() == "identifier");
            return name
                .map(|n| vec![Found::new(Kind::Property, n).typed(typed)])
                .unwrap_or_default();
        }
        "variable_declarator" if place == Place::Top => {
            if field(node, "value").is_some_and(runs) {
                Kind::Function
            } else {
                Kind::Constant
            }
        }
        _ => return Vec::new(),
    };
    let Some(name) =
        name.filter(|n| n.kind().ends_with("identifier") && n.kind() != "nested_identifier")
    else {
        return Vec::new();
    };
    let mut found = Found::new(kind, name).typed(typed).open(matches!(
        node.kind(),
        "method_signature" | "abstract_method_signature"
    ));
    for part in children(node) {
        match part.kind() {
            "class_heritage" => {
                for each in children(part) {
                    found = match each.kind() {
                        "implements_clause" => found.tied(children(each), Tie::Implements),
                        "extends_clause" => {
                            found.tied(field(each, "value").into_iter().collect(), Tie::Extends)
                        }
                        // JavaScript has the name alone.
                        _ => found.tied(vec![each], Tie::Extends),
                    };
                }
            }
            "extends_type_clause" => found = found.tied(children(part), Tie::Extends),
            "type_identifier" | "generic_type" if kind == Kind::Type && part != name => {
                found = found.tied(vec![part], Tie::Extends);
            }
            _ => {}
        }
    }
    vec![found]
}

/// Whether a value is a function.
fn runs(node: Node<'_>) -> bool {
    matches!(
        node.kind(),
        "arrow_function" | "function_expression" | "function" | "generator_function"
    )
}

fn python(node: Node<'_>, place: Place) -> Vec<Found<'_>> {
    match node.kind() {
        "class_definition" => {
            let Some(name) = field(node, "name") else {
                return Vec::new();
            };
            let up = field(node, "superclasses")
                .map(children)
                .unwrap_or_default();
            let up = up
                .into_iter()
                .filter(|n| n.kind() != "keyword_argument")
                .collect();
            vec![Found::new(Kind::Class, name).tied(up, Tie::Extends)]
        }
        "function_definition" => field(node, "name")
            .map(|n| vec![Found::new(function(place), n).typed(field(node, "return_type"))])
            .unwrap_or_default(),
        "assignment" if place != Place::Inside => {
            let kind = if place == Place::Member {
                Kind::Property
            } else {
                Kind::Constant
            };
            field(node, "left")
                .filter(|n| n.kind() == "identifier")
                .map(|n| vec![Found::new(kind, n).typed(field(node, "type"))])
                .unwrap_or_default()
        }
        _ => Vec::new(),
    }
}

fn ruby(node: Node<'_>, place: Place) -> Vec<Found<'_>> {
    let name = field(node, "name").map(|n| {
        if n.kind() == "scope_resolution" {
            field(n, "name").unwrap_or(n)
        } else {
            n
        }
    });
    let Some(name) = name.or_else(|| field(node, "left").filter(|n| n.kind() == "constant")) else {
        return Vec::new();
    };
    match node.kind() {
        "class" => {
            let up = field(node, "superclass").map(children).unwrap_or_default();
            let taken = field(node, "body").map(children).unwrap_or_default();
            vec![Found::new(Kind::Class, name)
                .tied(up, Tie::Extends)
                .tied(mixed(&taken), Tie::Uses)]
        }
        "module" => {
            let taken = field(node, "body").map(children).unwrap_or_default();
            vec![Found::new(Kind::Trait, name).tied(mixed(&taken), Tie::Uses)]
        }
        "method" => vec![Found::new(function(place), name)],
        "singleton_method" => {
            let mut found = Found::new(function(place), name);
            found.fixed = true;
            vec![found]
        }
        "assignment" => vec![Found::new(Kind::Constant, name)],
        _ => Vec::new(),
    }
}

/// The modules in the `include` of a class: what they are is in its text.
fn mixed<'t>(body: &[Node<'t>]) -> Vec<Node<'t>> {
    body.iter()
        .filter(|n| n.kind() == "call" && field(**n, "receiver").is_none())
        .filter_map(|n| field(*n, "arguments"))
        .flat_map(children)
        .filter(|n| matches!(n.kind(), "constant" | "scope_resolution"))
        .collect()
}

fn java(node: Node<'_>) -> Vec<Found<'_>> {
    let name = field(node, "name");
    let kind = match node.kind() {
        "class_declaration" | "record_declaration" => Kind::Class,
        "interface_declaration" | "annotation_type_declaration" => Kind::Interface,
        "enum_declaration" => Kind::Enum,
        "method_declaration" => Kind::Method,
        "enum_constant" => Kind::Case,
        "field_declaration" | "constant_declaration" => {
            return children(node)
                .into_iter()
                .filter(|n| n.kind() == "variable_declarator")
                .filter_map(|n| field(n, "name"))
                .map(|n| Found::new(Kind::Property, n).typed(field(node, "type")))
                .collect();
        }
        "formal_parameter"
            if node
                .parent()
                .and_then(|p| p.parent())
                .is_some_and(|p| p.kind() == "record_declaration") =>
        {
            Kind::Property
        }
        _ => return Vec::new(),
    };
    let Some(name) = name else { return Vec::new() };
    let mut found = Found::new(kind, name).typed(field(node, "type"));
    for part in children(node) {
        let types = || {
            let all = children(part).into_iter();
            all.flat_map(|n| {
                if n.kind() == "type_list" {
                    children(n)
                } else {
                    vec![n]
                }
            })
            .collect()
        };
        found = match part.kind() {
            "superclass" | "extends_interfaces" => found.tied(types(), Tie::Extends),
            "super_interfaces" => found.tied(types(), Tie::Implements),
            _ => found,
        };
    }
    let open = kind == Kind::Method && field(node, "body").is_none();
    vec![found.open(open)]
}
