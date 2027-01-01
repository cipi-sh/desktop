//! Packages with known problems, and versions nobody looks after any more.

use std::collections::BTreeMap;

use cipi_checks::{Advisory, Audit, Version};
use serde_json::Value;

use crate::finding::{Finding, Package, Severity, Source, Stage};

/// How long before the end it is worth saying.
const SOON: u64 = 90;
const DAY: u64 = 86_400;

fn severity(of: &str) -> Severity {
    match of {
        "critical" => Severity::Critical,
        "high" => Severity::High,
        "low" => Severity::Low,
        _ => Severity::Medium,
    }
}

/// The numbers of a version, for which comes after which.
pub(crate) fn numbers(version: &str) -> Vec<u64> {
    version
        .trim_start_matches('v')
        .split(['.', '-', '+'])
        .map_while(|part| part.parse().ok())
        .collect()
}

/// One finding for each package, however many are its problems: one update
/// solves them.
pub fn from_audit(audit: &Audit) -> Vec<Finding> {
    let mut by_package: BTreeMap<(&str, &str, &str), Vec<&Advisory>> = BTreeMap::new();
    for advisory in &audit.advisories {
        let p = &advisory.package;
        by_package
            .entry((p.ecosystem, &p.name, &p.version))
            .or_default()
            .push(advisory);
    }
    by_package
        .into_iter()
        .filter_map(|((ecosystem, name, version), advisories)| {
            let first = advisories.first()?;
            let mut ids: Vec<&str> = advisories.iter().map(|a| a.id.as_str()).collect();
            ids.sort_unstable();
            let worst = advisories
                .iter()
                .map(|a| severity(&a.severity))
                .min()
                .unwrap_or(Severity::Medium);
            // The last of the versions that fix one is the one that fixes all.
            let fixed = advisories
                .iter()
                .map(|a| a.fixed.as_deref())
                .collect::<Option<Vec<_>>>()
                .and_then(|all| all.into_iter().max_by_key(|v| numbers(v)))
                .map(ToOwned::to_owned);
            let dev = first.package.dev;
            let title = match advisories.len() {
                1 => format!("{name} has a known vulnerability"),
                n => format!("{name} has {n} known vulnerabilities"),
            };
            let mut finding = Finding::new(
                "package",
                &format!("{ecosystem}\0{name}\0{}", ids.join(" ")),
                Stage::Dependencies,
                // It never goes online with the site.
                if dev {
                    worst.max(Severity::Medium)
                } else {
                    worst
                },
                &title,
            );
            finding.source = Source::Osv;
            finding.link = Some(format!("https://osv.dev/vulnerability/{}", first.id));
            finding.detail = Some(first.summary.clone()).filter(|s| !s.is_empty());
            finding.package = Some(Package {
                ecosystem: ecosystem.to_owned(),
                name: name.to_owned(),
                version: version.to_owned(),
                fixed,
                dev,
            });
            finding.more = advisories
                .iter()
                .map(|a| {
                    let id = a.cve.as_deref().unwrap_or(&a.id);
                    if a.summary.is_empty() {
                        id.to_owned()
                    } else {
                        format!("{id}: {}", a.summary)
                    }
                })
                .collect();
            Some(finding)
        })
        .collect()
}

/// `2026-11-05`, from the seconds since 1970.
pub(crate) fn date(seconds: u64) -> String {
    // The days from March of the year 0, as in `civil_from_days` by Hinnant.
    let days = seconds / DAY + 719_468;
    let era = days / 146_097;
    let of_era = days % 146_097;
    let year_of_era = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * of_year + 2) / 153;
    let day = of_year - (153 * shifted + 2) / 5 + 1;
    let month = if shifted < 10 {
        shifted + 3
    } else {
        shifted - 9
    };
    let year = year_of_era + era * 400 + u64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// Whether a version is still looked after, from what endoflife.date says of
