//! Compile-time embedded translation catalogs for Cipi's Rust surfaces: the
//! daemon, the CLI, the doctor and the desktop bridge.
//!
//! Catalogs are Project Fluent (`.ftl`) files under `locales/<lang>/`, embedded
//! with `include_str!` and parsed once into one bundle per [`Language`]. The
//! crate is pure: it does no I/O and keeps no global mutable language. Callers
//! pass the [`Language`] they render in. Cipi ships in English only, so that is
//! [`Language::En`] today.
//!
//! Lookup never panics: a message missing from the catalog renders as its id.

#![forbid(unsafe_code)]

mod error;

use std::borrow::Cow;
use std::sync::OnceLock;

use fluent_bundle::concurrent::FluentBundle;
use fluent_bundle::{FluentArgs, FluentResource, FluentValue};
use unic_langid::LanguageIdentifier;

pub use cipi_core::Language;
pub use error::I18nError;

/// Declares the catalog file list and one embedded source array per language,
/// keeping the arrays in the same order as [`CATALOG_FILES`].
macro_rules! catalogs {
    ($($file:literal),* $(,)?) => {
        /// The catalog file names every language ships, one per surface area.
        /// Daemon messages are split by area so each file stays reviewable.
        pub const CATALOG_FILES: [&str; [$($file),*].len()] = [$($file),*];

        const EN: [&str; CATALOG_FILES.len()] =
            [$(include_str!(concat!("../locales/en/", $file, ".ftl"))),*];
    };
}

catalogs!(
    "common",
    "daemon",
    "daemon-sites",
    "daemon-services",
    "daemon-tools",
    "daemon-tunnel",
    "daemon-create",
    "doctor",
    "cli",
    "cli-map",
    "cli-system",
    "cli-commands",
    "cli-shims",
    "desktop",
);

/// The embedded catalog sources for `lang`, in [`CATALOG_FILES`] order. Used
/// by the completeness tests; runtime callers use [`tr`].
#[must_use]
pub fn catalog_sources(lang: Language) -> [&'static str; CATALOG_FILES.len()] {
    match lang {
        Language::En => EN,
    }
}

/// A value interpolated into a message.
///
/// Ports, versions, PIDs and paths go in as [`Arg::Text`]; only counts that
/// select a plural form go in as [`Arg::Number`].
#[derive(Debug, Clone, PartialEq)]
pub enum Arg {
    /// Text inserted verbatim.
    Text(String),
    /// A number, which Fluent can use to select a plural variant.
    Number(f64),
}

impl From<&str> for Arg {
    fn from(s: &str) -> Self {
        Self::Text(s.to_owned())
    }
}

impl From<String> for Arg {
    fn from(s: String) -> Self {
        Self::Text(s)
    }
}

impl From<&String> for Arg {
    fn from(s: &String) -> Self {
        Self::Text(s.clone())
    }
}

macro_rules! lossless_number {
    ($($t:ty),*) => {
        $(impl From<$t> for Arg {
            fn from(n: $t) -> Self {
                Self::Number(f64::from(n))
            }
        })*
    };
}

lossless_number!(u8, u16, u32);

macro_rules! lossy_number {
    ($($t:ty),*) => {
        $(impl From<$t> for Arg {
            #[allow(clippy::cast_precision_loss)]
            fn from(n: $t) -> Self {
                Self::Number(n as f64)
            }
        })*
    };
}

lossy_number!(u64, usize, i64);

/// Translates message `id` into `lang`, interpolating `args`.
///
/// Falls back to `id` itself when `lang` lacks the message. Formatting problems
/// keep whatever text was produced. Prefer the [`tr!`] macro, which keeps the
/// id a literal.
#[must_use]
pub fn tr(lang: Language, id: &str, args: &[(&str, Arg)]) -> String {
    tr_with(bundle(lang), id, args)
}

/// Whether `lang`'s catalog has message `id`.
#[must_use]
pub fn has_message(lang: Language, id: &str) -> bool {
    bundle(lang).has_message(id)
}

/// Translates a message: `tr!(lang, "message-id", name = value, ...)`.
///
/// The id must be a string literal so the key-usage test can find it. Each
/// `name = value` pair becomes a Fluent variable `$name`; values go through
/// [`Arg::from`].
#[macro_export]
macro_rules! tr {
    ($lang:expr, $id:literal $(, $k:ident = $v:expr)* $(,)?) => {
        $crate::tr(
            $lang,
            $id,
            &[$((stringify!($k), $crate::Arg::from($v))),*],
        )
    };
}

