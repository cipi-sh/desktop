//! The settings a site is published with.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

use crate::finding::{Finding, Severity, Stage};
use crate::Kind;

/// The values of a `.env`, as far as what is asked of them needs.
fn env(text: &str) -> BTreeMap<&str, &str> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            let (name, value) = line
                .strip_prefix("export ")
                .unwrap_or(line)
                .split_once('=')?;
            if name.starts_with('#') {
                return None;
            }
            let value = value.trim();
            let quoted = value
                .strip_prefix(['"', '\''])
                .and_then(|v| v.split(['"', '\'']).next());
            let plain = || value.split(" #").next().unwrap_or(value).trim();
            Some((name.trim(), quoted.unwrap_or_else(plain)))
        })
        .collect()
}

static DEFINE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r#"(?m)^\s*define\s*\(\s*['"](?<name>\w+)['"]\s*,\s*(?:'(?<one>[^']*)'|"(?<two>[^"]*)"|(?<bare>[^)'"]+?))\s*\)"#).ok()
});

/// What a `wp-config.php` defines, each value as it is written.
fn defined(text: &str) -> BTreeMap<&str, &str> {
    DEFINE
        .as_ref()
        .into_iter()
        .flat_map(|d| d.captures_iter(text))
        .filter_map(|c| {
            Some((
                c.name("name")?.as_str(),
                c.name("one")
                    .or_else(|| c.name("two"))
                    .or_else(|| c.name("bare"))?
                    .as_str(),
            ))
        })
        .collect()
}

fn is_on(value: Option<&&str>) -> bool {
    value.is_some_and(|v| matches!(v.to_lowercase().as_str(), "true" | "1" | "on" | "yes"))
}

fn made(rule: &str, file: &str, severity: Severity, title: &str) -> Finding {
    Finding::new(rule, file, Stage::Settings, severity, title).at(file, None)
}

fn of_laravel(text: &str, found: &mut Vec<Finding>) {
    let env = env(text);
    let file = ".env";
    if env.get("APP_KEY").is_none_or(|key| key.is_empty()) {
        found.push(made(
            "env/key",
            file,
            Severity::High,
            "The app has no key to encrypt with",
        ));
    }
    if is_on(env.get("APP_DEBUG")) {
        found.push(
            made(
                "env/debug",
                file,
                Severity::High,
                "Errors show the code and the settings",
            )
            .saying("APP_DEBUG=true")
            .only_online(),
        );
    }
    if let Some(now) = env.get("APP_ENV").filter(|v| **v != "production") {
        found.push(
            made(
                "env/environment",
                file,
                Severity::Low,
                "The app does not know it is online",
            )
            .saying(format!("APP_ENV={now}"))
            .only_online(),
        );
    }
    if !is_on(env.get("SESSION_SECURE_COOKIE")) {
        found.push(
            made(
                "env/cookie",
                file,
                Severity::Low,
                "The session cookie also travels over plain HTTP",
            )
            .saying("SESSION_SECURE_COOKIE is not true")
            .only_online(),
        );
    }
}

const SALTS: [&str; 8] = [
    "AUTH_KEY",
    "SECURE_AUTH_KEY",
    "LOGGED_IN_KEY",
    "NONCE_KEY",
    "AUTH_SALT",
    "SECURE_AUTH_SALT",
    "LOGGED_IN_SALT",
    "NONCE_SALT",
];

fn of_wordpress(text: &str, found: &mut Vec<Finding>) {
    let has = defined(text);
    let file = "wp-config.php";
    let weak: Vec<String> = SALTS
        .iter()
        .filter(|name| {
            has.get(**name)
                .is_none_or(|v| v.len() < 16 || v.contains("put your unique phrase"))
        })
        .map(|name| (*name).to_owned())
        .collect();
    // Some keep them in a file of their own, or read them from the system.
    let elsewhere = weak.len() == SALTS.len() && text.contains("salt");
    if !weak.is_empty() && !elsewhere {
        found.push(
            made(
                "wp/salts",
                file,
                Severity::High,
                "The keys that sign who is logged in are those of everybody",
            )
            .with(weak),
        );
    }
    if is_on(has.get("WP_DEBUG"))
        && has
            .get("WP_DEBUG_DISPLAY")
            .is_none_or(|v| v.to_lowercase() != "false")
    {
        found.push(
            made(
                "wp/debug",
                file,
                Severity::Medium,
                "Errors are shown to who visits",
            )
            .saying("WP_DEBUG is true, and WP_DEBUG_DISPLAY is not false")
            .only_online(),
        );
    }
    if is_on(has.get("WP_DEBUG_LOG")) {
        found.push(
            made(
                "wp/log",
                file,
                Severity::Medium,
                "The log is in a folder anybody can read",
            )
            .saying("WP_DEBUG_LOG is true: wp-content/debug.log")
            .only_online(),
        );
    }
    if !is_on(has.get("DISALLOW_FILE_EDIT")) && !is_on(has.get("DISALLOW_FILE_MODS")) {
        found.push(
            made(
                "wp/edit",
                file,
                Severity::Low,
                "Whoever gets into the dashboard can change the code",
            )
            .saying("DISALLOW_FILE_EDIT is not true")
            .only_online(),
        );
    }
}

