//! Completeness checks for the embedded Fluent catalogs: every file parses
//! cleanly, no id is defined twice in a language, and every id resolves.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

use std::collections::BTreeSet;

use cipi_i18n::{catalog_sources, Language, CATALOG_FILES};
use fluent_syntax::ast::Entry;

/// Every message id in `lang`, asserting a clean parse and no duplicate ids
/// along the way.
fn message_ids(lang: Language) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    for (file, source) in CATALOG_FILES.iter().zip(catalog_sources(lang)) {
        let resource = fluent_syntax::parser::parse(source).unwrap_or_else(|(_, errors)| {
            panic!("{}/{file}.ftl has parse errors: {errors:?}", lang.as_str())
        });
        for entry in &resource.body {
            match entry {
                Entry::Message(message) => {
                    assert!(
                        out.insert(message.id.name.to_owned()),
                        "{}: duplicate id {}",
                        lang.as_str(),
                        message.id.name
                    );
                }
                Entry::Junk { content } => {
                    panic!("{}/{file}.ftl has junk: {content:?}", lang.as_str())
                }
                _ => {}
            }
        }
    }
    out
}

#[test]
fn every_catalog_parses_without_errors_or_duplicates() {
    for lang in Language::ALL {
        assert!(!message_ids(lang).is_empty(), "{}", lang.as_str());
    }
}

#[test]
fn every_id_resolves_in_its_own_language() {
    for lang in Language::ALL {
        for id in message_ids(lang) {
            assert!(cipi_i18n::has_message(lang, &id), "{}: {id}", lang.as_str());
        }
    }
}
