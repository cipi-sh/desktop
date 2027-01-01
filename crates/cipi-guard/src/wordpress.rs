//! `WordPress`, its plugins and its themes: whether they are as released, and
//! what wordpress.org says of the versions installed.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::LazyLock;

use cipi_checks::{ask, Ask, CheckError};
use cipi_core::network::ResolvedProxy;
use md5::{Digest, Md5};
use regex::Regex;
use serde_json::Value;

use crate::files::{ending, relative};
use crate::finding::{Finding, Package, Severity, Source, Stage};
use crate::packages::{date, numbers};

const API: &str = "https://api.wordpress.org";
const AT_ONCE: usize = 6;
/// After two years without a release nobody is looking after it.
const FORGOTTEN: u64 = 2 * 365 * 86_400;

/// A plugin or a theme, as its own header tells it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Extension {
    ecosystem: &'static str,
    slug: String,
    name: String,
    version: String,
    /// Its folder, from that of the site.
    path: String,
}

/// The value of `Version:` in the comment at the top of a file.
fn header<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    text.lines().take(60).find_map(|line| {
        let line = line.trim_start_matches([' ', '\t', '*', '/', '#', '@', '<', '?', 'p', 'h']);
        let rest = line.strip_prefix(name)?.trim_start().strip_prefix(':')?;
        Some(rest.trim_end_matches("*/").trim()).filter(|v| !v.is_empty())
    })
}

fn folders(at: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(at)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|e| e.path().is_dir())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn extensions(root: &Path) -> Vec<Extension> {
    let mut all = Vec::new();
    let mut add = |ecosystem, slug: &str, path: String, text: &str, name: &str| {
        if let (Some(name), Some(version)) = (header(text, name), header(text, "Version")) {
            all.push(Extension {
                ecosystem,
                slug: slug.to_owned(),
                name: name.to_owned(),
                version: version.to_owned(),
                path,
            });
            return true;
        }
        false
    };
    let plugins = root.join("wp-content/plugins");
    for slug in folders(&plugins) {
        let mut files: Vec<_> = std::fs::read_dir(plugins.join(&slug))
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| ending(&p.to_string_lossy()) == "php")
            .collect();
        files.sort();
        for file in files {
            let text = std::fs::read(&file)
                .map(|b| String::from_utf8_lossy(&b).into_owned())
                .unwrap_or_default();
            let path = format!("wp-content/plugins/{slug}");
            if add("plugin", &slug, path, &text, "Plugin Name") {
                break;
            }
        }
    }
    for slug in folders(&root.join("wp-content/themes")) {
        let path = format!("wp-content/themes/{slug}");
        let text = std::fs::read_to_string(root.join(&path).join("style.css")).unwrap_or_default();
        add("theme", &slug, path, &text, "Theme Name");
    }
    all
}

/// The version of `WordPress` and the language it was downloaded in.
fn core(root: &Path) -> Option<(String, String)> {
    let text = std::fs::read_to_string(root.join("wp-includes/version.php")).ok()?;
    let value = |name: &str| {
        text.lines()
            .find(|l| l.trim_start().starts_with(name))?
            .split(['\'', '"'])
            .nth(1)
            .map(ToOwned::to_owned)
    };
    Some((
        value("$wp_version")?,
        value("$wp_local_package").unwrap_or_else(|| "en_US".to_owned()),
    ))
}

/// What a release note says when it closes a hole.
static ABOUT_SECURITY: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r"(?i)\bsecurity (?:fix|issue|patch|problem|hole|bug|flaw|vulnerab)|\b(?:fix|patch|clos|resolv|address)\w*\b[^.]*\bsecurity\b|^\W*security\b\s*[:–-]|vulnerabilit|\bXSS\b|cross-site|\bCSRF\b|\bSSRF\b|CVE-\d|SQL injection|privilege escalation|arbitrary (?:file|code)").ok()
});
static TAG: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"<[^>]*>").ok());

/// What was done after `installed`, from the release notes: they start with
/// the last one. Nothing when the installed one is not in them.
fn since<'a>(changelog: &'a str, installed: &str) -> Option<&'a str> {
    let mut from = 0;
    while let Some(at) = changelog.get(from..)?.find(installed) {
        let start = from + at;
        let end = start + installed.len();
        let inside_another = |c: char| c.is_ascii_digit() || c == '.';
        let before = changelog.get(..start)?;
        let alone = !before.ends_with(inside_another)
            && !changelog
                .get(end..)?
                .starts_with(|c: char| c.is_ascii_digit());
        // A title, and not "needs at least version 1.2".
        let line = before.rsplit(['\n', '>', '=']).next().unwrap_or_default();
        if alone && line.trim().len() <= 12 {
            return Some(before);
        }
        from = end;
    }
    None
}

