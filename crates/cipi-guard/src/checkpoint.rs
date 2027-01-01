//! What Checkpoint says, as findings like any other.

use std::sync::LazyLock;

use regex::Regex;
use serde::Deserialize;

use crate::finding::{excerpt, without_secrets, Finding, Severity, Source, Stage};

/// Starts Checkpoint from a folder of ours on a site, without starting the
/// site. Takes the folder of the site, that of the package, and the checks to
/// leave out; says a line of JSON before each check and one after.
///
/// It needs of Laravel only what every site already has. The settings of the
/// site are not read, as that would run its code: the check that wants them is
/// one of those left out, and [`crate::look_at_settings`] reads `.env` itself.
pub const RUNNER: &str = r#"<?php
[, $root, $package] = $argv;
$skip = array_slice($argv, 3);
chdir($root);
$say = static fn (array $what) => fwrite(STDOUT, json_encode($what, JSON_INVALID_UTF8_SUBSTITUTE | JSON_UNESCAPED_SLASHES)."\n");
require $root.'/vendor/autoload.php';
spl_autoload_register(static function (string $class) use ($package): void {
    if (strncmp($class, 'Checkpoint\\', 11) === 0 && is_file($file = $package.'/src/'.strtr(substr($class, 11), '\\', '/').'.php')) {
        require $file;
    }
}, true, true);
$app = new Illuminate\Foundation\Application($root);
$own = is_file($root.'/config/checkpoint.php') ? (array) require $root.'/config/checkpoint.php' : [];
$settings = $own + (array) require $package.'/config/checkpoint.php';
$app->instance('config', new Illuminate\Config\Repository(['checkpoint' => $settings]));
$quiet = array_flip((array) ($settings['suppressed'] ?? []));
foreach (Checkpoint\Scanner::withDefaultChecks($root)->except($skip)->checks() as $check) {
    $name = $check->name();
    $say(['check' => $name]);
    try {
        $result = $check->run();
        $details = $hashes = [];
        foreach ($result->details as $detail) {
            $hash = method_exists($result, 'hashFor') ? $result->hashFor($name, $detail) : substr(sha1($name.'|'.$detail), 0, 12);
            if (! isset($quiet[$hash])) {
                $details[] = $detail;
                $hashes[] = $hash;
            }
        }
        $status = $result->details && ! $details ? 'pass' : $result->status;
        $say(['check' => $name, 'status' => $status, 'message' => $result->message, 'details' => $details, 'hashes' => $hashes]);
    } catch (Throwable $e) {
        $say(['check' => $name, 'status' => 'broken', 'message' => $e->getMessage()]);
    }
}
"#;

/// The `composer.json` that brings Checkpoint and nothing else: what it is
/// made with is replaced by what the site has.
pub const CHECKPOINT_JSON: &str = r#"{
    "description": "Checkpoint, as Cipi for desktop runs it on your sites.",
    "require": { "andreapollastri/checkpoint": "^1.3" },
    "replace": {
        "illuminate/support": "*",
        "illuminate/console": "*",
        "symfony/finder": "*",
        "symfony/process": "*"
    },
    "config": { "platform": { "php": "8.1.0" }, "allow-plugins": false }
}
"#;

/// A line of [`RUNNER`].
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Heard {
    /// The name of the check.
    pub check: String,
    /// `pass`, `warn`, `fail`, or `broken`. Nothing when it is starting.
    pub status: Option<String>,
    /// What came out of it, in one line.
    #[serde(default)]
    pub message: String,
    /// The single things.
    #[serde(default)]
    pub details: Vec<String>,
    /// What tells each of them apart.
    #[serde(default)]
    pub hashes: Vec<String>,
}

/// How a check is told.
struct Told {
    rule: &'static str,
    stage: Stage,
    severity: Severity,
    title: &'static str,
    /// One finding for all it found: they are fixed together.
    together: bool,
}

