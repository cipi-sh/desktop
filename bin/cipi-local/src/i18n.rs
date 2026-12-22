//! The CLI's message lookup.
//!
//! Every line the CLI prints comes from the `cipi-i18n` catalogs through
//! [`t!`](crate::t). Cipi ships in English only, so [`lang`] is a constant and
//! needs neither the config nor the OS locale.

use cipi_core::Language;

/// The language CLI output renders in.
#[must_use]
pub fn lang() -> Language {
    Language::En
}

/// Whether `answer` to a yes/no prompt means yes. Case and surrounding
/// whitespace are ignored.
#[must_use]
pub fn is_affirmative(answer: &str) -> bool {
    matches!(answer.trim().to_lowercase().as_str(), "y" | "yes")
}

/// Whether `answer` to a yes/no prompt means no. Case and surrounding
/// whitespace are ignored.
#[must_use]
pub fn is_negative(answer: &str) -> bool {
    matches!(answer.trim().to_lowercase().as_str(), "n" | "no")
}

/// Renders a CLI message from the catalog: `t!("cli-...", name = value)`.
#[macro_export]
macro_rules! t {
    ($id:literal $(, $k:ident = $v:expr)* $(,)?) => {
        cipi_i18n::tr!($crate::i18n::lang(), $id $(, $k = $v)*)
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn affirmative_and_negative_answers() {
        for (answer, yes, no) in [
            ("y", true, false),
            ("YES", true, false),
            (" yes ", true, false),
            ("n", false, true),
            ("No", false, true),
            ("oui", false, false),
            ("s", false, false),
            ("", false, false),
        ] {
            assert_eq!(is_affirmative(answer), yes, "{answer:?}");
            assert_eq!(is_negative(answer), no, "{answer:?}");
        }
    }
}
