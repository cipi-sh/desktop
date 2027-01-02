//! Blade: the PHP that is inside a view, and the views it takes in.
//!
//! Everything that is not PHP becomes spaces, so that what is found in the
//! PHP is where it is in the view.

use std::ops::Range;

use crate::model::{Seen, Text, What};
use crate::text::cut;

/// A view, as PHP and what is not.
pub struct Blade {
    /// As long as the view, and only PHP, without `<?php`.
    pub php: String,
    /// The views and the components it takes in.
    pub seen: Vec<Seen>,
}

/// The directives PHP has under the same name, or under one as long.
const SAME: &[(&str, &str)] = &[
    ("foreach", "foreach"),
    ("forelse", "foreach"),
    ("for", "for"),
    ("while", "while"),
    ("if", "if"),
];

/// The ones that take a view as their first argument.
const VIEWS: &[&str] = &[
    "include",
    "includeIf",
    "includeWhen",
    "includeUnless",
    "includeFirst",
    "extends",
    "component",
    "each",
];

/// Separates a view from its PHP.
pub fn read(text: &str) -> Blade {
    let mut reader = Reader {
        text,
        php: text
            .bytes()
            .map(|b| if b == b'\n' { b'\n' } else { b' ' })
            .collect(),
        seen: Vec::new(),
    };
    reader.all();
    reader.php.push(b';');
    Blade {
        php: String::from_utf8(reader.php).unwrap_or_default(),
        seen: reader.seen,
    }
}

struct Reader<'a> {
    text: &'a str,
    php: Vec<u8>,
    seen: Vec<Seen>,
}

impl Reader<'_> {
    fn rest(&self, at: usize) -> &str {
        self.text.get(at..).unwrap_or_default()
    }

    fn put(&mut self, at: usize, what: &str) {
        if let Some(to) = self.php.get_mut(at..at + what.len()) {
            to.copy_from_slice(what.as_bytes());
        }
    }

    /// Keeps a piece as it is, after what ends the one before.
    fn keep(&mut self, mark: usize, range: Range<usize>) {
        self.put(mark, ";");
        let piece = cut(self.text, range.clone()).to_owned();
        self.put(range.start, &piece);
    }

    fn all(&mut self) {
        let mut at = 0;
        while at < self.text.len() {
            let rest = self.rest(at);
            let Some(next) = rest.find(['{', '@', '<']) else {
                break;
            };
            at += next;
            // What is still being written is not closed, and ends after the end.
            at = self.one(at).max(at + 1).min(self.text.len());
            while !self.text.is_char_boundary(at) {
                at += 1;
            }
        }
    }

    /// What begins at `at`, and where to go on from.
    fn one(&mut self, at: usize) -> usize {
        let rest = self.rest(at);
        let until = |from: usize, end: &str| {
            self.rest(from)
                .find(end)
                .map_or(self.text.len(), |n| from + n)
        };
        if rest.starts_with("{{--") {
            return until(at, "--}}") + 4;
        }
        for (open, close) in [
            ("{!!", "!!}"),
            ("{{{", "}}}"),
            ("{{", "}}"),
            ("<?=", "?>"),
            ("<?php", "?>"),
        ] {
            if rest.starts_with(open) {
                let end = until(at, close);
                self.keep(at, at + open.len()..end);
                return end + close.len();
            }
        }
        if rest.starts_with('@') {
            return self.directive(at);
        }
        if rest.starts_with('<') {
            return self.tag(at);
        }
        at + 1
    }

    fn directive(&mut self, at: usize) -> usize {
        let before = self.text.get(..at).and_then(|t| t.chars().next_back());
        let rest = self.rest(at + 1);
        // `@@if` is a text, and so is the one in an address.
        if rest.starts_with('@') {
            return at + 2;
        }
        let end = rest
            .find(|c: char| !c.is_alphanumeric())
            .unwrap_or(rest.len());
        let name = cut(rest, 0..end).to_owned();
        if name.is_empty() || before.is_some_and(char::is_alphanumeric) {
            return at + 1;
        }
        let after = at + 1 + end;
        let gap = self.rest(after).len() - self.rest(after).trim_start_matches(' ').len();
        let open = after + gap;
        if name == "verbatim" {
            return self
                .rest(at)
                .find("@endverbatim")
                .map_or(after, |n| at + n + 12);
        }
        if !self.rest(open).starts_with('(') {
            if name == "php" {
                let end = self
                    .rest(after)
                    .find("@endphp")
                    .map_or(self.text.len(), |n| after + n);
                self.keep(at, after..end);
                return end + 7;
            }
            return after;
        }
        let close = closing(self.text, open);
        self.keep(at, open + 1..close);
        // What PHP has keeps its name; of the others only the arguments count.
        if let Some((_, php)) = SAME.iter().find(|(blade, _)| *blade == name) {
            self.put(at + 1, php);
            self.put(open, "(");
            self.put(close, ")");
        } else if name == "php" {
            self.put(close, ";");
        } else {
            self.put(open, "[");
            self.put(close, "]");
        }
        let what = if VIEWS.contains(&name.as_str()) {
            Some(Text::View)
        } else if name == "livewire" {
            Some(Text::Livewire)
        } else if name == "lang" {
            Some(Text::Translation)
        } else {
            None
        };
        if let Some(what) = what {
            self.quoted(open + 1..close, what);
        }
        open + 1
    }

    /// The first text in some arguments.
    fn quoted(&mut self, range: Range<usize>, what: Text) {
        let inside = cut(self.text, range.clone());
        let Some(quote) = inside.find(['\'', '"']) else {
            return;
        };
        let mark = cut(inside, quote..quote + 1).to_owned();
        let Some(length) = cut(inside, quote + 1..inside.len()).find(&mark) else {
            return;
        };
        let at = range.start + quote + 1..range.start + quote + 1 + length;
        self.see(at.start - 1..at.end + 1, at, what);
    }

    fn see(&mut self, whole: Range<usize>, at: Range<usize>, what: Text) {
        let name = cut(self.text, at.clone()).to_owned();
        self.seen.push(Seen {
            at,
            whole,
            name,
            what: What::Text(what),
        });
    }

    /// `<x-button :of="$order">` and `<livewire:cart />`.
    fn tag(&mut self, at: usize) -> usize {
        let rest = self.rest(at);
        let slash = usize::from(rest.starts_with("</"));
        let name = at + 1 + slash;
        let (what, skip) = match self.rest(name) {
            r if r.starts_with("x-slot") => return name,
            r if r.starts_with("x-") => (Text::Component, 2),
            r if r.starts_with("livewire:") => (Text::Livewire, 9),
            _ => return at + 1,
        };
        let from = name + skip;
        let length = self
            .rest(from)
            .find(|c: char| !(c.is_alphanumeric() || matches!(c, '-' | '.' | ':' | '_')))
            .unwrap_or(0);
        if length == 0 {
            return from;
        }
        self.see(name..from + length, from..from + length, what);
        if slash == 0 {
            self.attributes(from + length);
        }
        from + length
    }

    fn attributes(&mut self, mut at: usize) {
        loop {
            let rest = self.rest(at);
            let Some(next) = rest.find([':', '>', '"', '{']) else {
                return;
            };
            let bound = cut(rest, 0..next).ends_with([' ', '\n', '\t']);
            at += next;
            let here = self.rest(at);
            if here.starts_with('>') || here.starts_with('{') {
                return;
            }
            if here.starts_with('"') {
                at += 1 + self.rest(at + 1).find('"').unwrap_or(here.len());
                at += 1;
                continue;
            }
            let Some(equals) =
                here.find(|c: char| !(c.is_alphanumeric() || matches!(c, ':' | '-' | '.' | '_')))
            else {
                return;
            };
            if bound && self.rest(at + equals).starts_with("=\"") && !here.starts_with("::") {
                let from = at + equals + 2;
                let to = from + self.rest(from).find('"').unwrap_or(0);
                self.keep(at, from..to);
                at = to + 1;
            } else {
                at += equals.max(1);
            }
        }
    }
}

