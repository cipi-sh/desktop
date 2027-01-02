//! Where Composer would load a class from.

use std::collections::HashMap;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

/// `'App\\' => array($baseDir . '/app')`, as Composer writes it.
static ENTRY: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?m)^\s*'((?:[^'\\]|\\.)+)'\s*=>\s*(.+?),?\s*$").ok());
static PATH: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"\$(vendorDir|baseDir)\s*\.\s*'([^']*)'").ok());

/// What Composer knows of a site.
#[derive(Debug, Default)]
pub struct Composer {
    /// The beginning of a name and its folder, the longest first.
    spaces: Vec<(String, String)>,
    /// The same, as they are written.
    written: Vec<(String, String)>,
    classes: HashMap<String, String>,
    /// The files that are always loaded: helpers.
    pub files: Vec<String>,
}

impl Composer {
    /// Reads what is in `vendor/composer`, and what `composer.json` says of
    /// the site itself.
    pub fn read(root: &Path) -> Self {
        let mut out = Self::default();
        let text = |name: &str| std::fs::read_to_string(root.join(name)).unwrap_or_default();
        for (space, folder) in entries(&text("vendor/composer/autoload_psr4.php")) {
            out.written.push((space.clone(), folder.clone()));
            out.spaces.push((space.to_lowercase(), folder));
        }
        for (class, file) in entries(&text("vendor/composer/autoload_classmap.php")) {
            out.classes.insert(class.to_lowercase(), file);
        }
        out.files = entries(&text("vendor/composer/autoload_files.php"))
            .into_iter()
            .map(|(_, file)| file)
            .collect();
        for (space, folder) in own(&text("composer.json")) {
            out.written.push((space.clone(), folder.clone()));
            let space = space.to_lowercase();
            if !out.spaces.iter().any(|(s, f)| *s == space && *f == folder) {
                out.spaces.push((space, folder));
            }
        }
        out.spaces
            .sort_by_key(|(space, _)| std::cmp::Reverse(space.len()));
        out
    }

    /// The files a class may be in, the likeliest first.
    pub fn places(&self, full: &str) -> Vec<String> {
        let low = full.to_lowercase();
        let mut out: Vec<String> = self.classes.get(&low).cloned().into_iter().collect();
        for (space, folder) in &self.spaces {
            if low.starts_with(space.as_str()) {
                let rest = full.get(space.len()..).unwrap_or_default();
                out.push(joined(folder, &format!("{}.php", rest.replace('\\', "/"))));
            }
        }
        out
    }

    /// The classes of the packages, by the files they are in: nothing of them
    /// is read.
    pub fn packages(&self, root: &Path) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for (space, folder) in self
            .written
            .iter()
            .filter(|(_, f)| f.starts_with("vendor/"))
        {
            let top = root.join(folder);
            let walk = ignore::WalkBuilder::new(&top)
                .standard_filters(false)
                .max_depth(Some(9))
                .filter_entry(|e| {
                    let name = e.file_name().to_string_lossy();
                    e.depth() == 0
                        || !matches!(
                            name.as_ref(),
                            "vendor"
                                | "tests"
                                | "Tests"
                                | "test"
                                | "node_modules"
                                | "resources"
                                | ".git"
                        )
                })
                .build();
            for file in walk
                .flatten()
                .filter(|e| e.file_type().is_some_and(|t| t.is_file()))
            {
                let Ok(path) = file.path().strip_prefix(&top) else {
                    continue;
                };
                let path = path.to_string_lossy().replace('\\', "/");
                let Some(bare) = path.strip_suffix(".php") else {
                    continue;
                };
                // What begins with a small letter is not a class.
                let class = bare.rsplit('/').next().unwrap_or(bare);
                if class.starts_with(|c: char| c.is_uppercase()) && !class.contains(['.', '-']) {
                    out.push(format!("{space}{}", bare.replace('/', "\\")));
                }
                if out.len() > 80_000 {
                    return out;
                }
            }
        }
        out.sort();
        out.dedup();
        out
    }

    /// The name a class in a file has to have, when a rule says it.
    pub fn name_of(&self, path: &str) -> Option<String> {
        let bare = path.strip_suffix(".php")?;
        let (space, folder) = self
            .spaces
            .iter()
            .filter(|(_, f)| !f.starts_with("vendor/"))
            .filter(|(_, f)| f.is_empty() || bare.starts_with(&format!("{f}/")))
            .max_by_key(|(_, f)| f.len())?;
        let rest = bare.get(
            if folder.is_empty() {
                0
            } else {
                folder.len() + 1
            }..,
        )?;
        let real = self
            .written
            .iter()
            .find(|(s, f)| s.to_lowercase() == *space && f == folder)?;
        Some(format!("{}{}", real.0, rest.replace('/', "\\")))
    }

    /// The file a class of the site has to be in.
    pub fn path_of(&self, full: &str) -> Option<String> {
        let (space, folder) = self
            .written
            .iter()
            .filter(|(s, f)| !f.starts_with("vendor/") && full.starts_with(s.as_str()))
            .max_by_key(|(s, _)| s.len())?;
        Some(joined(
            folder,
            &format!("{}.php", full.get(space.len()..)?.replace('\\', "/")),
        ))
    }
}

