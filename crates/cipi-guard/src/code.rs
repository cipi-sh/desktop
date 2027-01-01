//! What PHP written without a framework does with what a visitor sends, and
//! what somebody who got in leaves behind. Only what is wrong in one line on
//! its own: following a value through a program is for other tools.

use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

use crate::files::{each, ending, lines, Which};
use crate::finding::{excerpt, Finding, Severity, Stage};
use crate::Kind;

struct Rule {
    name: &'static str,
    severity: Severity,
    title: &'static str,
    pattern: &'static str,
    /// What makes the same line right.
    unless: &'static [&'static str],
}

const ESCAPED: [&str; 8] = [
    "htmlspecialchars",
    "htmlentities",
    "esc_",
    "intval",
    "(int)",
    "absint",
    "sanitize_",
    "wp_kses",
];

const RULES: [Rule; 9] = [
    Rule {
        name: "code/hidden",
        severity: Severity::Critical,
        title: "Code that hides what it does",
        pattern: r"\b(?:eval|assert)\s*\(\s*(?:@\s*)?(?:base64_decode|gzinflate|gzuncompress|str_rot13|hex2bin|strrev)\s*\(",
        unless: &[],
    },
    Rule {
        name: "code/backdoor",
        severity: Severity::Critical,
        title: "Code that runs what it is sent",
        pattern: r"\b(?:eval|assert|create_function)\s*\([^;]*\$_(?:GET|POST|REQUEST|COOKIE|SERVER)|\$\w+\s*\(\s*\$_(?:GET|POST|REQUEST|COOKIE)\s*\[[^\]]+\]\s*\)",
        unless: &[],
    },
    Rule {
        name: "code/command",
        severity: Severity::Critical,
        title: "A command put together from what a visitor sends",
        pattern: r"\b(?:system|exec|shell_exec|passthru|popen|proc_open)\s*\([^;]*\$_(?:GET|POST|REQUEST|COOKIE)",
        unless: &["escapeshell", "curl_exec"],
    },
    Rule {
        name: "code/include",
        severity: Severity::High,
        title: "A file to run chosen by who visits",
        pattern: r#"(?:^|[^'"$>\w])(?:include|require)(?:_once)?[\s(][^;]*\$_(?:GET|POST|REQUEST|COOKIE)"#,
        unless: &["basename", "sanitize_"],
    },
    Rule {
        name: "code/sql",
        severity: Severity::High,
        title: "SQL put together from what a visitor sends",
        pattern: r"(?i)(?:\b(?:mysqli?_query|pg_query)|->\s*(?:query|exec|get_results|get_var|get_row|get_col))\s*\([^;]*\$_(?:GET|POST|REQUEST|COOKIE)",
        unless: &[
            "prepare",
            "intval",
            "(int)",
            "absint",
            "esc_sql",
            "escape_string",
        ],
    },
    Rule {
        name: "code/unserialize",
        severity: Severity::High,
        title: "Objects made from what a visitor sends",
        pattern: r"\b(?:maybe_)?unserialize\s*\([^;]*\$_(?:GET|POST|REQUEST|COOKIE)",
        unless: &[],
    },
    Rule {
        name: "code/upload",
        severity: Severity::High,
        title: "A file kept with the name the visitor gave it",
        pattern: r#"\bmove_uploaded_file\s*\([^;]*\$_FILES\s*\[[^\]]+\]\s*\[\s*['"]name['"]"#,
        unless: &["sanitize_file_name", "pathinfo"],
    },
    Rule {
        name: "code/xss",
        severity: Severity::High,
        title: "What a visitor sends is shown as it is",
        pattern: r"(?:\b(?:echo|print)\b|<\?=)[^;]*\$_(?:GET|POST|REQUEST|COOKIE)",
        unless: &ESCAPED,
    },
    Rule {
        name: "code/redirect",
        severity: Severity::Medium,
        title: "A redirect to where the visitor says",
        pattern: r#"(?:\bheader\s*\(\s*['"]Location:[^;]*|\bwp_redirect\s*\([^;]*)\$_(?:GET|POST|REQUEST)"#,
        unless: &["wp_validate_redirect", "esc_url"],
    },
];

static PATTERNS: LazyLock<Vec<(&'static Rule, Regex)>> = LazyLock::new(|| {
    RULES
        .iter()
        .filter_map(|rule| Some((rule, Regex::new(rule.pattern).ok()?)))
        .collect()
});

