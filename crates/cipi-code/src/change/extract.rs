//! A piece of code on its own: in a variable, in a method, or back in place.

use std::collections::HashSet;
use std::ops::Range;

use tree_sitter::Node;

use super::{good_name, No, Piece, Plan};
use crate::file::Said;
use crate::lang::{Family, Lang};
use crate::model::{Kind, Seen, What};
use crate::other::vue;
use crate::project::Project;
use crate::text::{cut, indent, Lines};
use crate::tree::{around, at, child, children, field, parse, text as text_of};

/// The code of a file: of a component, only its script.
fn code(text: &str, lang: Lang) -> String {
    if lang == Lang::Vue {
        vue::read(text).0
    } else {
        text.to_owned()
    }
}

/// A selection without the space around it.
fn trimmed(text: &str, range: &Range<usize>) -> Range<usize> {
    let inside = cut(text, range.clone());
    let from = range.start + inside.len() - inside.trim_start().len();
    from..from.max(range.end - (inside.len() - inside.trim_end().len()))
}

fn is_block(kind: &str) -> bool {
    matches!(
        kind,
        "compound_statement"
            | "program"
            | "colon_block"
            | "statement_block"
            | "block"
            | "source_file"
            | "statement_list"
            | "module"
            | "body_statement"
            | "then"
            | "case_statement"
            | "default_statement"
    )
}

/// Whether a node is a value, and not a statement or a name in a definition.
fn is_value(node: Node<'_>) -> bool {
    let kind = node.kind();
    let never = kind.ends_with("_statement")
        || kind.ends_with("_declaration")
        || kind.ends_with("_definition")
        || kind.ends_with("_item")
        || kind.ends_with("_clause")
        || kind.ends_with("_modifier");
    let plain = matches!(
        kind,
        "variable_name"
            | "identifier"
            | "name"
            | "qualified_name"
            | "namespace_name"
            | "property_identifier"
            | "field_identifier"
            | "type_identifier"
            | "arguments"
            | "argument"
            | "argument_list"
            | "comment"
            | "formal_parameters"
            | "parameters"
            | "named_type"
            | "primitive_type"
            | "union_type"
            | "optional_type"
            | "php_tag"
            | "string_content"
            | "string_fragment"
            | "array_element_initializer"
            | "pair"
            | "variable_declarator"
            | "let_declaration"
            | "text"
            | "expression_list"
            | "statement_list"
            | "block"
            | "compound_statement"
            | "statement_block"
            | "declaration_list"
            | "class_body"
            | "assignment"
    );
    let parent = node.parent();
    let left = parent.is_some_and(|p| {
        ["left", "name", "pattern"]
            .iter()
            .any(|f| field(p, f) == Some(node))
            && (p.kind().contains("assign") || p.kind().contains("declarat"))
    });
    !never && !plain && !left && node.is_named()
}

/// The value that is exactly what is selected.
fn value<'t>(root: Node<'t>, range: &Range<usize>) -> Option<Node<'t>> {
    let mut node = at(root, range)?;
    if node.byte_range() != *range {
        return None;
    }
    // Some nodes are only a wrapping: the first that is a value.
    loop {
        if is_value(node) {
            return Some(node);
        }
        node = node.parent().filter(|p| p.byte_range() == *range)?;
    }
}