/// Where the bracket at `open` is closed, outside of texts.
fn closing(text: &str, open: usize) -> usize {
    let mut depth = 0;
    let mut quote: Option<u8> = None;
    let mut skip = false;
    for (at, b) in text.bytes().enumerate().skip(open) {
        if skip {
            skip = false;
            continue;
        }
        match (quote, b) {
            (_, b'\\') => skip = true,
            (Some(q), b) if q == b => quote = None,
            (Some(_), _) => {}
            (None, b'\'' | b'"') => quote = Some(b),
            (None, b'(') => depth += 1,
            (None, b')') => {
                depth -= 1;
                if depth == 0 {
                    return at;
                }
            }
            _ => {}
        }
    }
    text.len()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use crate::tree::parse;

    const VIEW: &str = "@extends('layouts.app')
{{-- {{ $no }} --}}
@php($n = 1) @php $è = new Foo; @endphp
@foreach($orders as $order){{ $order->total() }}@if ($order->paid)
  <x-shop.badge :of=\"$order\" class=\"a:b\" :$n wire:model=\"x\">{!! $x !!}</x-shop.badge>
@endif @endforeach
<livewire:cart.line /> me@site.it @@if(x) <?php echo $z ?>
@includeWhen($a, 'partials.row', ['b' => Order::all()])
";

    #[test]
    fn keeps_the_php_where_it_is() {
        let blade = read(VIEW);
        assert_eq!(blade.php.len(), VIEW.len() + 1);
        for piece in [
            "$order->total()",
            "$è = new Foo",
            "\"$order\"",
            "$z",
            "Order::all()",
            "$n = 1",
        ] {
            let piece = piece.trim_matches('"');
            assert!(blade.php.contains(piece), "{piece}\n{}", blade.php);
        }
        assert_eq!(
            blade.php.find("$order->total()"),
            VIEW.find("$order->total()")
        );
        assert!(!blade.php.contains("$no") && !blade.php.contains("site"));
        let tree = parse(&tree_sitter_php::LANGUAGE_PHP_ONLY.into(), &blade.php).unwrap();
        assert!(
            !tree.root_node().has_error(),
            "{}\n{}",
            blade.php,
            tree.root_node().to_sexp()
        );
    }

    #[test]
    fn a_view_that_is_being_written_ends() {
        for text in [
            "<p>{{ $a",
            "{!! è",
            "{{-- a",
            "@php($a",
            "@php $a",
            "<?php $a",
            "<x-",
            "<x-card :a=\"",
            "@verbatim è",
            "@",
            "<livewire:",
        ] {
            assert_eq!(read(text).php.len(), text.len() + 1, "{text}");
        }
    }

    #[test]
    fn finds_the_views_it_takes_in() {
        let seen: Vec<_> = read(VIEW)
            .seen
            .into_iter()
            .map(|s| (s.name, s.what))
            .collect();
        let text = |name: &str, what| (name.to_owned(), What::Text(what));
        assert_eq!(
            seen,
            [
                text("layouts.app", Text::View),
                text("shop.badge", Text::Component),
                text("shop.badge", Text::Component),
                text("cart.line", Text::Livewire),
                text("partials.row", Text::View),
            ]
        );
    }
}