fn is_comment(line: &str) -> bool {
    let line = line.trim_start();
    ["//", "*", "/*", "#"].iter().any(|s| line.starts_with(s))
}

/// A PHP file in a folder for pictures is how a break-in looks. `WordPress` and
/// some plugins leave one that only says so.
fn is_out_of_place(path: &str, text: &str) -> bool {
    path.starts_with("wp-content/uploads/")
        && !(text.len() < 400
            && (text.contains("Silence is golden") || text.replace("<?php", "").trim().is_empty()))
}

/// Reads the PHP of the site. May block.
pub fn look(root: &Path, kind: Kind) -> Vec<Finding> {
    let mut found = Vec::new();
    let wanted = |path: &str| {
        matches!(ending(path).as_str(), "php" | "phtml" | "inc" | "php5" | "phar")
            // The cache of the views repeats the views.
            && !path.starts_with("storage/framework/")
    };
    each(root, Which::Every, wanted, |path, text| {
        if kind == Kind::WordPress && is_out_of_place(path, text) {
            found.push(
                Finding::new(
                    "code/uploads",
                    path,
                    Stage::Code,
                    Severity::Critical,
                    "A program among the uploaded pictures",
                )
                .at(path, None),
            );
        }
        for (number, line) in lines(text) {
            if is_comment(line) {
                continue;
            }
            for (rule, pattern) in PATTERNS.iter() {
                if !pattern.is_match(line) || rule.unless.iter().any(|right| line.contains(right)) {
                    continue;
                }
                found.push(
                    Finding::new(
                        rule.name,
                        &format!("{path}\0{}", line.trim()),
                        Stage::Code,
                        rule.severity,
                        rule.title,
                    )
                    .at(path, Some(number))
                    .saying(excerpt(line)),
                );
                break;
            }
        }
    });
    found
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn rule_of(line: &str) -> Option<&'static str> {
        PATTERNS
            .iter()
            .find(|(rule, p)| p.is_match(line) && !rule.unless.iter().any(|u| line.contains(u)))
            .map(|(rule, _)| rule.name)
    }

    #[test]
    fn tells_what_is_wrong_from_what_is_right() {
        assert_eq!(PATTERNS.len(), RULES.len());
        for (line, rule) in [
            ("eval(base64_decode('aWY='));", Some("code/hidden")),
            ("@eval($_POST['x']);", Some("code/backdoor")),
            ("$f($_REQUEST['c']);", Some("code/backdoor")),
            (
                "$out = shell_exec('ls ' . $_GET['dir']);",
                Some("code/command"),
            ),
            ("shell_exec('ls ' . escapeshellarg($_GET['dir']));", None),
            ("include $_GET['page'] . '.php';", Some("code/include")),
            ("'include' => $_REQUEST['service'],", None),
            (
                "$wpdb->get_results(\"select * from x where a = {$_GET['a']}\");",
                Some("code/sql"),
            ),
            (
                "$wpdb->get_results($wpdb->prepare('select %s', $_GET['a']));",
                None,
            ),
            (
                "unserialize(stripslashes($_COOKIE['cart']));",
                Some("code/unserialize"),
            ),
            ("echo 'Hello ' . $_GET['name'];", Some("code/xss")),
            ("<p><?= $_GET['q'] ?></p>", Some("code/xss")),
            ("echo esc_html($_GET['name']);", None),
            ("if (isset($_GET['name'])) { show(); }", None),
            ("header('Location: ' . $_GET['to']);", Some("code/redirect")),
            (
                "move_uploaded_file($_FILES['a']['tmp_name'], 'up/' . $_FILES['a']['name']);",
                Some("code/upload"),
            ),
        ] {
            assert_eq!(rule_of(line), rule, "{line}");
        }
    }

    #[test]
    fn a_program_among_the_pictures() {
        let dir = tempfile::tempdir().unwrap();
        let uploads = dir.path().join("wp-content/uploads");
        std::fs::create_dir_all(uploads.join("2026")).unwrap();
        std::fs::write(uploads.join("index.php"), "<?php\n// Silence is golden.\n").unwrap();
        std::fs::write(uploads.join("2026/cat.php"), "<?php echo 1;").unwrap();
        let found = look(dir.path(), Kind::WordPress);
        assert_eq!(found.len(), 1);
        assert_eq!(
            found.first().unwrap().place.as_ref().unwrap().path,
            "wp-content/uploads/2026/cat.php"
        );
        assert!(look(dir.path(), Kind::Other).is_empty());
    }
}