/// its product. Nothing when it is, or when it does not know.
pub fn lifecycle(version: &Version, releases: &Value, now: u64) -> Option<Finding> {
    let cycle = |release: &Value| -> Option<String> {
        match release.get("cycle")? {
            Value::String(text) => Some(text.clone()),
            other => Some(other.to_string()),
        }
    };
    let release = releases
        .as_array()?
        .iter()
        .filter(|r| {
            cycle(r).is_some_and(|c| {
                version
                    .version
                    .strip_prefix(c.as_str())
                    .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
            })
        })
        .max_by_key(|r| cycle(r).map(|c| c.len()))?;
    let name = format!("{} {}", version.name, cycle(release)?);
    let (today, soon) = (date(now), date(now + SOON * DAY));
    let (severity, title) = match release.get("eol")? {
        Value::Bool(true) => (
            Severity::Medium,
            format!("{name} gets no security fixes any more"),
        ),
        Value::String(end) if *end <= today => (
            Severity::Medium,
            format!("{name} gets no security fixes any more"),
        ),
        Value::String(end) if *end <= soon => (
            Severity::Low,
            format!("{name} gets security fixes until {end}"),
        ),
        _ => return None,
    };
    let mut finding = Finding::new(
        "eol",
        &format!("{name}\0{severity:?}"),
        Stage::Dependencies,
        severity,
        &title,
    );
    finding.link = Some(format!("https://endoflife.date/{}", version.product));
    finding.detail = Some(format!(
        "{} {}, from {}",
        version.name, version.version, version.from
    ));
    Some(finding)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use cipi_checks::Installed;
    use serde_json::json;

    fn advisory(name: &str, id: &str, severity: &str, fixed: Option<&str>) -> Advisory {
        Advisory {
            id: id.to_owned(),
            cve: None,
            package: Installed {
                ecosystem: "Packagist",
                name: name.to_owned(),
                version: "1.0.0".to_owned(),
                dev: false,
            },
            summary: format!("About {id}"),
            severity: severity.to_owned(),
            fixed: fixed.map(ToOwned::to_owned),
        }
    }

    #[test]
    fn a_package_is_told_once_with_the_version_that_fixes_it_all() {
        let audit = Audit {
            advisories: vec![
                advisory("a/a", "GHSA-1", "moderate", Some("1.9.0")),
                advisory("a/a", "GHSA-2", "high", Some("1.10.0")),
                advisory("b/b", "GHSA-3", "low", None),
            ],
            asked: 2,
            private: 0,
        };
        let found = from_audit(&audit);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].title, "a/a has 2 known vulnerabilities");
        assert_eq!(found[0].severity, Severity::High);
        assert_eq!(
            found[0].package.as_ref().unwrap().fixed.as_deref(),
            Some("1.10.0")
        );
        assert_eq!(found[1].package.as_ref().unwrap().fixed, None);
    }

    #[test]
    fn days_of_the_calendar() {
        assert_eq!(date(0), "1970-01-01");
        assert_eq!(date(951_782_400), "2000-02-29");
        assert_eq!(date(1_798_761_600), "2027-01-01");
    }

    #[test]
    fn until_when_a_version_is_looked_after() {
        let releases = json!([
            { "cycle": "8.4", "eol": "2028-12-31" },
            { "cycle": "8.1", "eol": "2025-12-31" },
            { "cycle": "8", "eol": false },
            { "cycle": "7.4", "eol": true },
        ]);
        let of = |version: &str, now: u64| {
            lifecycle(
                &Version {
                    product: "php".to_owned(),
                    name: "PHP".to_owned(),
                    version: version.to_owned(),
                    from: "the site".to_owned(),
                },
                &releases,
                now,
            )
            .map(|f| f.title)
        };
        let now = 1_798_761_600; // 2027-01-01
        assert_eq!(of("8.4.2", now), None);
        assert_eq!(
            of("8.1.30", now).unwrap(),
            "PHP 8.1 gets no security fixes any more"
        );
        assert_eq!(
            of("7.4", now).unwrap(),
            "PHP 7.4 gets no security fixes any more"
        );
        // Not that of 8.1.
        assert_eq!(of("8.10.1", now), None);
        assert_eq!(
            of("8.4.2", now + 680 * DAY).unwrap(),
            "PHP 8.4 gets security fixes until 2028-12-31"
        );
    }
}