/// The statement a node is in, and whether it can be left: what is in an
/// arrow function has no place before it.
fn statement(node: Node<'_>) -> Result<Node<'_>, No> {
    let mut now = node;
    for up in around(node) {
        if is_block(up.kind()) {
            return Ok(now);
        }
        let arrow = matches!(
            up.kind(),
            "arrow_function" | "closure_expression" | "lambda" | "lambda_expression"
        );
        if arrow || up.kind() == "match_conditional_expression" {
            return Err(
                "It is in a function that is only a value: there is no line before it.".into(),
            );
        }
        if matches!(
            up.kind(),
            "class_declaration"
                | "declaration_list"
                | "class_body"
                | "property_declaration"
                | "const_declaration"
                | "enum_declaration"
        ) {
            return Err("It is not in a function.".into());
        }
        now = up;
    }
    Err("There is no line before it.".into())
}

/// A name for a value, from what it is.
fn suggested(node: Node<'_>, all: &str) -> String {
    let named = match node.kind() {
        "member_call_expression"
        | "nullsafe_member_call_expression"
        | "scoped_call_expression"
        | "member_access_expression"
        | "nullsafe_member_access_expression" => field(node, "name"),
        "function_call_expression" | "call_expression" | "call" => field(node, "function")
            .or_else(|| field(node, "method"))
            .map(|n| {
                ["property", "field", "attribute", "name"]
                    .iter()
                    .find_map(|f| field(n, f))
                    .unwrap_or(n)
            }),
        "member_expression" | "field_expression" | "selector_expression" | "attribute" => {
            ["property", "field", "attribute"]
                .iter()
                .find_map(|f| field(node, f))
        }
        "object_creation_expression" | "new_expression" => field(node, "constructor")
            .or_else(|| child(node, "name"))
            .or_else(|| child(node, "qualified_name"))
            .or_else(|| field(node, "type")),
        _ => None,
    };
    let word = named.map_or(
        match node.kind() {
            "string"
            | "encapsed_string"
            | "template_string"
            | "interpreted_string_literal"
            | "string_literal" => "text",
            "integer" | "float" | "number" | "integer_literal" | "float_literal"
            | "int_literal" => "amount",
            "array_creation_expression" | "array" | "list" | "array_expression" => "items",
            "anonymous_function" | "arrow_function" | "closure_expression" => "callback",
            _ => "value",
        },
        |n| text_of(n, all),
    );
    let word = word
        .rsplit(['\\', ':', '.', '!'])
        .find(|w| !w.is_empty())
        .unwrap_or("value");
    let bare = ["get", "find", "fetch", "make", "to"]
        .iter()
        .find_map(|p| {
            word.strip_prefix(p)
                .filter(|r| r.starts_with(char::is_uppercase))
        })
        .unwrap_or(word);
    let mut letters = bare.chars();
    let out: String = letters
        .next()
        .map(|c| c.to_lowercase().chain(letters).collect())
        .unwrap_or_default();
    if out.chars().all(|c| c.is_alphanumeric() || c == '_') && !out.is_empty() {
        out
    } else {
        "value".to_owned()
    }
}

/// The name a selection could have as a variable. An error when it is not
/// something that can be one.
pub(super) fn variable_name(text: &str, lang: Lang, range: &Range<usize>) -> Result<String, No> {
    if lang == Lang::Blade {
        return Err("A view has no line to put it on.".into());
    }
    let all = code(text, lang);
    let tree = parse(&lang.grammar(), &all).ok_or("The file cannot be read.")?;
    let node = value(tree.root_node(), &trimmed(text, range)).ok_or("Select all of a value.")?;
    statement(node)?;
    let name = suggested(node, &all);
    let dollar = if lang.family() == Family::Php {
        "$"
    } else {
        ""
    };
    let taken = |n: &str| {
        crate::text::words(text, n)
            .any(|at| dollar.is_empty() || cut(text, at.saturating_sub(1)..at) == dollar)
    };
    let free = std::iter::once(name.clone())
        .chain((2..50).map(|i| format!("{name}{i}")))
        .find(|n| !taken(n));
    Ok(free.unwrap_or(name))
}

pub(super) fn variable(
    path: &str,
    text: &str,
    lang: Lang,
    range: &Range<usize>,
    name: &str,
) -> Result<Plan, No> {
    let family = lang.family();
    let name = if family == Family::Php {
        name.trim_start_matches('$')
    } else {
        name
    };
    good_name(name, family, Some(Kind::Variable))?;
    let all = code(text, lang);
    let tree = parse(&lang.grammar(), &all).ok_or("The file cannot be read.")?;
    let range = trimmed(text, range);
    let node = value(tree.root_node(), &range).ok_or("Select all of a value.")?;
    let line = statement(node)?;
    let said = cut(text, range.clone());
    let (written, before, end) = match family {
        Family::Php => (format!("${name}"), format!("${name} = "), ";"),
        Family::Js => (
            name.to_owned(),
            format!("const {name} = "),
            if text.contains(";\n") || !text.contains('\n') {
                ";"
            } else {
                ""
            },
        ),
        Family::Rust => (name.to_owned(), format!("let {name} = "), ";"),
        Family::Java => (name.to_owned(), format!("var {name} = "), ";"),
        Family::Go => (name.to_owned(), format!("{name} := "), ""),
        Family::Python | Family::Ruby => (name.to_owned(), format!("{name} = "), ""),
    };
    let mut plan = Plan::new(format!("Extract {written}"));
    let space =
        indent(Lines::new(text).line(text, Lines::new(text).place(text, line.start_byte()).0))
            .to_owned();
    let pieces = if line.kind() == "expression_statement" && line.named_child(0) == Some(node) {
        // It is all there is on the line.
        vec![Piece {
            at: range.start..range.start,
            text: before,
            sure: true,
        }]
    } else {
        vec![
            Piece {
                at: line.start_byte()..line.start_byte(),
                text: format!("{before}{said}{end}\n{space}"),
                sure: true,
            },
            Piece {
                at: range,
                text: written,
                sure: true,
            },
        ]
    };
    plan.cursor = Some((
        path.to_owned(),
        line.start_byte() + usize::from(family == Family::Php),
    ));
    plan.change(path, text, pieces);
    Ok(plan)
}

// ── Back in place ───────────────────────────────────────────────────────

/// How a mention of a variable is used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Way {
    /// Its value is asked.
    Read,
    /// It gets a value, and the one before is lost.
    Write,
    /// Both: `$a += 1`, `$a[] = 1`.
    Both,
}

