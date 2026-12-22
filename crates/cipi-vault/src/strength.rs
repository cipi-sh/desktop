use serde::Serialize;

/// How long a password would hold against someone guessing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Strength {
    /// Falls to a list of common passwords.
    Terrible,
    /// Falls in minutes.
    Weak,
    /// Holds where guessing is slowed down, not if the site is broken into.
    Fair,
    /// Holds for years.
    Good,
    /// Holds.
    Strong,
}

/// Rates a password by the patterns in it (words, names, dates, keyboard
/// runs), not only its length. `about` is what an attacker would try first:
/// the site's name, the username.
#[must_use]
pub fn strength(password: &str, about: &[&str]) -> Strength {
    let words: Vec<&str> = about
        .iter()
        .flat_map(|text| text.split(|c: char| !c.is_alphanumeric()))
        .filter(|word| word.len() > 2)
        .collect();
    let guesses = zxcvbn::zxcvbn(password, &words).guesses_log10();
    match guesses {
        g if g < 4.0 => Strength::Terrible,
        g if g < 8.0 => Strength::Weak,
        g if g < 10.0 => Strength::Fair,
        g if g < 14.0 => Strength::Good,
        _ => Strength::Strong,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patterns_count_more_than_length() {
        for (password, expected) in [
            ("", Strength::Terrible),
            ("password123", Strength::Terrible),
            ("qwertyuiop", Strength::Terrible),
            ("aaaaaaaaaaaaaaaaaaaa", Strength::Terrible),
            ("Summer2024!", Strength::Weak),
            ("k7#Qz9!m", Strength::Fair),
            ("k7#Qz9!mWx2p", Strength::Good),
            ("vT9$kq2LpX7!wZ4mRb8c", Strength::Strong),
            ("abacus-zoology-felt-tip-jurist-ounce", Strength::Strong),
        ] {
            assert_eq!(strength(password, &[]), expected, "{password}");
        }
    }

    #[test]
    fn what_everyone_knows_about_the_account_does_not_help() {
        let about = ["Northwind Hosting", "deploy@northwind.example"];
        assert!(strength("northwindhosting1", &about) < strength("northwindhosting1", &[]));
    }
}