/// The line of the release notes that tells of a hole, without its HTML.
fn closes_a_hole(changelog: &str, installed: &str) -> Option<String> {
    let (about, tag) = (ABOUT_SECURITY.as_ref()?, TAG.as_ref()?);
    since(changelog, installed)?
        .split(['\n'])
        .map(|line| tag.replace_all(line, "").trim().to_owned())
        .find(|line| about.is_match(line))
}

/// What wordpress.org says of an extension, as a finding.
fn standing(of: &Extension, said: &Value, now: u64) -> Option<Finding> {
    let text = |key: &str| said.get(key).and_then(Value::as_str);
    let kind = of.ecosystem;
    let made = |rule: &str, key: &str, severity, title: &str| {
        let mut finding = Finding::new(
            rule,
            &format!("{kind}\0{}\0{key}", of.slug),
            Stage::Dependencies,
            severity,
            title,
        )
        .at(&of.path, None);
        finding.source = Source::Wordpress;
        finding.link = Some(format!("https://wordpress.org/{kind}s/{}/", of.slug));
        finding.package = Some(Package {
            ecosystem: kind.to_owned(),
            name: of.slug.clone(),
            version: of.version.clone(),
            fixed: None,
            dev: false,
        });
        finding
    };
    if text("error") == Some("closed") {
        let for_security = text("reason").is_some_and(|r| r.contains("security"));
        let mut finding = made(
            "wp/closed",
            "closed",
            if for_security {
                Severity::Critical
            } else {
                Severity::High
            },
            &if for_security {
                format!("{} was taken down for a security problem", of.name)
            } else {
                format!("{} was taken down from wordpress.org", of.name)
            },
        );
        finding.detail = text("description").map(ToOwned::to_owned);
        return Some(finding);
    }
    let latest = text("version")?;
    if numbers(latest) > numbers(&of.version) {
        let changelog = said
            .pointer("/sections/changelog")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let hole = closes_a_hole(changelog, &of.version);
        let mut finding = if hole.is_some() {
            made(
                "wp/hole",
                &of.version,
                Severity::High,
                &format!("An update of {} fixes a security problem", of.name),
            )
        } else {
            made(
                "wp/update",
                "",
                Severity::Low,
                &format!("{} has an update", of.name),
            )
        };
        finding.detail = hole;
        if let Some(package) = &mut finding.package {
            package.fixed = Some(latest.to_owned());
        }
        return Some(finding);
    }
    let last = text("last_updated")?;
    let old = last.get(..10).is_some_and(|day| {
        day.starts_with("20") && day < date(now.saturating_sub(FORGOTTEN)).as_str()
    });
    old.then(|| {
        made(
            "wp/forgotten",
            "",
            Severity::Low,
            &format!("{} has had no release for two years", of.name),
        )
        .saying(format!(
            "Last updated on {}",
            last.get(..10).unwrap_or(last)
        ))
    })
}

async fn get(url: String, proxy: &ResolvedProxy) -> Result<Value, CheckError> {
    let request = Ask {
        url,
        ..Ask::default()
    };
    let reply = ask(&request, proxy, None).await?;
    // A plugin that is closed or unknown is a 404 with an answer.
    serde_json::from_str(&reply.body)
        .map_err(|_| CheckError::Unreachable(format!("wordpress.org answered {}.", reply.status)))
}

/// Asks wordpress.org about what is installed in `root`. The names and the
/// versions of the plugins leave the computer, as they do from `WordPress`
/// itself. Brings back also how many they were.
pub async fn look(
    root: &Path,
    now: u64,
    proxy: &ResolvedProxy,
) -> Result<(Vec<Finding>, usize), CheckError> {
    look_from(API, root, now, proxy).await
}