/// How the variable of a node is used.
fn way(node: Node<'_>) -> Way {
    let mut now = node;
    for up in around(node).take(8) {
        match up.kind() {
            "assignment_expression"
            | "assignment"
            | "short_var_declaration"
            | "assignment_statement" => {
                if field(up, "left")
                    .is_some_and(|l| l == now || l.byte_range().contains(&node.start_byte()))
                {
                    let part = now.kind().contains("subscript")
                        || now.kind().contains("member")
                        || now.kind().contains("index")
                        || now.kind().contains("field")
                        || now.kind().contains("selector");
                    return if part { Way::Both } else { Way::Write };
                }
                return Way::Read;
            }
            "reference_assignment_expression"
            | "augmented_assignment_expression"
            | "augmented_assignment"
            | "operator_assignment"
            | "compound_assignment_expr"
            | "update_expression"
            | "by_ref"
            | "reference_modifier" => {
                return Way::Both;
            }
            "variable_declarator" | "let_declaration" => {
                let name = field(up, "name").or_else(|| field(up, "pattern"));
                return if name.is_some_and(|n| n.byte_range().contains(&node.start_byte())) {
                    Way::Write
                } else {
                    Way::Read
                };
            }
            // `foreach ($all as $one)`: what is after `as` is written.
            "foreach_statement" => {
                let first = children(up).first().copied();
                let body = field(up, "body");
                return if first == Some(now) || body == Some(now) {
                    Way::Read
                } else {
                    Way::Write
                };
            }
            "pair" if up.parent().is_some_and(|p| p.kind() == "foreach_statement") => {}
            "for_in_statement" | "for_statement" => {
                return if field(up, "left") == Some(now) {
                    Way::Write
                } else {
                    Way::Read
                };
            }
            "catch_clause" => {
                return if field(up, "name") == Some(now) {
                    Way::Write
                } else {
                    Way::Read
                }
            }
            "simple_parameter" | "required_parameter" | "optional_parameter"
            | "formal_parameters" | "variadic_parameter" | "parameter" => return Way::Write,
            "subscript_expression"
            | "index_expression"
            | "list_literal"
            | "array_creation_expression"
            | "array_element_initializer"
            | "array_pattern"
            | "object_pattern"
            | "expression_list"
            | "variable_name"
            | "member_access_expression" => {}
            _ => return Way::Read,
        }
        now = up;
    }
    Way::Read
}

