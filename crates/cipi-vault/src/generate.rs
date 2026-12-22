//! New passwords, from the system's random numbers. Every password a recipe
//! allows is equally likely.

use rand::seq::SliceRandom;
use rand::Rng;
use serde::{Deserialize, Serialize};

use crate::error::VaultError;
use crate::model::Secret;

/// The EFF's large word list (7776 words picked to be easy to read, spell and
/// remember): <https://www.eff.org/dice>, CC BY 3.0 US.
const WORDS: &str = include_str!("words.txt");

const LOWERCASE: &str = "abcdefghijklmnopqrstuvwxyz";
const UPPERCASE: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITS: &str = "0123456789";
const SYMBOLS: &str = "!@#$%^&*()-_=+[]{};:,.?/";
/// Characters taken for one another on paper or in some fonts.
const LOOKALIKES: &str = "Il1O0o|";

/// What a generated password is made of.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[allow(clippy::struct_excessive_bools)]
pub enum Recipe {
    /// Random characters, at least one of each set asked for.
    Characters {
        /// How many, 4 to 128.
        length: usize,
        /// Use `a` to `z`.
        lowercase: bool,
        /// Use `A` to `Z`.
        uppercase: bool,
        /// Use `0` to `9`.
        digits: bool,
        /// Use punctuation.
        symbols: bool,
        /// Leave out what looks like something else.
        readable: bool,
    },
    /// Random words, to type or to say aloud.
    Words {
        /// How many, 3 to 12.
        count: usize,
        /// What goes between them.
        separator: String,
        /// Start each with a capital.
        capitalize: bool,
        /// Put a digit after one of them.
        digit: bool,
    },
}

impl Default for Recipe {
    fn default() -> Self {
        Self::Characters {
            length: 20,
            lowercase: true,
            uppercase: true,
            digits: true,
            symbols: true,
            readable: false,
        }
    }
}

/// A new password and how hard it is to guess.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Generated {
    /// The password.
    pub password: Secret,
    /// The bits of chance in it.
    pub bits: u32,
}

/// Bits of chance in `draws` picks out of `choices`.
fn bits(choices: usize, draws: usize) -> f64 {
    let per_draw = f64::from(u32::try_from(choices).unwrap_or(u32::MAX)).log2();
    per_draw * f64::from(u32::try_from(draws).unwrap_or(u32::MAX))
}

fn whole(bits: f64) -> u32 {
    #[allow(clippy::cast_sign_loss)]
    let whole = bits.floor().clamp(0.0, 4096.0) as u32;
    whole
}

/// Makes a password with the random numbers of the system.
pub fn generate(recipe: &Recipe) -> Result<Generated, VaultError> {
    generate_with(recipe, &mut rand::rngs::OsRng)
}

fn generate_with(recipe: &Recipe, rng: &mut impl Rng) -> Result<Generated, VaultError> {
    match recipe {
        Recipe::Characters {
            length,
            lowercase,
            uppercase,
            digits,
            symbols,
            readable,
        } => {
            let sets: Vec<Vec<char>> = [
                (*lowercase, LOWERCASE),
                (*uppercase, UPPERCASE),
                (*digits, DIGITS),
                (*symbols, SYMBOLS),
            ]
            .into_iter()
            .filter(|(wanted, _)| *wanted)
            .map(|(_, set)| {
                set.chars()
                    .filter(|c| !*readable || !LOOKALIKES.contains(*c))
                    .collect()
            })
            .collect();
            characters(&sets, *length, rng)
        }
        Recipe::Words {
            count,
            separator,
            capitalize,
            digit,
        } => words(*count, separator, *capitalize, *digit, rng),
    }
}

/// Draws whole passwords until one has every set. Placing one of each set on
/// purpose would make some passwords likelier than others.
fn characters(
    sets: &[Vec<char>],
    length: usize,
    rng: &mut impl Rng,
) -> Result<Generated, VaultError> {
    if sets.is_empty() {
        return Err(VaultError::Invalid(
            "Choose at least one kind of character.".to_owned(),
        ));
    }
    if !(4..=128).contains(&length) {
        return Err(VaultError::Invalid(
            "Choose a length between 4 and 128.".to_owned(),
        ));
    }
    let all: Vec<char> = sets.concat();
    loop {
        let password: Secret = (0..length)
            .filter_map(|_| all.choose(rng))
            .collect::<String>()
            .into();
        let has_all = sets
            .iter()
            .all(|set| password.expose().chars().any(|c| set.contains(&c)));
        if has_all {
            return Ok(Generated {
                password,
                bits: whole(bits(all.len(), length)),
            });
        }
    }
}