async fn look_from(
    api: &str,
    root: &Path,
    now: u64,
    proxy: &ResolvedProxy,
) -> Result<(Vec<Finding>, usize), CheckError> {
    let mut found = Vec::new();
    if let Some((version, language)) = core(root) {
        let all = get(format!("{api}/core/stable-check/1.0/"), proxy).await?;
        let state = all
            .get(&version)
            .and_then(Value::as_str)
            .unwrap_or_default();
        let latest = all
            .as_object()
            .and_then(|o| o.iter().find(|(_, v)| v.as_str() == Some("latest")))
            .map(|(version, _)| version.clone());
        let told = match state {
            "insecure" => Some((
                "wp/core",
                Severity::High,
                format!("WordPress {version} has known vulnerabilities"),
            )),
            "outdated" => Some((
                "wp/core-update",
                Severity::Low,
                "WordPress has an update".to_owned(),
            )),
            _ => None,
        };
        if let Some((rule, severity, title)) = told {
            let mut finding = Finding::new(rule, &version, Stage::Dependencies, severity, &title);
            finding.source = Source::Wordpress;
            finding.link = Some("https://wordpress.org/news/category/releases/".to_owned());
            finding.package = Some(Package {
                ecosystem: "wordpress".to_owned(),
                name: "wordpress".to_owned(),
                version: version.clone(),
                fixed: latest,
                dev: false,
            });
            found.push(finding);
        }
        let sums = get(
            format!("{api}/core/checksums/1.0/?version={version}&locale={language}"),
            proxy,
        )
        .await?;
        let (at, sums) = (root.to_owned(), sums.get("checksums").cloned());
        if let Some(Value::Object(sums)) = sums {
            let swept = tokio::task::spawn_blocking(move || sweep(&at, &sums)).await;
            found.extend(swept.unwrap_or_default());
        }
    }
    let installed = extensions(root);
    for some in installed.chunks(AT_ONCE) {
        let mut asked = tokio::task::JoinSet::new();
        for of in some {
            let (of, proxy) = (of.clone(), proxy.clone());
            let action = format!("{}_information", of.ecosystem);
            let url = format!(
                "{api}/{}s/info/1.2/?action={action}&request%5Bslug%5D={}&request%5Bfields%5D%5Bsections%5D=1&request%5Bfields%5D%5Blast_updated%5D=1",
                of.ecosystem, of.slug
            );
            asked
                .spawn(async move { get(url, &proxy).await.map(|said| standing(&of, &said, now)) });
        }
        while let Some(done) = asked.join_next().await {
            if let Ok(said) = done {
                found.extend(said?);
            }
        }
    }
    Ok((found, installed.len()))
}

