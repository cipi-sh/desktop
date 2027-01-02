//! Shorthands over a syntax tree.

use std::ops::Range;

use tree_sitter::{Language, Node, Parser, Tree};

use crate::text::cut;

/// Reads a text. None only when the parser gives up.
pub fn parse(language: &Language, text: &str) -> Option<Tree> {
    let mut parser = Parser::new();
    parser.set_language(language).ok()?;
    parser.parse(text, None)
}

/// The named children of a node.
pub fn children(node: Node<'_>) -> Vec<Node<'_>> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor).collect()
}

/// The first child of a kind.
pub fn child<'a>(node: Node<'a>, kind: &str) -> Option<Node<'a>> {
    children(node).into_iter().find(|n| n.kind() == kind)
}

/// The text of a node.
pub fn text<'a>(node: Node<'_>, all: &'a str) -> &'a str {
    cut(all, node.byte_range())
}

/// A field of a node.
pub fn field<'a>(node: Node<'a>, name: &str) -> Option<Node<'a>> {
    node.child_by_field_name(name)
}

/// The smallest node that holds a range.
pub fn at<'a>(root: Node<'a>, range: &Range<usize>) -> Option<Node<'a>> {
    root.named_descendant_for_byte_range(range.start, range.end)
}

/// The nodes around one, from the nearest.
pub fn around(node: Node<'_>) -> impl Iterator<Item = Node<'_>> {
    std::iter::successors(node.parent(), Node::parent)
}