fn words(
    count: usize,
    separator: &str,
    capitalize: bool,
    digit: bool,
    rng: &mut impl Rng,
) -> Result<Generated, VaultError> {
    if !(3..=12).contains(&count) {
        return Err(VaultError::Invalid(
            "Choose between 3 and 12 words.".to_owned(),
        ));
    }
    if separator.chars().count() > 3 {
        return Err(VaultError::Invalid(
            "Use a separator of at most 3 characters.".to_owned(),
        ));
    }
    let list: Vec<&str> = WORDS.lines().collect();
    let numbered = digit.then(|| (rng.gen_range(0..count), rng.gen_range(0..10)));
    let mut password = String::new();
    for at in 0..count {
        let word = list.choose(rng).copied().unwrap_or_default();
        if at > 0 {
            password.push_str(separator);
        }
        let mut letters = word.chars();
        if let (true, Some(first)) = (capitalize, letters.next()) {
            password.push(first.to_ascii_uppercase());
            password.push_str(letters.as_str());
        } else {
            password.push_str(word);
        }
        if let Some((_, number)) = numbered.filter(|(place, _)| *place == at) {
            password.push_str(&number.to_string());
        }
    }
    let extra = if digit { bits(10 * count, 1) } else { 0.0 };
    Ok(Generated {
        password: password.into(),
        bits: whole(bits(list.len(), count) + extra),
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::collections::{HashMap, HashSet};

    use rand::rngs::StdRng;
    use rand::SeedableRng;

    use super::*;

    fn letters(length: usize) -> Recipe {
        Recipe::Characters {
            length,
            lowercase: true,
            uppercase: false,
            digits: false,
            symbols: false,
            readable: false,
        }
    }

    #[test]
    fn a_password_has_the_length_and_every_set() {
        for _ in 0..200 {
            let made = generate(&Recipe::Characters {
                length: 4,
                lowercase: true,
                uppercase: true,
                digits: true,
                symbols: true,
                readable: true,
            })
            .unwrap();
            let text = made.password.expose();
            assert_eq!(text.len(), 4);
            for set in [LOWERCASE, UPPERCASE, DIGITS, SYMBOLS] {
                assert!(text.chars().any(|c| set.contains(c)), "{text}");
            }
            assert!(!text.chars().any(|c| LOOKALIKES.contains(c)), "{text}");
        }
    }

    #[test]
    fn two_are_never_the_same() {
        let made: HashSet<String> = (0..100)
            .map(|_| {
                generate(&Recipe::default())
                    .unwrap()
                    .password
                    .expose()
                    .to_owned()
            })
            .collect();
        assert_eq!(made.len(), 100);
    }

    #[test]
    fn every_character_is_as_likely() {
        let mut rng = StdRng::seed_from_u64(7);
        let mut seen: HashMap<char, f64> = HashMap::new();
        for _ in 0..1000 {
            let made = generate_with(&letters(104), &mut rng).unwrap();
            for c in made.password.expose().chars() {
                *seen.entry(c).or_default() += 1.0;
            }
        }
        let expected = 104_000.0 / 26.0;
        let chi_square: f64 = seen
            .values()
            .map(|n| (n - expected).powi(2) / expected)
            .sum();
        assert_eq!(seen.len(), 26);
        assert!(chi_square < 52.6, "25 degrees, p = 0.001: {chi_square}");
    }

    #[test]
    fn words_come_from_the_list() {
        let list: HashSet<&str> = WORDS.lines().collect();
        assert_eq!(list.len(), 7776);
        let made = generate(&Recipe::Words {
            count: 5,
            separator: ".".into(),
            capitalize: false,
            digit: false,
        })
        .unwrap();
        let words: Vec<&str> = made.password.expose().split('.').collect();
        assert_eq!(words.len(), 5);
        assert!(words.iter().all(|w| list.contains(w)));
        assert_eq!(made.bits, 64);

        let made = generate(&Recipe::Words {
            count: 3,
            separator: " ".into(),
            capitalize: true,
            digit: true,
        })
        .unwrap();
        let text = made.password.expose();
        assert_eq!(text.chars().filter(char::is_ascii_digit).count(), 1);
        assert!(text
            .split(' ')
            .all(|w| w.starts_with(|c: char| c.is_ascii_uppercase())));
    }

    #[test]
    fn impossible_recipes_say_what_to_change() {
        for recipe in [
            letters(3),
            letters(129),
            Recipe::Characters {
                length: 20,
                lowercase: false,
                uppercase: false,
                digits: false,
                symbols: false,
                readable: false,
            },
            Recipe::Words {
                count: 2,
                separator: String::new(),
                capitalize: false,
                digit: false,
            },
            Recipe::Words {
                count: 4,
                separator: "----".into(),
                capitalize: false,
                digit: false,
            },
        ] {
            assert!(matches!(generate(&recipe), Err(VaultError::Invalid(_))));
        }
    }
}