/// Compares the files of `WordPress` with those it was released with: one that
/// changed, or one too many, is how a break-in looks. May block.
pub fn sweep(root: &Path, sums: &serde_json::Map<String, Value>) -> Vec<Finding> {
    let mut changed = Vec::new();
    for (path, sum) in sums {
        // What is in wp-content belongs to the site, and has its own updates.
        if path.starts_with("wp-content/") || path.split('/').any(|part| part == "..") {
            continue;
        }
        let Ok(bytes) = std::fs::read(root.join(path)) else {
            // A readme that was removed is a good idea.
            continue;
        };
        if Some(hex::encode(Md5::digest(&bytes)).as_str()) != sum.as_str() {
            changed.push(path.clone());
        }
    }
    let known: BTreeSet<&str> = sums.keys().map(String::as_str).collect();
    let mut extra = Vec::new();
    for folder in ["wp-admin", "wp-includes"] {
        let walk = ignore::WalkBuilder::new(root.join(folder))
            .standard_filters(false)
            .build();
        for entry in walk.filter_map(Result::ok) {
            if let Some(path) = relative(root, entry.path()) {
                if ending(&path) == "php" && !known.contains(path.as_str()) {
                    extra.push(path);
                }
            }
        }
    }
    let told = |rule: &str, severity, title: &str, mut files: Vec<String>| {
        (!files.is_empty()).then(|| {
            files.sort();
            let first = files.first().cloned().unwrap_or_default();
            let mut finding = Finding::new(rule, &files.join("\0"), Stage::Code, severity, title)
                .at(&first, None)
                .with(files);
            finding.source = Source::Wordpress;
            finding
        })
    };
    [
        told(
            "wp/changed",
            Severity::High,
            "Files of WordPress are not as they were released",
            changed,
        ),
        told(
            "wp/extra",
            Severity::Critical,
            "Programs among the files of WordPress that are not its own",
            extra,
        ),
    ]
    .into_iter()
    .flatten()
    .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use serde_json::json;

    fn plugin(version: &str) -> Extension {
        Extension {
            ecosystem: "plugin",
            slug: "shop".to_owned(),
            name: "The Shop".to_owned(),
            version: version.to_owned(),
            path: "wp-content/plugins/shop".to_owned(),
        }
    }
    const NOW: u64 = 1_798_761_600; // 2027-01-01

    #[test]
    fn a_plugin_taken_down_for_a_hole_is_the_worst() {
        let said = json!({ "error": "closed", "reason": "security-issue", "description": "Closed as of today." });
        let found = standing(&plugin("1.0"), &said, NOW).unwrap();
        assert_eq!(found.severity, Severity::Critical);
        let said = json!({ "error": "closed", "reason": "author-request", "description": "" });
        assert_eq!(
            standing(&plugin("1.0"), &said, NOW).unwrap().severity,
            Severity::High
        );
        // One of the user's own.
        let unknown = json!({ "error": "Plugin not found." });
        assert_eq!(standing(&plugin("1.0"), &unknown, NOW), None);
    }

    #[test]
    fn the_notes_say_whether_an_update_cannot_wait() {
        let changelog = "<h4>2.1.0 &#8211; today</h4>\n<ul>\n<li>Improved input sanitization, and small security enhancements</li>\n</ul>\n<h4>2.0.1</h4>\n<ul>\n<li>Fixed: a stored XSS in the cart</li>\n</ul>\n<h4>2.0.0</h4>\n<ul><li>Security: older</li></ul>";
        let said = json!({ "version": "2.1.0", "last_updated": "2026-12-01 9:00am GMT", "sections": { "changelog": changelog } });
        let found = standing(&plugin("2.0.0"), &said, NOW).unwrap();
        assert_eq!(found.rule, "wp/hole");
        assert_eq!(
            found.detail.as_deref(),
            Some("Fixed: a stored XSS in the cart")
        );
        assert_eq!(found.package.unwrap().fixed.as_deref(), Some("2.1.0"));
        // That one is already in.
        assert_eq!(
            standing(&plugin("2.0.1"), &said, NOW).unwrap().rule,
            "wp/update"
        );
        assert_eq!(standing(&plugin("2.1.0"), &said, NOW), None);
        // Not in the notes: nobody knows what came after.
        assert_eq!(
            standing(&plugin("1.2"), &said, NOW).unwrap().rule,
            "wp/update"
        );
    }

    #[test]
    fn a_plugin_nobody_looks_after() {
        let said = json!({ "version": "1.0", "last_updated": "2021-03-01 9:00am GMT" });
        assert_eq!(
            standing(&plugin("1.0"), &said, NOW).unwrap().rule,
            "wp/forgotten"
        );
    }

    #[test]
    fn reads_what_is_installed() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        };
        write(
            "wp-includes/version.php",
            "<?php\n$wp_version = '6.4.2';\n$wp_local_package = 'it_IT';\n",
        );
        write("wp-content/plugins/shop/readme.txt", "x");
        write("wp-content/plugins/shop/helpers.php", "<?php // nothing");
        write(
            "wp-content/plugins/shop/shop.php",
            "<?php\n/**\n * Plugin Name: The Shop\n * Version: 1.2.3\n */",
        );
        write(
            "wp-content/themes/mine/style.css",
            "/*\nTheme Name: Mine\nVersion: 0.1\n*/",
        );
        assert_eq!(
            core(dir.path()),
            Some(("6.4.2".to_owned(), "it_IT".to_owned()))
        );
        let told: Vec<_> = extensions(dir.path())
            .into_iter()
            .map(|e| (e.ecosystem, e.slug, e.version))
            .collect();
        assert_eq!(
            told,
            [
                ("plugin", "shop".to_owned(), "1.2.3".to_owned()),
                ("theme", "mine".to_owned(), "0.1".to_owned())
            ]
        );
    }

    #[test]
    fn a_file_that_changed_and_one_too_many() {
        let dir = tempfile::tempdir().unwrap();
        for folder in ["wp-admin", "wp-includes"] {
            std::fs::create_dir(dir.path().join(folder)).unwrap();
        }
        std::fs::write(dir.path().join("index.php"), "<?php // as released").unwrap();
        std::fs::write(dir.path().join("wp-includes/load.php"), "changed").unwrap();
        std::fs::write(dir.path().join("wp-includes/wp-tmp.php"), "x").unwrap();
        let sum = hex::encode(Md5::digest(b"<?php // as released"));
        let sums = json!({
            "index.php": sum,
            "wp-includes/load.php": "0",
            "readme.html": "0",
            "wp-content/index.php": "0",
        });
        let found = sweep(dir.path(), sums.as_object().unwrap());
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].more, ["wp-includes/load.php"]);
        assert_eq!(found[1].more, ["wp-includes/wp-tmp.php"]);
    }
}
