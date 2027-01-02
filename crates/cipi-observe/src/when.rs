//! The dates of a log, as milliseconds since 1970.

use std::sync::LazyLock;

use regex::Regex;

/// A moment as it was written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct When {
    /// As if it was of Greenwich.
    pub ms: i64,
    /// The minutes it is ahead of Greenwich, when it says so.
    pub zone: Option<i64>,
}

impl When {
    /// The moment, when it says of which zone it is.
    pub fn exact(self) -> Option<i64> {
        self.zone.map(|zone| self.ms - zone * 60_000)
    }
}

#[allow(clippy::unwrap_used)] // Written here, and tried by the tests.
static ISO: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^(\d{4})[-/](\d\d)[-/](\d\d)(?:[T ](\d\d):(\d\d):(\d\d)(?:[.,](\d{1,9}))?)?(?:\s?(Z|UTC|GMT|[+-]\d\d:?\d\d))?",
    )
    .unwrap()
});
#[allow(clippy::unwrap_used)]
static PHP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(\d\d)-([A-Z][a-z]{2})-(\d{4}) (\d\d):(\d\d):(\d\d)(?:\.\d+)?(?: (\S+))?$")
        .unwrap()
});

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// Days since 1970 of a date of the civil calendar.
fn days(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let of_era = year.rem_euclid(400);
    let of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468
}

fn zone(text: &str) -> Option<i64> {
    if matches!(text, "Z" | "UTC" | "GMT") {
        return Some(0);
    }
    let sign = if text.starts_with('-') { -1 } else { 1 };
    let digits: String = text.chars().filter(char::is_ascii_digit).collect();
    let hours: i64 = digits.get(..2)?.parse().ok()?;
    let minutes: i64 = digits.get(2..4)?.parse().ok()?;
    Some(sign * (hours * 60 + minutes))
}

/// The date at the start of `text`, and how long it is.
pub fn iso(text: &str) -> Option<(When, usize)> {
    let found = ISO.captures(text)?;
    let n = |i: usize| -> i64 {
        found
            .get(i)
            .and_then(|m| m.as_str().parse().ok())
            .unwrap_or(0)
    };
    let fraction = found.get(7).map_or(0, |m| {
        let digits: String = m.as_str().chars().chain("000".chars()).take(3).collect();
        digits.parse().unwrap_or(0)
    });
    let (month, day) = (n(2), n(3));
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let ms = (days(n(1), month, day) * 86_400 + n(4) * 3600 + n(5) * 60 + n(6)) * 1000 + fraction;
    let when = When {
        ms,
        zone: found.get(8).and_then(|m| zone(m.as_str())),
    };
    Some((when, found.get(0)?.end()))
}

/// The date of PHP's own log: `02-Jan-2027 11:03:14 Europe/Rome`.
pub fn php(text: &str) -> Option<When> {
    let found = PHP.captures(text)?;
    let n = |i: usize| -> i64 {
        found
            .get(i)
            .and_then(|m| m.as_str().parse().ok())
            .unwrap_or(0)
    };
    let month = MONTHS
        .iter()
        .position(|m| found.get(2).is_some_and(|f| f.as_str() == *m))?;
    let month = i64::try_from(month).ok()? + 1;
    Some(When {
        ms: (days(n(3), month, n(1)) * 86_400 + n(4) * 3600 + n(5) * 60 + n(6)) * 1000,
        // The name of a place says less than it seems: it has a summer.
        zone: found.get(7).and_then(|m| {
            let name = m.as_str();
            matches!(name, "UTC" | "GMT").then_some(0)
        }),
    })
}

/// The minutes of a zone nobody wrote, knowing when the file was written and
/// what its last line says. A framework writes the time of its own settings.
pub fn guess(last: i64, written: i64) -> i64 {
    const QUARTER: i64 = 15 * 60_000;
    // Ahead of Greenwich, what is written is later than it is.
    let ahead = last - written;
    let quarters = (ahead + QUARTER / 2).div_euclid(QUARTER);
    let zone = quarters * 15;
    if (ahead - quarters * QUARTER).abs() < 120_000 && zone.abs() <= 14 * 60 {
        zone
    } else {
        0
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_dates_logs_are_written_with() {
        let at = |text: &str| iso(text).map(|(w, _)| (w.ms, w.zone));
        assert_eq!(at("1970-01-02 00:00:01"), Some((86_401_000, None)));
        assert_eq!(
            at("2027-01-02T11:03:14.998922+02:00] x"),
            Some((1_798_887_794_998, Some(120)))
        );
        assert_eq!(
            at("2027-01-02 11:03:14,5 ERROR"),
            Some((1_798_887_794_500, None))
        );
        assert_eq!(
            at("2027/01/02 11:03:14Z"),
            Some((1_798_887_794_000, Some(0)))
        );
        assert_eq!(at("2027-13-02 11:03:14"), None);
        assert_eq!(at("hello"), None);
        assert_eq!(
            php("02-Jan-2027 11:03:14 UTC").unwrap().exact(),
            Some(1_798_887_794_000)
        );
        assert_eq!(php("02-Jan-2027 11:03:14 Europe/Rome").unwrap().zone, None);
        assert_eq!(days(2000, 2, 29) + 1, days(2000, 3, 1));
    }

    #[test]
    fn guesses_the_zone_from_when_the_file_was_written() {
        let written = 1_798_887_794_000;
        assert_eq!(guess(written + 3_600_000 - 400, written), 60);
        assert_eq!(guess(written - 5 * 3_600_000, written), -300);
        assert_eq!(guess(written - 20_000, written), 0);
        // Turned over, or touched: the distance says nothing.
        assert_eq!(guess(written - 3 * 86_400_000, written), 0);
        assert_eq!(guess(written - 7 * 60_000, written), 0);
    }
}