#[allow(clippy::too_many_lines)] // A table.
fn told(check: &str) -> Option<Told> {
    use Severity::{Critical, High, Low, Medium};
    use Stage::{Code, Dependencies, Exposure, Secrets, Settings};
    let (rule, stage, severity, title, together) = match check {
        "Composer CVE Audit" | "NPM CVE Audit" => (
            "checkpoint/audit",
            Dependencies,
            High,
            "A package with a known vulnerability",
            false,
        ),
        "PHP CVE Audit" => (
            "checkpoint/php",
            Dependencies,
            Medium,
            "This PHP is missing security releases",
            true,
        ),
        "EOL Versions" => (
            "checkpoint/eol",
            Dependencies,
            Medium,
            "A version that is not supported for long",
            false,
        ),
        "Package Freshness (Supply Chain)" => (
            "checkpoint/fresh",
            Dependencies,
            Low,
            "Packages released in the last few days",
            true,
        ),
        "Suspicious Vendor Autoload" => (
            "checkpoint/autoload",
            Dependencies,
            Low,
            "Packages that run code at every request",
            true,
        ),
        "Supply Chain Tooling" => (
            "checkpoint/tooling",
            Dependencies,
            Low,
            "Nothing on this computer stops malicious npm packages",
            true,
        ),
        "Outdated Composer Packages" => (
            "checkpoint/outdated",
            Dependencies,
            Low,
            "Packages behind their latest release",
            true,
        ),
        "Abandoned Composer Packages" => (
            "checkpoint/abandoned",
            Dependencies,
            Low,
            "Packages nobody looks after any more",
            true,
        ),
        "Composer Configuration" => (
            "checkpoint/composer",
            Dependencies,
            Medium,
            "Composer is set to accept less than it should",
            false,
        ),
        ".gitignore Sensitive Files" => (
            "checkpoint/gitignore",
            Secrets,
            Low,
            "Files Git should be told to ignore",
            true,
        ),
        "Hardcoded Secrets" => (
            "checkpoint/secret",
            Secrets,
            High,
            "A secret written in the code",
            false,
        ),
        "Environment Configuration" => (
            "checkpoint/environment",
            Settings,
            Medium,
            "A setting to change before publishing",
            false,
        ),
        "File Permissions" => (
            "checkpoint/permissions",
            Settings,
            Low,
            "A file too many can read or write",
            false,
        ),
        "CORS Configuration" => (
            "checkpoint/cors",
            Settings,
            Medium,
            "Other sites may use this one",
            false,
        ),
        "Session & Cookie Security" => (
            "checkpoint/session",
            Settings,
            Medium,
            "Session cookies are not protected enough",
            false,
        ),
        "PHP Configuration (php.ini)" => (
            "checkpoint/ini",
            Settings,
            Low,
            "PHP settings that could be tighter",
            true,
        ),
        "SQL Injection Risks" => (
            "checkpoint/sql",
            Code,
            High,
            "SQL put together from a variable",
            false,
        ),
        "Command Injection Risks" => (
            "checkpoint/command",
            Code,
            Critical,
            "A command put together from a variable",
            false,
        ),
        "Insecure Deserialization" => (
            "checkpoint/unserialize",
            Code,
            High,
            "Objects made from data that came from outside",
            false,
        ),
        "Path Traversal Risks" => (
            "checkpoint/path",
            Code,
            High,
            "A file chosen by who visits",
            false,
        ),
        "XML External Entity (XXE) Risks" => (
            "checkpoint/xxe",
            Code,
            High,
            "XML that can read files",
            false,
        ),
        "XSS (Cross-Site Scripting) Risks" => (
            "checkpoint/xss",
            Code,
            High,
            "Text shown without being escaped",
            false,
        ),
        "CSRF Protection" => (
            "checkpoint/csrf",
            Code,
            Medium,
            "A form other sites can send",
            false,
        ),
        "Mass Assignment Vulnerabilities" => (
            "checkpoint/mass",
            Code,
            Medium,
            "A model anybody can fill",
            false,
        ),
        "Open Redirect Risks" => (
            "checkpoint/redirect",
            Code,
            Medium,
            "A redirect to where the visitor says",
            false,
        ),
        "SSRF Risks" => (
            "checkpoint/ssrf",
            Code,
            High,
            "A request to where the visitor says",
            false,
        ),
        "TLS Certificate Verification" => (
            "checkpoint/tls",
            Code,
            Medium,
            "Certificates are not checked",
            false,
        ),
        "Weak Cryptography" => (
            "checkpoint/crypto",
            Code,
            Medium,
            "Cryptography that does not hold any more",
            false,
        ),
        "Insecure RNG" => (
            "checkpoint/random",
            Code,
            Medium,
            "A secret that can be guessed",
            false,
        ),
        "Debug Functions in Production Code" => (
            "checkpoint/debug",
            Code,
            Low,
            "A debug call left in the code",
            false,
        ),
        "Sensitive Data Exposure" => (
            "checkpoint/sensitive",
            Code,
            Medium,
            "Something private that may be shown",
            false,
        ),
        "Public Directory Exposure" => (
            "checkpoint/public",
            Exposure,
            High,
            "A file in the public folder that should not be there",
            false,
        ),
        _ => return None,
    };
    Some(Told {
        rule,
        stage,
        severity,
        title,
        together,
    })
}