type Bundle = FluentBundle<FluentResource>;

/// The catalog of `lang`, parsed on first use.
fn bundle(lang: Language) -> &'static Bundle {
    static EN_BUNDLE: OnceLock<Bundle> = OnceLock::new();
    match lang {
        Language::En => EN_BUNDLE.get_or_init(|| build_bundle(lang, &EN)),
    }
}

fn langid(lang: Language) -> Result<LanguageIdentifier, I18nError> {
    lang.as_str()
        .parse()
        .map_err(|_| I18nError::InvalidLanguageTag {
            tag: lang.as_str().to_owned(),
        })
}

/// Builds a bundle from `sources`. Parse errors keep the partial resource and
/// duplicate ids keep the first definition; the completeness tests make both
/// impossible for the shipped catalogs.
fn build_bundle(lang: Language, sources: &[&str]) -> Bundle {
    let mut bundle = FluentBundle::new_concurrent(vec![langid(lang).unwrap_or_default()]);
    bundle.set_use_isolating(false);
    for source in sources {
        let resource = FluentResource::try_new((*source).to_owned()).unwrap_or_else(|(r, _)| r);
        let _ = bundle.add_resource(resource);
    }
    bundle
}

fn format(bundle: &Bundle, id: &str, args: Option<&FluentArgs>) -> Option<String> {
    let message = bundle.get_message(id)?;
    let pattern = message.value()?;
    let mut errors = Vec::new();
    Some(
        bundle
            .format_pattern(pattern, args, &mut errors)
            .into_owned(),
    )
}

fn tr_with(bundle: &Bundle, id: &str, args: &[(&str, Arg)]) -> String {
    let fluent_args = (!args.is_empty()).then(|| {
        let mut out = FluentArgs::new();
        for (key, value) in args {
            let value = match value {
                Arg::Text(s) => FluentValue::String(Cow::Owned(s.clone())),
                Arg::Number(n) => FluentValue::from(*n),
            };
            out.set(*key, value);
        }
        out
    });
    format(bundle, id, fluent_args.as_ref()).unwrap_or_else(|| id.to_owned())
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]
mod tests {
    use super::*;

    fn english(source: &str) -> Bundle {
        build_bundle(Language::En, &[source])
    }

    #[test]
    fn a_missing_message_renders_as_its_id() {
        let b = english("shared = Shared { $name }\n");
        assert_eq!(
            tr_with(&b, "shared", &[("name", Arg::from("x"))]),
            "Shared x"
        );
        assert_eq!(tr_with(&b, "missing-id", &[]), "missing-id");
    }

    #[test]
    fn output_has_no_unicode_isolation_marks() {
        let b = english("shared = Shared { $name }\n");
        let out = tr_with(&b, "shared", &[("name", Arg::from("v"))]);
        assert_eq!(out, "Shared v");
        assert!(!out.contains(['\u{2068}', '\u{2069}']));
    }

    #[test]
    fn only_one_selects_the_singular_variant() {
        let b = english(
            "n = { $count ->\n    [one] { $count } site\n   *[other] { $count } sites\n}\n",
        );
        for (count, expected) in [(0_u32, "0 sites"), (1, "1 site"), (2, "2 sites")] {
            assert_eq!(
                tr_with(&b, "n", &[("count", Arg::from(count))]),
                expected,
                "{count}"
            );
        }
    }

    #[test]
    fn numbers_render_without_grouping() {
        let b = english("p = port { $port }\n");
        assert_eq!(
            tr_with(&b, "p", &[("port", Arg::from(8080_u16))]),
            "port 8080"
        );
    }

    #[test]
    fn tr_macro_passes_named_args() {
        assert_eq!(
            tr!(
                Language::En,
                "daemon-ipc-config-save-failed",
                error = "disk full"
            ),
            tr(
                Language::En,
                "daemon-ipc-config-save-failed",
                &[("error", Arg::from("disk full"))]
            )
        );
        assert!(has_message(Language::En, "daemon-ipc-config-save-failed"));
        assert!(!has_message(Language::En, "no-such-message"));
    }

    #[test]
    fn langid_parses_every_language() {
        for lang in Language::ALL {
            assert_eq!(langid(lang).unwrap().to_string(), lang.as_str());
        }
    }
}
