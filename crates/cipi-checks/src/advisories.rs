use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::path::Path;

use cipi_core::network::ResolvedProxy;
use serde::Serialize;
use serde_json::{json, Value};

use crate::error::CheckError;
use crate::page::{ask, Ask};

/// More than this many are not described one by one.
const MOST: usize = 200;
/// The most OSV takes in a question.
const BATCH: usize = 1000;
const AT_ONCE: usize = 8;

/// A package a project has installed.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct Installed {
    /// `Packagist` or `npm`, as OSV writes them.
    pub ecosystem: &'static str,
    /// As the ecosystem names it.
    pub name: String,
    /// Without a `v` before it.
    pub version: String,
    /// Only there to work on the project.
    pub dev: bool,
}

/// A known vulnerability of a package that is installed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Advisory {
    /// `GHSA-…`, or what the database calls it.
    pub id: String,
    /// Its CVE number, when it has one.
    pub cve: Option<String>,
    /// The package it is about.
    pub package: Installed,
    /// One line.
    pub summary: String,
    /// `critical`, `high`, `moderate`, `low` or `unknown`.
    pub severity: String,
    /// The first version after the installed one that does not have it.
    pub fixed: Option<String>,
}

/// What came out of asking about every package of a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Audit {
    /// The worst first.
    pub advisories: Vec<Advisory>,
    /// How many packages were asked about.
    pub asked: usize,
    /// How many were left out: they come from a private place, and their names
    /// stay here.
    pub private: usize,
}

/// The packages in the lock files of `root`, and how many are private. May
/// block.
pub fn installed(root: &Path) -> (Vec<Installed>, usize) {
    let json = |file: &str| {
        std::fs::read_to_string(root.join(file))
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
    };
    let mut all = Vec::new();
    let mut private = 0;
    if let Some(lock) = json("composer.lock") {
        composer(&lock, &mut all, &mut private);
    }
    if let Some(lock) = json("package-lock.json") {
        npm(&lock, &mut all, &mut private);
    }
    all.sort();
    all.dedup_by(|a, b| a.name == b.name && a.version == b.version && a.ecosystem == b.ecosystem);
    (all, private)
}

fn composer(lock: &Value, all: &mut Vec<Installed>, private: &mut usize) {
    for (list, dev) in [("packages", false), ("packages-dev", true)] {
        for package in lock
            .get(list)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let text = |key: &str| package.get(key).and_then(Value::as_str);
            let (Some(name), Some(version)) = (text("name"), text("version")) else {
                continue;
            };
            // Composer writes this for what comes from Packagist, and only that.
            if !text("notification-url").is_some_and(|u| u.starts_with("https://packagist.org/")) {
                *private += 1;
                continue;
            }
            all.push(Installed {
                ecosystem: "Packagist",
                name: name.to_owned(),
                version: version.trim_start_matches('v').to_owned(),
                dev,
            });
        }
    }
}

fn npm(lock: &Value, all: &mut Vec<Installed>, private: &mut usize) {
    let packages = lock.get("packages").and_then(Value::as_object);
    for (path, package) in packages.into_iter().flatten() {
        let Some((_, name)) = path.rsplit_once("node_modules/") else {
            continue;
        };
        let text = |key: &str| package.get(key).and_then(Value::as_str);
        let Some(version) = text("version") else {
            continue;
        };
        if !text("resolved").is_some_and(|u| u.starts_with("https://registry.npmjs.org/")) {
            *private += 1;
            continue;
        }
        let dev = package.get("dev").and_then(Value::as_bool) == Some(true);
        all.push(Installed {
            ecosystem: "npm",
            name: text("name").unwrap_or(name).to_owned(),
            version: version.to_owned(),
            dev,
        });
    }
}

/// Asks osv.dev, the open database of vulnerabilities, about packages. Their
/// names and versions leave this computer, and nothing else of the project.
pub async fn audit(
    packages: Vec<Installed>,
    private: usize,
    proxy: &ResolvedProxy,
) -> Result<Audit, CheckError> {
    audit_at("https://api.osv.dev/v1", packages, private, proxy).await
}