fn ways<'t>(root: Node<'t>, said: &Said, seen: &Seen) -> Vec<(Range<usize>, Node<'t>, Way)> {
    let all = said
        .seen
        .iter()
        .filter(|s| s.what == seen.what && s.name == seen.name);
    all.filter_map(|s| {
        let node = at(root, &s.whole)?;
        Some((s.whole.clone(), node, way(node)))
    })
    .collect()
}

/// Where a variable gets its value, and where that goes.
struct Inline {
    line: Range<usize>,
    value: Range<usize>,
    /// It may need brackets.
    loose: bool,
    /// Asking for it twice is not the same as once.
    busy: bool,
    uses: Vec<(Range<usize>, bool)>,
}

pub(super) fn inlines(text: &str, lang: Lang, said: &Said, seen: &Seen) -> Result<(), No> {
    find(text, lang, said, seen).map(|_| ())
}

fn find(text: &str, lang: Lang, said: &Said, seen: &Seen) -> Result<Inline, No> {
    let name = seen.name.trim_start_matches('$');
    if !matches!(seen.what, What::Variable(_)) {
        return Err("Only a variable can be put in its place.".into());
    }
    let all = code(text, lang);
    let tree = parse(&lang.grammar(), &all).ok_or("The file cannot be read.")?;
    let ways = ways(tree.root_node(), said, seen);
    let writes: Vec<_> = ways.iter().filter(|(_, _, w)| *w != Way::Read).collect();
    let [(from, node, Way::Write)] = writes.as_slice() else {
        return Err(format!(
            "{name} gets a value more than once, or from outside."
        ));
    };
    let up = around(*node).find(|n| {
        matches!(
            n.kind(),
            "assignment_expression"
                | "assignment"
                | "variable_declarator"
                | "let_declaration"
                | "short_var_declaration"
        )
    });
    let (up, value) = up
        .and_then(|u| Some((u, field(u, "right").or_else(|| field(u, "value"))?)))
        .ok_or_else(|| format!("{name} does not get its value here."))?;
    let whole = ["left", "name", "pattern"]
        .iter()
        .find_map(|f| field(up, f))
        .is_some_and(|l| l.byte_range() == *from || l.end_byte() == from.end);
    let line = std::iter::once(up)
        .chain(around(up))
        .find(|n| n.parent().is_some_and(|p| is_block(p.kind())));
    let line = line.filter(|l| {
        whole
            && (l.kind().contains("expression_statement")
                || l.kind().contains("declaration")
                || l.kind().contains("assignment")
                || l.kind().contains("var_declaration"))
    });
    let line = line.ok_or_else(|| format!("{name} gets its value inside of something else."))?;
    let more = children(line)
        .iter()
        .filter(|n| n.kind() == "variable_declarator")
        .count()
        > 1;
    if more {
        return Err("The line gives a value to others too.".into());
    }
    let kind = value.kind();
    let loose = [
        "binary",
        "conditional",
        "ternary",
        "assignment",
        "arrow",
        "closure",
        "lambda",
        "cast",
        "unary",
        "creation",
        "new_",
        "clone",
        "match",
        "anonymous",
        "await",
        "as_",
        "range",
        "not_",
        "boolean_",
        "comparison",
    ]
    .iter()
    .any(|k| kind.contains(k))
        && kind != "array_creation_expression";
    let busy = {
        let mut left = vec![value];
        let mut found = false;
        while let Some(n) = left.pop() {
            found |= n.kind().contains("call")
                || n.kind().contains("creation")
                || n.kind() == "new_expression";
            left.extend(children(n));
        }
        found
    };
    let mut uses = Vec::new();
    for (range, node, way) in &ways {
        if *way != Way::Read {
            continue;
        }
        let parent = node.parent();
        let kind = parent.map_or("", |p| p.kind());
        if kind.contains("string") || kind.contains("heredoc") {
            return Err(format!("{name} is in the middle of a text."));
        }
        if kind.starts_with("shorthand") || node.kind().starts_with("shorthand") {
            return Err(format!("{name} is the name of a key too."));
        }
        let tight = kind.contains("binary")
            || kind.contains("unary")
            || kind.contains("member")
            || kind.contains("call") && parent.and_then(|p| field(p, "function")) == Some(*node)
            || kind.contains("subscript")
            || kind.contains("cast")
            || kind.contains("conditional")
            || kind.contains("selector")
            || kind.contains("field_expression")
            || kind.contains("comparison")
            || kind.contains("not_");
        uses.push((range.clone(), tight));
    }
    if uses.is_empty() {
        return Err(format!("Nobody uses {name}."));
    }
    Ok(Inline {
        line: line.byte_range(),
        value: value.byte_range(),
        loose,
        busy,
        uses,
    })
}

