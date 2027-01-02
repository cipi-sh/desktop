//! What a site is made with, and where it writes its log.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::Serialize;

use crate::logs::Source;

/// What a site is made with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum App {
    /// Laravel, and what is built on it.
    Laravel,
    /// Symfony.
    Symfony,
    /// `WordPress`, Bedrock included.
    Wordpress,
    /// `CodeIgniter` 4.
    Codeigniter,
    /// `CakePHP`.
    Cakephp,
    /// Drupal.
    Drupal,
    /// PHP, without one of the above.
    Php,
    /// A project of Node, Bun or Deno.
    Node,
    /// Go.
    Go,
    /// Rust.
    Rust,
    /// Python.
    Python,
    /// Ruby.
    Ruby,
    /// None of these.
    Other,
}

/// Files of a folder shown at most: an application that writes one a day has
/// hundreds.
const FILES: usize = 12;

impl App {
    /// Looks at the folder of a site.
    #[must_use]
    pub fn of(root: &Path) -> Self {
        let has = |file: &str| root.join(file).exists();
        let any = |files: &[&str]| files.iter().any(|f| has(f));
        if has("artisan") {
            Self::Laravel
        } else if any(&["config/bundles.php", "symfony.lock"]) {
            Self::Symfony
        } else if any(&[
            "wp-config.php",
            "wp-includes",
            "wp-load.php",
            "web/wp-config.php",
        ]) {
            Self::Wordpress
        } else if has("spark") {
            Self::Codeigniter
        } else if any(&["bin/cake", "bin/cake.php"]) {
            Self::Cakephp
        } else if any(&["core/lib/Drupal.php", "web/core/lib/Drupal.php"]) {
            Self::Drupal
        } else if any(&["composer.json", "index.php", "public/index.php"]) {
            Self::Php
        } else if has("package.json") {
            Self::Node
        } else if has("go.mod") {
            Self::Go
        } else if has("Cargo.toml") {
            Self::Rust
        } else if any(&["manage.py", "pyproject.toml", "requirements.txt"]) {
            Self::Python
        } else if has("Gemfile") {
            Self::Ruby
        } else {
            Self::Other
        }
    }

    /// The folders it writes its log in, or the file.
    fn places(self) -> &'static [&'static str] {
        match self {
            Self::Laravel => &["storage/logs"],
            Self::Symfony => &["var/log"],
            Self::Wordpress => &[
                "wp-content/debug.log",
                "web/app/debug.log",
                "wp-content/uploads/wc-logs",
            ],
            Self::Codeigniter => &["writable/logs"],
            Self::Cakephp => &["logs"],
            _ => &["logs", "log", "var/log", "storage/logs"],
        }
    }

    /// The logs of the site at `root`, last written first. `beside` are
    /// folders of Cipi with logs of this site, such as its processes'.
    #[must_use]
    pub fn logs(self, root: &Path, beside: &[PathBuf]) -> Vec<Source> {
        let mut out = Vec::new();
        for place in self.places() {
            look(root, &root.join(place), &mut out);
        }
        // Some write where they stand: PHP does, when nothing says otherwise.
        for file in [
            "error_log",
            "php_errors.log",
            "public/error_log",
            "npm-debug.log",
        ] {
            look(root, &root.join(file), &mut out);
        }
        for folder in beside {
            look(folder, folder, &mut out);
        }
        out.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.name.cmp(&b.name)));
        out.dedup_by(|a, b| a.path == b.path);
        out.truncate(FILES);
        out
    }
}

/// The logs PHP writes for every site it serves, in the folder `state` of
/// Cipi: the last ones of each version, as `PHP 8.4`.
#[must_use]
pub fn of_php(state: &Path) -> Vec<Source> {
    let mut found = Vec::new();
    look(state, state, &mut found);
    let mut logs: Vec<Source> = found
        .into_iter()
        .filter_map(|log| {
            let version = log.name.strip_prefix("fpm-")?.split('-').next()?;
            let name = format!("PHP {version}");
            Some(Source { name, ..log })
        })
        .collect();
    logs.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.name.cmp(&b.name)));
    logs.truncate(FILES);
    logs
}

fn look(root: &Path, place: &Path, out: &mut Vec<Source>) {
    let Ok(about) = place.metadata() else {
        return;
    };
    if about.is_file() {
        out.push(source(root, place, &about));
        return;
    }
    let Ok(files) = place.read_dir() else {
        return;
    };
    for file in files.flatten() {
        let path = file.path();
        let name = file.file_name();
        let name = name.to_string_lossy();
        // `.log.1` is a log that was turned over, and the last of them counts.
        if !(name.ends_with(".log") || name.ends_with(".log.1") || name == "error_log") {
            continue;
        }
        if let Some(about) = path.metadata().ok().filter(std::fs::Metadata::is_file) {
            out.push(source(root, &path, &about));
        }
    }
}

fn source(root: &Path, path: &Path, about: &std::fs::Metadata) -> Source {
    let at = about
        .modified()
        .ok()
        .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map_or(0, |at| i64::try_from(at.as_millis()).unwrap_or(0));
    let inside = path
        .strip_prefix(root)
        .ok()
        .filter(|p| p.components().count() > 1);
    Source {
        name: inside
            .unwrap_or_else(|| Path::new(path.file_name().unwrap_or_default()))
            .to_string_lossy()
            .into_owned(),
        path: path.to_owned(),
        bytes: about.len(),
        at,
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    fn site(files: &[&str]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for file in files {
            let at = dir.path().join(file);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, "x\n").unwrap();
        }
        dir
    }

    #[test]
    fn knows_what_a_site_is_made_with() {
        for (files, app) in [
            (
                &["artisan", "composer.json", "package.json"][..],
                App::Laravel,
            ),
            (&["composer.json", "config/bundles.php"], App::Symfony),
            (&["wp-load.php", "index.php"], App::Wordpress),
            (&["index.php"], App::Php),
            (&["package.json"], App::Node),
            (&["go.mod"], App::Go),
            (&["readme.txt"], App::Other),
        ] {
            assert_eq!(App::of(site(files).path()), app, "{files:?}");
        }
    }

    #[test]
    fn finds_the_logs_of_php() {
        let state = site(&["fpm-8.4-31837.log", "fpm-8.4-31837.pid", "daemon.log"]);
        let found = of_php(state.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found.first().unwrap().name, "PHP 8.4");
    }

    #[test]
    fn finds_the_logs_of_each() {
        let laravel = site(&[
            "artisan",
            "storage/logs/laravel.log",
            "storage/logs/.gitignore",
            "storage/logs/worker.log",
            "logs/other.log",
        ]);
        let names = |root: &Path, beside: &[PathBuf]| {
            let mut names: Vec<String> = App::of(root)
                .logs(root, beside)
                .into_iter()
                .map(|s| s.name)
                .collect();
            names.sort();
            names
        };
        assert_eq!(
            names(laravel.path(), &[]),
            ["storage/logs/laravel.log", "storage/logs/worker.log"]
        );
        let node = site(&["package.json"]);
        let cipi = site(&["web.log", "web.log.1", "web.pid"]);
        assert_eq!(
            names(node.path(), &[cipi.path().to_owned()]),
            ["web.log", "web.log.1"]
        );
        let wordpress = site(&["wp-load.php", "wp-content/debug.log"]);
        assert_eq!(names(wordpress.path(), &[]), ["wp-content/debug.log"]);
    }
}
