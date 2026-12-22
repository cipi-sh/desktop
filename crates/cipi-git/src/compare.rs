use serde::Serialize;

use crate::{Commit, CommitFile};

/// What separates two commits, and what of it a deploy cares about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Compare {
    /// The commits that would go live, newest first.
    pub commits: Vec<Commit>,
    /// There are more of them.
    pub more: bool,
    /// Commits that are live and would not be any more.
    pub lost: u32,
    /// The files that change.
    pub files: Vec<CommitFile>,
    /// The migrations among them, by name.
    pub migrations: Vec<String>,
    /// The lock files among them: the deploy installs packages.
    pub lockfiles: Vec<String>,
    /// `cipi.yml`, or the one of an environment, changes: with it, how the app
    /// is deployed.
    pub cipi_yml: bool,
    /// `.env.example` changes: the app may need new variables.
    pub env_example: bool,
}

const LOCKFILES: &[&str] = &[
    "composer.lock",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lock",
    "bun.lockb",
];

/// `cipi.yml` or `cipi-staging.yml`, at the top of the repository.
fn is_cipi_yml(path: &str) -> bool {
    path.strip_prefix("cipi")
        .and_then(|rest| rest.strip_suffix(".yml"))
        .is_some_and(|env| env.is_empty() || (env.starts_with('-') && !env.contains('/')))
}

impl Compare {
    /// Reads what matters to a deploy out of the changed files.
    pub(crate) fn new(commits: Vec<Commit>, more: bool, lost: u32, files: Vec<CommitFile>) -> Self {
        let name = |f: &CommitFile| f.path.rsplit('/').next().unwrap_or_default().to_owned();
        let migrations = files
            .iter()
            .filter(|f| f.path.contains("database/migrations/"))
            .map(|f| name(f).trim_end_matches(".php").to_owned())
            .collect();
        let lockfiles = files
            .iter()
            .filter(|f| LOCKFILES.contains(&name(f).as_str()))
            .map(|f| f.path.clone())
            .collect();
        Self {
            commits,
            more,
            lost,
            migrations,
            lockfiles,
            cipi_yml: files.iter().any(|f| is_cipi_yml(&f.path)),
            env_example: files.iter().any(|f| f.path == ".env.example"),
            files,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Change;

    #[test]
    fn what_a_deploy_cares_about_is_found_among_the_files() {
        let files = [
            "app/Cart.php",
            "database/migrations/2026_01_02_000000_create_carts.php",
            "composer.lock",
            "admin/package-lock.json",
            "cipi.yml",
        ]
        .map(|path| CommitFile {
            path: path.to_owned(),
            from: None,
            change: Change::Modified,
            added: 1,
            removed: 0,
            binary: false,
        });
        let compare = Compare::new(Vec::new(), false, 0, files.to_vec());
        assert_eq!(compare.migrations, ["2026_01_02_000000_create_carts"]);
        assert_eq!(
            compare.lockfiles,
            ["composer.lock", "admin/package-lock.json"]
        );
        assert!(compare.cipi_yml && !compare.env_example);
        assert!(is_cipi_yml("cipi-staging.yml"));
        assert!(!is_cipi_yml("docs/cipi.yml") && !is_cipi_yml("cipi-x/a.yml"));
    }
}