async fn audit_at(
    base: &str,
    packages: Vec<Installed>,
    private: usize,
    proxy: &ResolvedProxy,
) -> Result<Audit, CheckError> {
    let mut found: Vec<(Installed, String)> = Vec::new();
    for batch in packages.chunks(BATCH) {
        let queries: Vec<Value> = batch
            .iter()
            .map(|p| json!({ "package": { "ecosystem": p.ecosystem, "name": p.name }, "version": p.version }))
            .collect();
        let reply = answer(
            format!("{base}/querybatch"),
            Some(json!({ "queries": queries }).to_string()),
            proxy,
        )
        .await?;
        let results = reply.get("results").and_then(Value::as_array);
        for (package, result) in batch.iter().zip(results.into_iter().flatten()) {
            let ids = result.get("vulns").and_then(Value::as_array);
            for id in ids
                .into_iter()
                .flatten()
                .filter_map(|v| v.get("id")?.as_str())
            {
                found.push((package.clone(), id.to_owned()));
            }
        }
    }
    let details = describe(base, &found, proxy).await;
    let mut advisories: Vec<Advisory> = found
        .into_iter()
        // One that cannot be read is still one to show.
        .filter_map(|(package, id)| match details.get(&id) {
            Some(about) => advisory(package, id, about),
            None => Some(Advisory {
                id,
                cve: None,
                package,
                summary: String::new(),
                severity: "unknown".to_owned(),
                fixed: None,
            }),
        })
        .collect();
    advisories.sort_by(|a, b| {
        (rank(&a.severity), a.package.dev, &a.package.name, &a.id).cmp(&(
            rank(&b.severity),
            b.package.dev,
            &b.package.name,
            &b.id,
        ))
    });
    Ok(Audit {
        advisories,
        asked: packages.len(),
        private,
    })
}

async fn answer(
    url: String,
    body: Option<String>,
    proxy: &ResolvedProxy,
) -> Result<Value, CheckError> {
    let request = Ask {
        url,
        method: if body.is_some() { "POST" } else { "GET" }.to_owned(),
        headers: vec![("content-type".to_owned(), "application/json".to_owned())],
        body,
        ..Ask::default()
    };
    let reply = ask(&request, proxy, None).await?;
    if reply.status != 200 {
        return Err(CheckError::Unreachable(format!(
            "osv.dev answered {}.",
            reply.status
        )));
    }
    serde_json::from_str(&reply.body)
        .map_err(|_| CheckError::Unreachable("The answer of osv.dev cannot be read.".to_owned()))
}

/// What each vulnerability is, a few at a time.
async fn describe(
    base: &str,
    found: &[(Installed, String)],
    proxy: &ResolvedProxy,
) -> BTreeMap<String, Value> {
    let mut ids: Vec<&String> = found.iter().map(|(_, id)| id).collect();
    ids.sort();
    ids.dedup();
    ids.truncate(MOST);
    let mut out = BTreeMap::new();
    for some in ids.chunks(AT_ONCE) {
        let mut asked = tokio::task::JoinSet::new();
        for id in some {
            let (id, url, proxy) = ((*id).clone(), format!("{base}/vulns/{id}"), proxy.clone());
            asked.spawn(async move { (id, answer(url, None, &proxy).await) });
        }
        while let Some(done) = asked.join_next().await {
            if let Ok((id, Ok(about))) = done {
                out.insert(id, about);
            }
        }
    }
    out
}

fn advisory(package: Installed, id: String, about: &Value) -> Option<Advisory> {
    if about.get("withdrawn").is_some() {
        return None;
    }
    let text = |value: Option<&Value>| value.and_then(Value::as_str).unwrap_or_default().to_owned();
    let cve = about
        .get("aliases")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .find(|a| a.starts_with("CVE-"))
        .map(str::to_owned);
    let severity = text(
        about
            .get("database_specific")
            .and_then(|d| d.get("severity")),
    )
    .to_lowercase();
    let fixed = first_fixed(&package, about);
    Some(Advisory {
        id,
        cve,
        summary: text(about.get("summary")),
        severity: if rank(&severity) < 4 {
            severity
        } else {
            "unknown".to_owned()
        },
        fixed,
        package,
    })
}

/// The nearest version after the installed one that has the fix. A fix of an
/// older line is not one.
fn first_fixed(package: &Installed, about: &Value) -> Option<String> {
    let affected = about.get("affected")?.as_array()?;
    affected
        .iter()
        .filter(|a| a.get("package").and_then(|p| p.get("name")?.as_str()) == Some(&package.name))
        .filter_map(|a| a.get("ranges")?.as_array())
        .flatten()
        .filter_map(|range| range.get("events")?.as_array())
        .flatten()
        .filter_map(|event| event.get("fixed")?.as_str())
        .filter(|fixed| compare(fixed, &package.version) == Ordering::Greater)
        .min_by(|a, b| compare(a, b))
        .map(str::to_owned)
}

/// By the numbers of the versions.
fn compare(a: &str, b: &str) -> Ordering {
    let numbers = |v: &str| -> Vec<u64> {
        v.trim_start_matches('v')
            .split(['-', '+'])
            .next()
            .unwrap_or_default()
            .split('.')
            .map(|n| n.parse().unwrap_or(0))
            .collect()
    };
    numbers(a).cmp(&numbers(b))
}