/// What anybody on the computer can write to.
#[cfg(unix)]
fn open_to_all(root: &Path) -> Vec<Finding> {
    use std::os::unix::fs::PermissionsExt;
    [
        ".env",
        "wp-config.php",
        "index.php",
        "public",
        "storage",
        "bootstrap/cache",
        "wp-content",
        "wp-content/uploads",
        "wp-content/plugins",
    ]
    .iter()
    .filter_map(|path| {
        let meta = std::fs::metadata(root.join(path)).ok()?;
        let mode = meta.permissions().mode() & 0o777;
        (mode & 0o002 != 0).then(|| {
            made(
                "writable",
                path,
                Severity::Medium,
                "Anybody on the computer can change it",
            )
            .saying(format!("{path} has permissions {mode:o}"))
        })
    })
    .collect()
}

/// The settings of the site in `root`. May block.
pub fn look(root: &Path, kind: Kind) -> Vec<Finding> {
    let mut found = Vec::new();
    let read = |file: &str| std::fs::read_to_string(root.join(file)).ok();
    match kind {
        Kind::Laravel => {
            if let Some(text) = read(".env") {
                of_laravel(&text, &mut found);
            }
        }
        Kind::WordPress => {
            if let Some(text) = read("wp-config.php") {
                of_wordpress(&text, &mut found);
            }
        }
        Kind::Other => {}
    }
    #[cfg(unix)]
    found.extend(open_to_all(root));
    found
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn rules(text: &str, read: fn(&str, &mut Vec<Finding>)) -> Vec<(String, bool)> {
        let mut found = Vec::new();
        read(text, &mut found);
        found.into_iter().map(|f| (f.rule, f.online)).collect()
    }

    #[test]
    fn a_laravel_as_it_is_while_working_on_it() {
        let told = rules(
            "APP_ENV=local\nAPP_KEY=base64:x\nAPP_DEBUG=true # for now\n",
            of_laravel,
        );
        // Nothing of this is a problem here.
        assert!(told.iter().all(|(_, online)| *online));
        assert_eq!(told.len(), 3);
        let ready = "APP_ENV=production\nAPP_KEY=\"base64:x\"\nAPP_DEBUG=false\nSESSION_SECURE_COOKIE=true\n";
        assert!(rules(ready, of_laravel).is_empty());
        assert_eq!(
            rules(
                "APP_ENV=production\nAPP_KEY=\nSESSION_SECURE_COOKIE=1\n",
                of_laravel
            ),
            [("env/key".to_owned(), false)]
        );
    }

    #[test]
    fn a_wordpress_with_the_keys_it_came_with() {
        let mut text =
            "define( 'WP_DEBUG', true );\ndefine('DISALLOW_FILE_EDIT', true);\n".to_owned();
        for name in SALTS {
            text = format!("{text}define( '{name}', 'put your unique phrase here' );\n");
        }
        assert_eq!(
            rules(&text, of_wordpress),
            [
                ("wp/salts".to_owned(), false),
                ("wp/debug".to_owned(), true)
            ]
        );
        let good = text.replace("put your unique phrase here", "k}8#x);Lq(define(2)zP!v0~");
        assert_eq!(rules(&good, of_wordpress), [("wp/debug".to_owned(), true)]);
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_open_to_all() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let storage = dir.path().join("storage");
        std::fs::create_dir(&storage).unwrap();
        std::fs::set_permissions(&storage, std::fs::Permissions::from_mode(0o777)).unwrap();
        let found = look(dir.path(), Kind::Laravel);
        assert_eq!(found.len(), 1);
        assert_eq!(
            found.first().unwrap().detail.as_deref(),
            Some("storage has permissions 777")
        );
    }
}
