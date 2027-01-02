//! Keys and passwords left where others read them.

use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

use crate::files::{each, ending, lines, Which};
use crate::finding::{excerpt, hidden, without_secrets, Finding, Severity, Stage};

/// What a key of each service looks like. Only those with a shape of their
/// own: a guess at anything that looks random would be wrong too often.
const SHAPES: [(&str, &str); 20] = [
    ("A Stripe live key", r"\b[sr]k_live_[0-9A-Za-z]{20,}"),
    ("An AWS key", r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    (
        "A GitHub token",
        r"\b(?:gh[pousr]_[0-9A-Za-z]{36,}|github_pat_[0-9A-Za-z_]{50,})",
    ),
    ("A GitLab token", r"\bglpat-[0-9A-Za-z_-]{20,}"),
    ("A Slack token", r"\bxox[abeprs]-[0-9A-Za-z-]{20,}"),
    (
        "A Slack webhook",
        r"https://hooks\.slack\.com/services/T[0-9A-Z]+/B[0-9A-Z]+/[0-9A-Za-z]{20,}",
    ),
    (
        "A Discord webhook",
        r"https://discord(?:app)?\.com/api/webhooks/\d{15,}/[\w-]{50,}",
    ),
    ("A Google key", r"\bAIza[0-9A-Za-z_-]{35}"),
    ("A Google OAuth secret", r"\bGOCSPX-[0-9A-Za-z_-]{28}"),
    (
        "A SendGrid key",
        r"\bSG\.[0-9A-Za-z_-]{22}\.[0-9A-Za-z_-]{43}",
    ),
    ("A Mailgun key", r"\bkey-[0-9a-f]{32}\b"),
    ("A Mailchimp key", r"\b[0-9a-f]{32}-us\d{1,2}\b"),
    ("A Brevo key", r"\bxkeysib-[0-9a-f]{64}-[0-9A-Za-z]{16}"),
    ("An Anthropic key", r"\bsk-ant-[0-9A-Za-z_-]{40,}"),
    (
        "An OpenAI key",
        r"\bsk-(?:proj-|svcacct-)?[0-9A-Za-z]{20}[0-9A-Za-z_-]{20,}",
    ),
    ("An npm token", r"\bnpm_[0-9A-Za-z]{36}\b"),
    ("A Telegram bot token", r"\b\d{8,10}:AA[0-9A-Za-z_-]{33}\b"),
    ("A Shopify token", r"\bshp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}\b"),
    (
        "A private key",
        r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----",
    ),
    (
        "The password of a database",
        r"\b(?:mysql|mariadb|postgres(?:ql)?|mongodb(?:\+srv)?|redis|amqp)://[^\s:/@'<>{}$]+:(?<secret>[^\s@'<>{}$]{4,})@(?<host>[\w.-]+)",
    ),
];

static PATTERNS: LazyLock<Vec<(&'static str, Regex)>> = LazyLock::new(|| {
    SHAPES
        .iter()
        .filter_map(|(name, shape)| Some((*name, Regex::new(shape).ok()?)))
        .collect()
});

/// Not read: they are made by a program, and the long words in them are sums.
const NOT_READ: [&str; 20] = [
    "lock", "map", "svg", "png", "jpg", "jpeg", "gif", "webp", "avif", "ico", "woff", "woff2",
    "ttf", "eot", "pdf", "zip", "gz", "mp4", "po", "pot",
];

/// A place where a secret belongs, or a name that says it is one to try with.
fn is_at_home(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    (name.starts_with(".env") && !is_example(name)) || name == "wp-config.php"
}

fn is_example(name: &str) -> bool {
    [".example", ".dist", ".sample", ".template"]
        .iter()
        .any(|end| name.ends_with(end))
}

/// Made up, or for a service of this computer.
fn is_made_up(found: &str, host: Option<&str>) -> bool {
    let low = found.to_lowercase();
    [
        "example",
        "xxxxxxxx",
        "your",
        "changeme",
        "placeholder",
        "00000000",
    ]
    .iter()
    .any(|word| low.contains(word))
        || host.is_some_and(|h| {
            let last = h.rsplit('.').next().unwrap_or(h);
            matches!(
                h,
                "localhost" | "127.0.0.1" | "host" | "db" | "mysql" | "redis" | "postgres"
            ) || matches!(last, "test" | "local")
        })
}