pub(super) fn inline(
    path: &str,
    text: &str,
    lang: Lang,
    said: &Said,
    seen: &Seen,
) -> Result<Plan, No> {
    let found = find(text, lang, said, seen)?;
    let name = seen.name.trim_start_matches('$');
    let mut plan = Plan::new(format!("Put the value of {name} in its place"));
    if found.busy && found.uses.len() > 1 {
        plan.notes.push(format!(
            "It was worked out once, and will be {} times.",
            found.uses.len()
        ));
    }
    let value = cut(text, found.value);
    let mut pieces: Vec<Piece> = found
        .uses
        .into_iter()
        .map(|(at, tight)| Piece {
            at,
            text: if tight && found.loose {
                format!("({value})")
            } else {
                value.to_owned()
            },
            sure: true,
        })
        .collect();
    // The line goes away, with what ends it.
    let lines = Lines::new(text);
    let first = lines.place(text, found.line.start).0;
    let last = lines.place(text, found.line.end).0;
    let rest = cut(text, found.line.end..text.len());
    let end = found.line.end + usize::from(rest.starts_with(';'));
    let alone = cut(text, lines.start(first)..found.line.start)
        .trim()
        .is_empty()
        && cut(text, end..lines.start(last) + lines.line(text, last).len())
            .trim()
            .is_empty();
    let at = if alone {
        lines.start(first)..lines.start(last + 1).max(end)
    } else {
        found.line.start..end
    };
    pieces.push(Piece {
        at,
        text: String::new(),
        sure: true,
    });
    plan.change(path, text, pieces);
    Ok(plan)
}

// ── Methods ─────────────────────────────────────────────────────────────

/// What is selected in a method: a value, or some of its lines.
struct Chosen<'t> {
    method: Node<'t>,
    value: bool,
    nodes: Vec<Node<'t>>,
    at: Range<usize>,
}

fn chosen<'t>(root: Node<'t>, text: &str, range: &Range<usize>) -> Result<Chosen<'t>, No> {
    let at_ = trimmed(text, range);
    let node = at(root, &at_).ok_or("Select some lines, or a value.")?;
    let method = std::iter::once(node)
        .chain(around(node))
        .find(|n| n.kind() == "method_declaration")
        .ok_or("It has to be in a method.")?;
    let body = field(method, "body").map_or(0..0, |b| b.byte_range());
    if at_.start <= body.start || at_.end >= body.end {
        return Err("Select some lines of a method, or a value.".into());
    }
    if let Some(value) = value(root, &at_) {
        if value
            .parent()
            .is_none_or(|p| p.kind() != "expression_statement")
        {
            return Ok(Chosen {
                method,
                value: true,
                nodes: vec![value],
                at: at_,
            });
        }
    }
    let block = std::iter::once(node)
        .chain(around(node))
        .find(|n| is_block(n.kind()))
        .ok_or("Select whole lines.")?;
    let nodes: Vec<Node<'t>> = children(block)
        .into_iter()
        .filter(|n| n.start_byte() < at_.end && at_.start < n.end_byte())
        .collect();
    let whole = nodes.first().is_some_and(|n| n.start_byte() == at_.start)
        && nodes
            .last()
            .is_some_and(|n| n.end_byte() == at_.end || n.end_byte() == at_.end + 1);
    if !whole {
        return Err("Select whole lines.".into());
    }
    let end = nodes.last().map_or(at_.end, Node::end_byte);
    Ok(Chosen {
        method,
        value: false,
        nodes,
        at: at_.start..end,
    })
}

