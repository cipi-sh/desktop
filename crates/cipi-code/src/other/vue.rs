//! Components: the script is read, and so are the names their template uses.

use std::ops::Range;

/// A component with only what is code, as long as the component, and the tags
/// that are other components.
pub fn read(text: &str) -> (String, Vec<Range<usize>>) {
    let mut out: Vec<u8> = text
        .bytes()
        .map(|b| if b == b'\n' { b'\n' } else { b' ' })
        .collect();
    let mut tags = Vec::new();
    let mut at = 0;
    while let Some(open) = find(text, at, "<") {
        let rest = text.get(open..).unwrap_or_default();
        if rest.starts_with("<script") {
            let from = find(text, open, ">").map_or(text.len(), |n| n + 1);
            let to = find(text, from, "</script").unwrap_or(text.len());
            keep(text, &mut out, from..to, None);
            at = to + 1;
        } else if rest.starts_with("<style") {
            at = find(text, open, "</style").unwrap_or(text.len()) + 1;
        } else if rest.starts_with("<!--") {
            at = find(text, open, "-->").unwrap_or(text.len());
        } else {
            let close = tag(text, open, &mut out, &mut tags);
            at = close.max(open + 1);
            // What is between two tags is text, except in double brackets.
            let end = find(text, at, "<").unwrap_or(text.len());
            while let Some(from) = find(text, at, "{{").filter(|n| *n < end) {
                let to = find(text, from, "}}").unwrap_or(text.len());
                keep(text, &mut out, from + 2..to, Some(from));
                at = to;
            }
        }
    }
    (String::from_utf8(out).unwrap_or_default(), tags)
}

fn find(text: &str, from: usize, what: &str) -> Option<usize> {
    text.get(from..)?.find(what).map(|n| from + n)
}

fn keep(text: &str, out: &mut [u8], range: Range<usize>, mark: Option<usize>) {
    if let Some(to) = mark.and_then(|m| out.get_mut(m)) {
        *to = b';';
    }
    if let (Some(to), Some(from)) = (out.get_mut(range.clone()), text.get(range)) {
        to.copy_from_slice(from.as_bytes());
    }
}

/// Reads a tag, and gives where it ends.
fn tag(text: &str, open: usize, out: &mut [u8], tags: &mut Vec<Range<usize>>) -> usize {
    let bytes = text.as_bytes();
    let is = |at: usize, what: &[u8]| bytes.get(at).is_some_and(|b| what.contains(b));
    let mut at = open + 1 + usize::from(is(open + 1, b"/"));
    let name = at;
    while bytes
        .get(at)
        .is_some_and(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        at += 1;
    }
    let written = text.get(name..at).unwrap_or_default();
    if written.starts_with(|c: char| c.is_ascii_uppercase()) || written.contains('-') {
        tags.push(name..at);
    }
    while at < bytes.len() && !is(at, b">") {
        let start = at;
        while at < bytes.len() && !is(at, b"=> \n\t\r") {
            at += 1;
        }
        let attribute = text.get(start..at).unwrap_or_default();
        if is(at, b"=") && is(at + 1, b"\"'") {
            let quote = text.get(at + 1..at + 2).unwrap_or("\"");
            let end = find(text, at + 2, quote).unwrap_or(text.len());
            let code = attribute.starts_with([':', '@', '#']) || attribute.starts_with("v-");
            if code && end > at + 2 {
                keep(text, out, at + 2..end, Some(at));
                // An object would be a block without these.
                if !attribute.starts_with('@') && !attribute.starts_with("v-for") {
                    for (place, mark) in [(at + 1, b'('), (end, b')')] {
                        if let Some(to) = out.get_mut(place) {
                            *to = mark;
                        }
                    }
                }
            }
            at = end + 1;
        } else if at == start {
            at += 1;
        }
    }
    at + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_what_is_code() {
        let text = "<script setup lang=\"ts\">\nconst è = 1;\n</script>\n<template><OrderCard :of=\"{ a: b }\" @pay=\"save(1)\" class=\"no\">{{ total }} no</OrderCard><p v-if=\"x > 1\">n</p></template>\n<style>.a{}</style>";
        let (code, tags) = read(text);
        assert_eq!(code.len(), text.len());
        for piece in ["const è = 1;", "({ a: b })", "save(1)", "total", "(x > 1)"] {
            assert!(code.contains(piece), "{piece}: {code}");
        }
        assert!(!code.contains("no") && !code.contains(".a"), "{code}");
        assert_eq!(
            tags.iter()
                .filter_map(|t| text.get(t.clone()))
                .collect::<Vec<_>>(),
            ["OrderCard", "OrderCard"]
        );
        assert_eq!(code.find("total"), text.find("total"));
    }
}