/// The secrets in the files that go to the repository. May block.
pub fn look(root: &Path) -> Vec<Finding> {
    let mut found = Vec::new();
    let wanted = |path: &str| {
        !NOT_READ.contains(&ending(path).as_str())
            && !path.ends_with(".min.js")
            && !path.ends_with("-lock.json")
            && !is_at_home(path)
    };
    each(root, Which::Kept, wanted, |path, text| {
        for (number, line) in lines(text) {
            for (name, pattern) in PATTERNS.iter() {
                let Some(hit) = pattern.captures(line) else {
                    continue;
                };
                let word = |group: &str| hit.name(group).map(|m| m.as_str());
                let whole = hit.get(0).map_or("", |m| m.as_str());
                if is_made_up(whole, word("host")) {
                    continue;
                }
                let secret = word("secret").unwrap_or(whole);
                let shown = line.replace(secret, &hidden(secret));
                let tries = path.starts_with("tests/") || path.contains("/tests/");
                found.push(
                    Finding::new(
                        "secret",
                        &format!("{path}\0{secret}"),
                        Stage::Secrets,
                        if tries {
                            Severity::Medium
                        } else {
                            Severity::High
                        },
                        &format!("{name} written in a file"),
                    )
                    .at(path, Some(number))
                    .saying(excerpt(&without_secrets(&shown))),
                );
                break;
            }
        }
    });
    found
}

/// What Git keeps that it should not, from the names of its files.
pub fn tracked<'a>(names: impl IntoIterator<Item = &'a str>) -> Vec<Finding> {
    names
        .into_iter()
        .filter_map(|path| {
            let name = path.rsplit('/').next().unwrap_or(path);
            let holds_settings = name.starts_with(".env")
                && !is_example(name)
                && !matches!(ending(name).as_str(), "testing" | "encrypted");
            let (severity, title) = if holds_settings || name == "wp-config.php" {
                (Severity::High, "The settings are in the repository")
            } else if matches!(ending(path).as_str(), "pem" | "key" | "p12" | "pfx" | "ppk")
                || matches!(name, "id_rsa" | "id_ed25519" | "id_ecdsa" | "auth.json")
            {
                (Severity::High, "A key is in the repository")
            } else if ending(path.trim_end_matches(".gz")) == "sql" {
                (
                    Severity::Medium,
                    "A copy of a database is in the repository",
                )
            } else {
                return None;
            };
            Some(Finding::new("tracked", path, Stage::Secrets, severity, title).at(path, None))
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn every_shape_is_one() {
        assert_eq!(PATTERNS.len(), SHAPES.len());
    }

    /// Put together here: written whole, it would stop a push.
    fn key(start: &str, end: &str) -> String {
        format!("{start}{end}")
    }

    #[test]
    fn finds_keys_and_does_not_repeat_them() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        };
        let stripe = key("sk_live_", "51HabcDEF7890ghijKLMN");
        let aws = key("AKIA", "ABCDEFGH12345678");
        write(".gitignore", "secret.txt\n");
        write(
            "src/pay.js",
            &format!("// pay\nconst stripe = new Stripe(\"{stripe}\");\n"),
        );
        write("deploy.yml", &format!("key: {aws}\n"));
        write(".env", &format!("STRIPE={stripe}\n"));
        write("secret.txt", &stripe);
        write("vendor/a/b.php", &stripe);
        write(
            "db.js",
            "connect('mysql://root:secret@localhost/app')\nconnect('mysql://app:Str0ngOne@db.shop.com/app')\n",
        );
        write("README.md", &key("sk_live_", "xxxxxxxxxxxxxxxxxxxxxxxx"));
        let mut found = look(dir.path());
        found.sort_by(|a, b| {
            a.place
                .as_ref()
                .unwrap()
                .path
                .cmp(&b.place.as_ref().unwrap().path)
        });
        let told: Vec<_> = found
            .iter()
            .map(|f| {
                let at = f.place.as_ref().unwrap();
                (f.title.as_str(), at.path.as_str(), at.line.unwrap())
            })
            .collect();
        assert_eq!(
            told,
            [
                ("The password of a database written in a file", "db.js", 2),
                ("An AWS key written in a file", "deploy.yml", 1),
                ("A Stripe live key written in a file", "src/pay.js", 2),
            ]
        );
        let all = serde_json::to_string(&found).unwrap();
        assert!(!all.contains("51Habc") && !all.contains("ABCDEFGH") && !all.contains("Str0ng"));
    }

    #[test]
    fn a_secret_that_moves_is_the_same() {
        let dir = tempfile::tempdir().unwrap();
        let line = format!("k = {}\n", key("glpat-", "abcdefghij0123456789"));
        std::fs::write(dir.path().join("a.py"), &line).unwrap();
        let before = look(dir.path());
        std::fs::write(dir.path().join("a.py"), format!("\n\n{line}")).unwrap();
        let after = look(dir.path());
        assert_eq!(before[0].id, after[0].id);
        assert_ne!(before[0].place, after[0].place);
    }

    #[test]
    fn what_git_should_not_keep() {
        let found = tracked([
            ".env",
            ".env.example",
            ".env.production",
            "app/User.php",
            "storage/oauth-private.key",
            "dump.sql",
            "database/schema.rb",
        ]);
        let paths: Vec<_> = found
            .iter()
            .map(|f| f.place.as_ref().unwrap().path.as_str())
            .collect();
        assert_eq!(
            paths,
            [
                ".env",
                ".env.production",
                "storage/oauth-private.key",
                "dump.sql"
            ]
        );
    }
}