fn joined(folder: &str, rest: &str) -> String {
    if folder.is_empty() {
        rest.to_owned()
    } else {
        format!("{folder}/{rest}")
    }
}

fn entries(text: &str) -> Vec<(String, String)> {
    let (Some(entry), Some(path)) = (ENTRY.as_ref(), PATH.as_ref()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for found in entry.captures_iter(text) {
        let (Some(name), Some(rest)) = (found.get(1), found.get(2)) else {
            continue;
        };
        for place in path.captures_iter(rest.as_str()) {
            let (Some(from), Some(rest)) = (place.get(1), place.get(2)) else {
                continue;
            };
            let rest = rest.as_str().trim_matches('/');
            let folder = if from.as_str() == "vendorDir" {
                joined("vendor", rest)
            } else {
                rest.to_owned()
            };
            out.push((name.as_str().replace("\\\\", "\\"), folder));
        }
    }
    out
}

/// What `composer.json` says of the classes of the site.
fn own(text: &str) -> Vec<(String, String)> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for part in ["autoload", "autoload-dev"] {
        let Some(spaces) = json
            .get(part)
            .and_then(|a| a.get("psr-4"))
            .and_then(|s| s.as_object())
        else {
            continue;
        };
        for (space, folders) in spaces {
            let many = folders
                .as_array()
                .cloned()
                .unwrap_or_else(|| vec![folders.clone()]);
            for folder in many.iter().filter_map(|f| f.as_str()) {
                let folder = folder.trim_start_matches("./").trim_matches('/');
                out.push((space.clone(), folder.to_owned()));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn finds_where_a_class_is() {
        let site = tempfile::tempdir().unwrap();
        let composer = site.path().join("vendor/composer");
        std::fs::create_dir_all(&composer).unwrap();
        std::fs::write(composer.join("autoload_psr4.php"), "<?php\nreturn array(
    'Illuminate\\\\Support\\\\' => array($vendorDir . '/laravel/framework/src/Illuminate/Macroable', $vendorDir . '/laravel/framework/src/Illuminate/Collections'),
    'Illuminate\\\\' => array($vendorDir . '/laravel/framework/src/Illuminate'),
    'App\\\\' => array($baseDir . '/app'),
);").unwrap();
        std::fs::write(composer.join("autoload_classmap.php"), "<?php\nreturn array(\n    'Mockery' => $vendorDir . '/mockery/mockery/library/Mockery.php',\n);").unwrap();
        std::fs::write(
            composer.join("autoload_files.php"),
            "<?php\nreturn array(\n    '0e6d' => $vendorDir . '/x/helpers.php',\n);",
        )
        .unwrap();
        std::fs::write(
            site.path().join("composer.json"),
            r#"{"autoload":{"psr-4":{"App\\":"app/","Old\\":["lib/", "more"]}}}"#,
        )
        .unwrap();
        let composer = Composer::read(site.path());
        assert_eq!(
            composer.places("App\\Models\\User"),
            ["app/Models/User.php"]
        );
        assert_eq!(composer.places("Old\\A"), ["lib/A.php", "more/A.php"]);
        assert_eq!(
            composer.places("mockery"),
            ["vendor/mockery/mockery/library/Mockery.php"]
        );
        assert!(composer.places("Illuminate\\Support\\Collection").contains(
            &"vendor/laravel/framework/src/Illuminate/Collections/Collection.php".to_owned()
        ));
        assert_eq!(composer.files, ["vendor/x/helpers.php"]);
        assert_eq!(
            composer.name_of("app/Models/Order.php").as_deref(),
            Some("App\\Models\\Order")
        );
    }
}