fn rank(severity: &str) -> u8 {
    match severity {
        "critical" => 0,
        "high" => 1,
        "moderate" => 2,
        "low" => 3,
        _ => 4,
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::testing::PlainServer;

    const COMPOSER: &str = r#"{"packages":[
        {"name":"acme/shop","version":"v1.2.0","notification-url":"https://packagist.org/downloads/"},
        {"name":"mine/secret","version":"1.0.0","dist":{"url":"https://git.example.com/x.zip"}}],
        "packages-dev":[{"name":"acme/tests","version":"2.0.0","notification-url":"https://packagist.org/downloads/"}]}"#;
    const NODE: &str = r#"{"packages":{"":{"name":"shop"},
        "node_modules/lib":{"version":"4.0.0","resolved":"https://registry.npmjs.org/lib/-/lib-4.0.0.tgz","dev":true},
        "node_modules/a/node_modules/@scope/lib":{"version":"1.0.0","resolved":"https://registry.npmjs.org/@scope/lib"},
        "node_modules/@mine/ui":{"version":"1.0.0","resolved":"https://npm.example.com/ui.tgz"}}}"#;

    #[test]
    fn private_packages_stay_here() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("composer.lock"), COMPOSER).unwrap();
        std::fs::write(dir.path().join("package-lock.json"), NODE).unwrap();
        let (all, private) = installed(dir.path());
        let names: Vec<(&str, &str, bool)> = all
            .iter()
            .map(|p| (p.name.as_str(), p.version.as_str(), p.dev))
            .collect();
        assert_eq!(
            names,
            [
                ("acme/shop", "1.2.0", false),
                ("acme/tests", "2.0.0", true),
                ("@scope/lib", "1.0.0", false),
                ("lib", "4.0.0", true)
            ]
        );
        assert_eq!(private, 2);
    }

    #[test]
    fn the_fix_is_the_next_one_of_the_same_line() {
        let about = json!({ "affected": [
            { "package": { "name": "acme/shop" }, "ranges": [{ "events": [{ "introduced": "0" }, { "fixed": "0.9.9" }] }] },
            { "package": { "name": "acme/shop" }, "ranges": [{ "events": [{ "introduced": "2.0" }, { "fixed": "2.0.1" }] }] },
            { "package": { "name": "acme/shop" }, "ranges": [{ "events": [{ "introduced": "1.0" }, { "fixed": "1.10.0" }] }] },
            { "package": { "name": "acme/other" }, "ranges": [{ "events": [{ "fixed": "1.2.1" }] }] }
        ]});
        let package = Installed {
            ecosystem: "Packagist",
            name: "acme/shop".to_owned(),
            version: "1.2.0".to_owned(),
            dev: false,
        };
        assert_eq!(first_fixed(&package, &about).as_deref(), Some("1.10.0"));
        assert!(advisory(package, "X".into(), &json!({ "withdrawn": "2026" })).is_none());
    }

    #[tokio::test]
    async fn the_worst_comes_first() {
        let server = PlainServer::start(|request| {
            let body = if request.starts_with("POST /querybatch") {
                json!({ "results": [{ "vulns": [{ "id": "LOW" }, { "id": "GONE" }] }, {}, { "vulns": [{ "id": "BAD" }] }] })
            } else if request.contains("/vulns/LOW") {
                json!({ "summary": "Small", "database_specific": { "severity": "LOW" }, "aliases": ["X", "CVE-2026-1"] })
            } else if request.contains("/vulns/BAD") {
                json!({ "summary": "Large", "database_specific": { "severity": "CRITICAL" } })
            } else {
                return "HTTP/1.1 500 X\r\nContent-Length: 0\r\n\r\n".into();
            }
            .to_string();
            format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}", body.len()).into()
        })
        .await;
        let package = |name: &str| Installed {
            ecosystem: "npm",
            name: name.to_owned(),
            version: "1.0.0".to_owned(),
            dev: false,
        };
        let found = audit_at(
            &server.address,
            vec![package("a"), package("b"), package("c")],
            4,
            &ResolvedProxy::off(),
        )
        .await
        .unwrap();
        let told: Vec<(&str, &str)> = found
            .advisories
            .iter()
            .map(|a| (a.id.as_str(), a.severity.as_str()))
            .collect();
        assert_eq!(
            told,
            [("BAD", "critical"), ("LOW", "low"), ("GONE", "unknown")]
        );
        assert_eq!(found.advisories[1].cve.as_deref(), Some("CVE-2026-1"));
        assert_eq!((found.asked, found.private), (3, 4));
    }
}