pub(super) fn takes_method(text: &str, range: &Range<usize>) -> bool {
    parse(&Lang::Php.grammar(), text).is_some_and(|t| chosen(t.root_node(), text, range).is_ok())
}

/// What leaves a piece of code: a `return`, a `break` of a loop outside.
fn leaves(nodes: &[Node<'_>]) -> (usize, bool, bool) {
    let (mut returns, mut out, mut yields) = (0, false, false);
    let mut left: Vec<(Node<'_>, bool)> = nodes.iter().map(|n| (*n, false)).collect();
    while let Some((node, looped)) = left.pop() {
        match node.kind() {
            "anonymous_function"
            | "arrow_function"
            | "function_definition"
            | "class_declaration" => continue,
            "return_statement" => returns += 1,
            "break_statement" | "continue_statement" if !looped => out = true,
            "yield_expression" => yields = true,
            _ => {}
        }
        let inner = looped
            || matches!(
                node.kind(),
                "foreach_statement"
                    | "for_statement"
                    | "while_statement"
                    | "do_statement"
                    | "switch_statement"
            );
        left.extend(children(node).into_iter().map(|n| (n, inner)));
    }
    (returns, out, yields)
}

impl Project {
    pub(super) fn extract_method(
        &mut self,
        path: &str,
        text: &str,
        range: &Range<usize>,
        name: &str,
    ) -> Result<Plan, No> {
        good_name(name, Family::Php, Some(Kind::Method))?;
        let tree = parse(&Lang::Php.grammar(), text).ok_or("The file cannot be read.")?;
        let root = tree.root_node();
        let Chosen {
            method,
            value,
            nodes,
            at: range,
        } = chosen(root, text, range)?;
        let said = self.said(path).ok_or("The file is not there any more.")?;
        let class = said
            .defs
            .iter()
            .enumerate()
            .filter(|(_, d)| d.kind.holds() && d.whole.contains(&range.start))
            .min_by_key(|(_, d)| d.whole.len());
        let taken = class.is_some_and(|(i, _)| {
            said.defs.iter().any(|d| {
                d.inside == Some(i)
                    && d.kind == Kind::Method
                    && !d.told
                    && d.name.eq_ignore_ascii_case(name)
            })
        });
        if taken {
            return Err(format!("There is a {name} here already."));
        }
        let (returns, out, yields) = leaves(&nodes);
        if yields {
            return Err(
                "It gives one value at a time with yield, and that cannot be moved.".into(),
            );
        }
        if out {
            return Err("It leaves a loop that is not selected.".into());
        }
        let last = nodes.last().is_some_and(|n| n.kind() == "return_statement");
        if returns > 0 && !last {
            return Err(
                "It has a return in the middle: what comes after would not know of it.".into(),
            );
        }

        // What it needs, and what it leaves for after.
        let looped = around(nodes.first().copied().unwrap_or(root))
            .take_while(|n| *n != method)
            .any(|n| {
                matches!(
                    n.kind(),
                    "foreach_statement" | "for_statement" | "while_statement" | "do_statement"
                )
            });
        let mut known = HashSet::new();
        let (mut needs, mut gives): (Vec<String>, Vec<String>) = (Vec::new(), Vec::new());
        for seen in said
            .seen
            .iter()
            .filter(|s| matches!(s.what, What::Variable(_)) && range.contains(&s.at.start))
        {
            if !known.insert(seen.name.clone()) {
                continue;
            }
            let What::Variable(scope) = &seen.what else {
                continue;
            };
            // A function inside of it has its own.
            if scope.start > range.start {
                continue;
            }
            let ways = ways(root, &said, seen);
            let before = ways.iter().any(|(at, _, _)| at.start < range.start);
            let after = ways.iter().any(|(at, _, _)| at.start >= range.end);
            let first = ways
                .iter()
                .find(|(at, _, _)| range.contains(&at.start))
                .map(|(_, _, w)| *w);
            let written = ways
                .iter()
                .any(|(at, _, w)| range.contains(&at.start) && *w != Way::Read);
            // `$a = $a + 1` asks for it before it gives it.
            let asked = ways.iter().any(|(at, n, w)| {
                range.contains(&at.start)
                    && *w == Way::Read
                    && around(*n).any(|u| {
                        u.kind() == "assignment_expression"
                            && field(u, "left").is_some_and(|l| {
                                text_of(l, text).trim_start_matches('$') == seen.name
                            })
                            && first == Some(Way::Write)
                            && ways
                                .iter()
                                .find(|(a, _, _)| range.contains(&a.start))
                                .is_some_and(|(a, _, _)| u.byte_range().contains(&a.start))
                    })
            });
            if before && (first != Some(Way::Write) || asked) {
                needs.push(seen.name.clone());
            }
            if written && (after || (looped && before)) && !last {
                gives.push(seen.name.clone());
            }
        }

        let fixed = child(method, "static_modifier").is_some();
        let list = field(method, "parameters")
            .map(children)
            .unwrap_or_default();
        let typed = |name: &str| {
            let found = list.iter().find(|p| {
                field(**p, "name").is_some_and(|n| text_of(n, text).trim_start_matches('$') == name)
            });
            found
                .and_then(|p| field(*p, "type"))
                .map_or_else(String::new, |t| format!("{} ", text_of(t, text)))
        };
        let parameters = needs
            .iter()
            .map(|n| format!("{}${n}", typed(n)))
            .collect::<Vec<_>>()
            .join(", ");
        let arguments = needs
            .iter()
            .map(|n| format!("${n}"))
            .collect::<Vec<_>>()
            .join(", ");
        let given = match gives.as_slice() {
            [] => None,
            [one] => Some(format!("${one}")),
            many => Some(format!(
                "[{}]",
                many.iter()
                    .map(|n| format!("${n}"))
                    .collect::<Vec<_>>()
                    .join(", ")
            )),
        };
        let call = format!(
            "{}{name}({arguments})",
            if fixed { "self::" } else { "$this->" }
        );

        let lines = Lines::new(text);
        let space = indent(lines.line(text, lines.place(text, method.start_byte()).0)).to_owned();
        let inner = format!("{space}    ");
        let piece = cut(text, range.clone());
        let old = indent(lines.line(text, lines.place(text, range.start).0)).to_owned();
        let heredoc = piece.contains("<<<");
        let body: Vec<String> = piece
            .lines()
            .enumerate()
            .map(|(i, line)| match line.strip_prefix(old.as_str()) {
                _ if line.trim().is_empty() => String::new(),
                Some(rest) if i > 0 && !heredoc => format!("{inner}{rest}"),
                _ if i == 0 => format!("{inner}{line}"),
                _ => line.to_owned(),
            })
            .collect();
        let mut body = body.join("\n");
        let result = if last {
            // All of it was the end of the method.
            field(method, "return_type")
                .map_or_else(String::new, |t| format!(": {}", text_of(t, text)))
        } else if value {
            body = format!("{inner}return {};", body.trim_start());
            String::new()
        } else if let Some(given) = &given {
            body.push_str(&format!("\n\n{inner}return {given};"));
            if given.starts_with('[') {
                ": array".to_owned()
            } else {
                String::new()
            }
        } else {
            ": void".to_owned()
        };
        let fixed = if fixed { "static " } else { "" };
        let written = format!("\n\n{space}private {fixed}function {name}({parameters}){result}\n{space}{{\n{body}\n{space}}}");
        let now = if value {
            call
        } else if last {
            format!("return {call};")
        } else if let Some(given) = given {
            format!("{given} = {call};")
        } else {
            format!("{call};")
        };
        let mut plan = Plan::new(format!("Extract {name}()"));
        let end = method.end_byte();
        plan.cursor = Some((path.to_owned(), range.start));
        plan.change(
            path,
            text,
            vec![
                Piece {
                    at: range,
                    text: now,
                    sure: true,
                },
                Piece {
                    at: end..end,
                    text: written,
                    sure: true,
                },
            ],
        );
        Ok(plan)
    }
}
