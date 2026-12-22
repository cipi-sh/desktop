//! The user-interface language shared by the IPC wire and every client.
//!
//! Cipi ships in English only. [`Language`] stays an enum because the message
//! catalogs, the status report and every renderer take one, so another
//! language would be a new variant rather than a new parameter everywhere.

use std::str::FromStr;

use serde::{Deserialize, Serialize};

use crate::error::CoreError;

/// A language Cipi's user interface can be shown in.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Language {
    /// English, the only language Cipi ships.
    #[default]
    En,
}

impl Language {
    /// Every language, in display order.
    pub const ALL: [Self; 1] = [Self::En];

    /// The wire spelling (`en`).
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::En => "en",
        }
    }
}

impl FromStr for Language {
    type Err = CoreError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "en" => Ok(Self::En),
            _ => Err(CoreError::InvalidLanguage {
                input: s.to_owned(),
            }),
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    #[test]
    fn as_str_and_from_str_agree() {
        for lang in Language::ALL {
            assert_eq!(lang.as_str().parse::<Language>().unwrap(), lang);
        }
        assert_eq!(Language::En.as_str(), "en");
        assert_eq!(Language::default(), Language::En);
    }

    #[test]
    fn from_str_rejects_unknown_codes() {
        for input in ["", "it", "fr", "EN", "en_GB", "english"] {
            assert!(input.parse::<Language>().is_err(), "{input:?}");
        }
    }
}
