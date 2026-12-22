//! What must not slip into a commit: environment files and secrets.

use crate::diff::{split, LineKind, RawFile};
use crate::GitError;

/// Whether `path` is an environment file with real values in it. Examples hold
/// none, and Laravel's encrypted ones are made to be committed.
#[must_use]
pub fn is_env_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    let Some(rest) = name.strip_prefix(".env") else {
        return false;
    };
    let harmless = ["example", "sample", "dist", "template", "encrypted"];
    rest.is_empty()
        || (rest.starts_with('.') && !rest.split('.').any(|part| harmless.contains(&part)))
}

/// How a token starts, how long the rest of it is at least, and whose it is.
const TOKENS: &[(&str, usize, &str)] = &[
    ("AKIA", 16, "an AWS access key"),
    ("ASIA", 16, "an AWS access key"),
    ("ghp_", 36, "a GitHub token"),
    ("gho_", 36, "a GitHub token"),
    ("ghs_", 36, "a GitHub token"),
    ("github_pat_", 40, "a GitHub token"),
    ("glpat-", 20, "a GitLab token"),
    ("sk_live_", 20, "a Stripe secret key"),
    ("rk_live_", 20, "a Stripe restricted key"),
    ("xoxb-", 10, "a Slack token"),
    ("xoxp-", 10, "a Slack token"),
    ("xoxa-", 10, "a Slack token"),
    ("xoxr-", 10, "a Slack token"),
    ("xoxs-", 10, "a Slack token"),
];

fn is_token_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '_' | '-')
}

/// What secret a line seems to hold.
fn secret_in(line: &str) -> Option<&'static str> {
    if line.contains("-----BEGIN ") && line.contains("PRIVATE KEY-----") {
        return Some("a private key");
    }
    let lower = line.to_ascii_lowercase();
    if let Some((_, rest)) = lower.split_once("aws_secret_access_key") {
        let value = rest.trim_start_matches(['"', '\'', ' ', '=', ':', '>']);
        let long = value
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '+'))
            .count();
        if long >= 40 {
            return Some("an AWS secret key");
        }
    }
    TOKENS.iter().find_map(|(prefix, least, kind)| {
        line.match_indices(prefix)
            .any(|(at, _)| {
                let (before, token) = line.split_at(at);
                let on_its_own = !before.chars().next_back().is_some_and(is_token_char);
                let rest = token.get(prefix.len()..).unwrap_or_default();
                on_its_own && rest.chars().take_while(|c| is_token_char(*c)).count() >= *least
            })
            .then_some(*kind)
    })
}

/// Refuses staged changes that would put an environment file or a secret in
/// the history. `staged` is what `git diff --cached` wrote.
pub(crate) fn check(staged: &[u8]) -> Result<(), GitError> {
    for file in split(staged).iter().filter(|f| !f.deletes()) {
        let path = file.path();
        if is_env_file(&path) {
            return Err(GitError::EnvironmentFile(path));
        }
        if let Some(kind) = secret_added(file) {
            return Err(GitError::Secret { file: path, kind });
        }
    }
    Ok(())
}

fn secret_added(file: &RawFile<'_>) -> Option<&'static str> {
    file.hunks
        .iter()
        .flat_map(|h| &h.lines)
        .filter(|l| l.kind == LineKind::Added)
        .find_map(|l| secret_in(&String::from_utf8_lossy(l.text)))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn environment_files_with_values_are_told_apart() {
        for (path, env) in [
            (".env", true),
            ("app/.env", true),
            (".env.production", true),
            (".env.testing", true),
            (".env.example", false),
            (".env.testing.example", false),
            (".env.example.local", false),
            (".env.production.encrypted", false),
            (".env.dist", false),
            (".envrc", false),
            ("env", false),
            ("config/env.php", false),
        ] {
            assert_eq!(is_env_file(path), env, "{path}");
        }
    }

    #[test]
    fn secrets_are_recognised_by_their_shape() {
        let filler = "a1B2".repeat(12);
        for (line, kind) in [
            (
                format!("-----BEGIN {}PRIVATE KEY-----", "OPENSSH "),
                Some("a private key"),
            ),
            (
                format!("'key' => 'AK{}ABCDEFGHIJ234567',", "IA"),
                Some("an AWS access key"),
            ),
            (
                format!("AWS_SECRET_ACCESS_KEY={}", &filler[..40]),
                Some("an AWS secret key"),
            ),
            ("AWS_SECRET_ACCESS_KEY=".to_owned(), None),
            ("'secret' => env('AWS_SECRET_ACCESS_KEY'),".to_owned(), None),
            (
                format!("token: gh{}_{}", "p", &filler[..36]),
                Some("a GitHub token"),
            ),
            (
                format!("sk_{}_{}", "live", &filler[..24]),
                Some("a Stripe secret key"),
            ),
            ("sk_live_xxx".to_owned(), None),
            (format!("MAKIA{}", &filler[..20].to_uppercase()), None),
            ("return true;".to_owned(), None),
        ] {
            assert_eq!(secret_in(&line), kind, "{line}");
        }
    }

    #[test]
    fn only_what_is_added_counts() {
        let key = format!("-----BEGIN {}-----", "PRIVATE KEY");
        let patch = |path: &str, mark: char| {
            format!("diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n@@ -1 +1,2 @@\n x\n{mark}{key}\n")
        };
        assert!(matches!(
            check(patch("a.pem", '+').as_bytes()),
            Err(GitError::Secret { file, .. }) if file == "a.pem"
        ));
        assert!(matches!(
            check(patch(".env", '+').as_bytes()),
            Err(GitError::EnvironmentFile(_))
        ));
        let removed = patch("a.pem", '-')
            .replace("+1,2 @@", "+1 @@")
            .replace("-1 ", "-1,2 ");
        assert!(check(removed.as_bytes()).is_ok());
        let deleted = "diff --git a/.env b/.env\ndeleted file mode 100644\n--- a/.env\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n";
        assert!(check(deleted.as_bytes()).is_ok());
    }
}