/// `app/Http/Files.php:12 — $code`, or the same with no line.
static PLACED: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r"^(?<path>[\w@./-]+\.[A-Za-z]\w*)(?::(?<line>\d+))?(?:\s+[—–-]\s+|:\s+)(?<rest>.+)$",
    )
    .ok()
});

/// What a check found. Nothing when it passed.
pub fn findings(heard: &Heard) -> Vec<Finding> {
    let failed = match heard.status.as_deref() {
        Some("fail") => true,
        Some("warn") => false,
        _ => return Vec::new(),
    };
    let told = told(&heard.check);
    let (rule, stage, severity, title, together) = match &told {
        Some(t) => (t.rule, t.stage, t.severity, t.title, t.together),
        // A check of the site's own, or one that came after this version.
        None => (
            "checkpoint/other",
            Stage::Code,
            Severity::High,
            heard.check.as_str(),
            false,
        ),
    };
    // It is less sure of what it only warns about.
    let severity = if failed {
        severity
    } else {
        severity.max(Severity::Medium)
    };
    let made = |key: &str| {
        let mut finding = Finding::new(rule, key, stage, severity, title);
        finding.source = Source::Checkpoint;
        finding
    };
    if together || heard.details.is_empty() {
        // Its message changes when PHP has a new release, and it is news.
        let key = if rule == "checkpoint/php" {
            &heard.message
        } else {
            &heard.check
        };
        if heard.message.contains("skipping") {
            // A site without npm, or without views, has nothing to look at.
            return Vec::new();
        }
        let message = heard.message.replace("(s)", "s");
        let mut all = made(key).with(heard.details.iter().map(|d| d.trim().to_owned()).collect());
        if heard.details.is_empty() && !failed {
            // It could not look, which is not as bad as what it looks for.
            all.severity = Severity::Low;
            all.title = format!("{} could not be checked", heard.check);
        }
        // That there are some is seen.
        all.detail = Some(message).filter(|m| !m.ends_with("found."));
        return vec![all];
    }
    let hashes = heard.hashes.iter().map(String::as_str);
    heard
        .details
        .iter()
        .zip(hashes.chain(std::iter::repeat("")))
        .map(|(detail, hash)| {
            let key = if hash.is_empty() { detail } else { hash };
            let finding = made(key);
            let shown = |text: &str| {
                if stage == Stage::Secrets {
                    excerpt(&without_secrets(text))
                } else {
                    excerpt(text)
                }
            };
            match PLACED.as_ref().and_then(|p| p.captures(detail)) {
                Some(found) => {
                    let text = |name: &str| found.name(name).map_or("", |m| m.as_str());
                    finding
                        .at(text("path"), text("line").parse().ok())
                        .saying(shown(text("rest")))
                }
                None => finding.saying(shown(detail)),
            }
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn heard(check: &str, status: &str, details: &[&str]) -> Heard {
        Heard {
            check: check.to_owned(),
            status: Some(status.to_owned()),
            message: format!("{} issue(s) found.", details.len()),
            details: details.iter().map(|d| (*d).to_owned()).collect(),
            hashes: details.iter().map(|d| format!("#{}", d.len())).collect(),
        }
    }

    #[test]
    fn a_line_of_code_is_a_place_to_go_to() {
        let found = findings(&heard(
            "Command Injection Risks",
            "fail",
            &["app/Http/Controllers/BadController.php:10 — shell_exec('ls '.$request->input('dir'));"],
        ));
        assert_eq!(found.len(), 1);
        let place = found[0].place.as_ref().unwrap();
        assert_eq!(place.path, "app/Http/Controllers/BadController.php");
        assert_eq!(place.line, Some(10));
        assert_eq!(
            found[0].detail.as_deref(),
            Some("shell_exec('ls '.$request->input('dir'));")
        );
        assert_eq!(found[0].severity, Severity::Critical);

        let form = findings(&heard(
            "CSRF Protection",
            "fail",
            &["resources/views/bad.blade.php: 1 form(s) with POST but no @csrf directive."],
        ));
        assert_eq!(form[0].place.as_ref().unwrap().line, None);
    }

    #[test]
    fn a_secret_is_not_written_again() {
        let found = findings(&heard(
            "Hardcoded Secrets",
            "fail",
            &["app/Pay.php:6 — private string $apiKey = 'sk_live_51HxxxxxxxxxxxxxxxxAbCd';"],
        ));
        let told = serde_json::to_string(&found).unwrap();
        assert!(!told.contains("51Hxx") && told.contains("sk_l••••••"));
    }

    #[test]
    fn what_is_fixed_together_is_told_once() {
        let many = heard(
            "Suspicious Vendor Autoload",
            "warn",
            &[
                "laravel/prompts — autoload.files: src/helpers.php",
                "a/b — x",
            ],
        );
        let found = findings(&many);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].more.len(), 2);
        // One package more is not another problem.
        let fewer = heard("Suspicious Vendor Autoload", "warn", &["a/b — x"]);
        assert_eq!(findings(&fewer)[0].id, found[0].id);
    }

    #[test]
    fn a_warning_is_less_sure_than_a_failure() {
        let line = ["a/b.php:1 — DB::raw($x)"];
        let sure = findings(&heard("SQL Injection Risks", "fail", &line));
        let unsure = findings(&heard("SQL Injection Risks", "warn", &line));
        assert_eq!(sure[0].severity, Severity::High);
        assert_eq!(unsure[0].severity, Severity::Medium);
    }

    #[test]
    fn what_could_not_be_checked_is_not_what_it_looks_for() {
        let mut audit = heard("Composer CVE Audit", "warn", &[]);
        audit.message = "Could not run `composer audit`.".to_owned();
        let found = findings(&audit);
        assert_eq!(found[0].severity, Severity::Low);
        assert_eq!(found[0].title, "Composer CVE Audit could not be checked");
        audit.message = "No lock file found (package-lock.json) — skipping NPM audit.".to_owned();
        assert!(findings(&audit).is_empty());
    }

    #[test]
    fn what_passed_or_is_starting_says_nothing() {
        assert!(findings(&heard("XXE", "pass", &[])).is_empty());
        let starting: Heard = serde_json::from_str(r#"{"check":"XXE"}"#).unwrap();
        assert!(findings(&starting).is_empty());
    }

    #[test]
    fn a_check_of_the_site_is_told_by_its_name() {
        let found = findings(&heard("No inline SQL", "fail", &["somewhere"]));
        assert_eq!(found[0].title, "No inline SQL");
        assert_eq!(found[0].rule, "checkpoint/other");
    }
}
