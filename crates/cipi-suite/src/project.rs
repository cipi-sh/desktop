//! What a site is, and what it has.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::catalogue::{Kind, Package, PACKAGES};

/// What was read in the folder of a site. What could not be read is empty.
#[derive(Debug, Clone, Default)]
pub struct Facts {
    /// The text of `composer.json`.
    pub composer_json: Option<String>,
    /// The text of `composer.lock`.
    pub composer_lock: Option<String>,
    /// Whether there is an `artisan`.
    pub artisan: bool,
    /// Whether there is a `bin/console`.
    pub console: bool,
    /// Whether the site is `WordPress`.
    pub wordpress: bool,
    /// The main file of the cache plugin, when the site has it.
    pub plugin: Option<String>,
}

/// A package a site has.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Installed {
    /// Its version, as Composer locked it, without the `v`.
    pub version: String,
}

/// What a site is, and the packages of the suites it has.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Project {
    kind: Option<Kind>,
    composer: bool,
    /// The versions in `composer.lock`, by lower-case name.
    locked: BTreeMap<String, String>,
    /// What `composer.json` asks for by itself.
    asked: BTreeSet<String>,
    plugin: Option<String>,
}

impl Project {
    /// Reads what was found.
    #[must_use]
    pub fn read(facts: &Facts) -> Self {
        let json = parse(facts.composer_json.as_deref());
        let lock = parse(facts.composer_lock.as_deref());
        let asked: BTreeSet<String> = ["require", "require-dev"]
            .iter()
            .filter_map(|key| json.get(key)?.as_object())
            .flat_map(|names| names.keys().map(|n| n.to_lowercase()))
            .collect();
        let locked = ["packages", "packages-dev"]
            .iter()
            .filter_map(|key| lock.get(key)?.as_array())
            .flatten()
            .filter_map(|p| {
                let version = p.get("version")?.as_str()?;
                Some((
                    p.get("name")?.as_str()?.to_lowercase(),
                    version.strip_prefix('v').unwrap_or(version).to_owned(),
                ))
            })
            .collect();
        let kind = if facts.wordpress {
            Some(Kind::WordPress)
        } else if facts.artisan {
            Some(Kind::Laravel)
        } else if facts.console && asked.iter().any(|n| n == "symfony/framework-bundle") {
            Some(Kind::Symfony)
        } else if facts.composer_json.is_some() {
            Some(Kind::Php)
        } else {
            None
        };
        Self {
            kind,
            composer: facts.composer_json.is_some(),
            locked,
            asked,
            plugin: facts.plugin.as_deref().map(plugin_version),
        }
    }

    /// What the site is; `None` for one no package is for.
    #[must_use]
    pub const fn kind(&self) -> Option<Kind> {
        self.kind
    }

    /// Whether the `WordPress` of the site is itself a Composer project, such as
    /// Bedrock, whose plugins are packages too.
    #[must_use]
    pub fn composed_wordpress(&self) -> bool {
        self.kind == Some(Kind::WordPress)
            && self.composer
            && self
                .asked
                .iter()
                .any(|n| n.starts_with("roots/wordpress") || n == "johnpbloch/wordpress")
    }

    /// Whether `package` is made for this site.
    #[must_use]
    pub fn takes(&self, package: &Package) -> bool {
        match package.kind {
            Kind::Php => self.composer && self.kind != Some(Kind::WordPress),
            kind => self.kind == Some(kind),
        }
    }

    /// The package as the site has it.
    #[must_use]
    pub fn has(&self, package: &Package) -> Option<Installed> {
        if package.kind == Kind::WordPress && !self.composed_wordpress() {
            return self.plugin.clone().map(|version| Installed { version });
        }
        self.locked.get(package.composer).map(|version| Installed {
            version: version.clone(),
        })
    }

    /// Whether the site asks for the package itself. One that only comes with
    /// another, such as the SDK with the agent, cannot be taken out alone.
    #[must_use]
    pub fn asks_for(&self, package: &Package) -> bool {
        if package.kind == Kind::WordPress && !self.composed_wordpress() {
            return self.plugin.is_some();
        }
        self.asked.contains(package.composer)
    }

    /// The packages to show for the site: those it can take, and those it has.
    pub fn packages(&self) -> impl Iterator<Item = &'static Package> + '_ {
        PACKAGES
            .iter()
            .filter(|p| self.takes(p) || self.has(p).is_some())
    }
}

fn parse(text: Option<&str>) -> Value {
    text.and_then(|t| serde_json::from_str(t).ok())
        .unwrap_or(Value::Null)
}

/// The version in the header of a `WordPress` plugin; empty without one.
#[must_use]
pub fn plugin_version(main_file: &str) -> String {
    main_file
        .lines()
        .find_map(|line| {
            let (name, value) = line
                .trim_start_matches([' ', '\t', '*', '/', '#'])
                .split_once(':')?;
            name.trim()
                .eq_ignore_ascii_case("version")
                .then(|| value.trim().to_owned())
        })
        .unwrap_or_default()
}

/// The names in the text of an environment file that have a value. The values
/// go no further.
#[must_use]
pub fn names_set(text: &str) -> BTreeSet<String> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim_start();
            let line = line.strip_prefix("export ").unwrap_or(line);
            let (name, value) = line.split_once('=')?;
            let value = value.trim();
            let empty =
                value.is_empty() || value == "\"\"" || value == "''" || value.starts_with('#');
            let name = name.trim();
            (!empty && !name.is_empty() && !name.starts_with('#')).then(|| name.to_owned())
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::catalogue::package;

    fn laravel(lock: &str) -> Project {
        Project::read(&Facts {
            composer_json: Some(
                r#"{"require":{"laravel/framework":"^13.0","cipi/agent":"^2.1"},"require-dev":{"andreapollastri/larapilot":"^6.2"}}"#.into(),
            ),
            composer_lock: Some(lock.into()),
            artisan: true,
            ..Facts::default()
        })
    }

    #[test]
    fn a_laravel_site_is_offered_what_is_for_laravel_and_for_php() {
        let site = laravel(
            r#"{"packages":[{"name":"cipi/agent","version":"v2.1.1"},{"name":"cipi/sdk","version":"1.26"}],"packages-dev":[{"name":"andreapollastri/larapilot","version":"6.2.1"}]}"#,
        );
        assert_eq!(site.kind(), Some(Kind::Laravel));
        let shown: Vec<_> = site.packages().map(|p| p.id).collect();
        assert_eq!(
            shown,
            [
                "larapilot",
                "checkpoint",
                "cipi-agent",
                "cipi-cache",
                "cipi-sdk",
                "boogle-client",
                "checkin-client"
            ]
        );
        let version = |id| site.has(package(id).unwrap()).map(|i| i.version);
        assert_eq!(version("cipi-agent").as_deref(), Some("2.1.1"));
        assert_eq!(version("larapilot").as_deref(), Some("6.2.1"));
        assert_eq!(version("checkpoint"), None);
        // The SDK is there because something else needs it.
        assert!(version("cipi-sdk").is_some());
        assert!(!site.asks_for(package("cipi-sdk").unwrap()));
        assert!(site.asks_for(package("cipi-agent").unwrap()));
    }

    #[test]
    fn symfony_is_a_console_and_its_bundle() {
        let symfony = |console| {
            Project::read(&Facts {
                composer_json: Some(r#"{"require":{"symfony/framework-bundle":"^8.0"}}"#.into()),
                console,
                ..Facts::default()
            })
        };
        assert_eq!(symfony(true).kind(), Some(Kind::Symfony));
        assert!(symfony(true).packages().any(|p| p.id == "partitura"));
        assert!(!symfony(true).packages().any(|p| p.id == "larapilot"));
        assert_eq!(symfony(false).kind(), Some(Kind::Php));
    }

    #[test]
    fn a_wordpress_site_has_the_plugin_in_its_folder_or_from_composer() {
        let header = "<?php\n/**\n * Plugin Name: Cipi Cache\n * Version: 1.3.0\n */";
        let classic = Project::read(&Facts {
            wordpress: true,
            plugin: Some(header.into()),
            ..Facts::default()
        });
        let plugin = package("cache-wp").unwrap();
        assert_eq!(classic.has(plugin).unwrap().version, "1.3.0");
        assert!(classic.asks_for(plugin));
        assert_eq!(
            classic.packages().map(|p| p.id).collect::<Vec<_>>(),
            ["cache-wp"]
        );

        let bedrock = Project::read(&Facts {
            composer_json: Some(r#"{"require":{"roots/wordpress":"^7.0"}}"#.into()),
            composer_lock: Some(
                r#"{"packages":[{"name":"cipi/cache-wp","version":"1.2.0"}]}"#.into(),
            ),
            wordpress: true,
            ..Facts::default()
        });
        assert!(bedrock.composed_wordpress());
        assert_eq!(bedrock.has(plugin).unwrap().version, "1.2.0");
    }

    #[test]
    fn a_folder_with_nothing_or_with_broken_files_is_offered_nothing() {
        assert_eq!(Project::read(&Facts::default()).packages().count(), 0);
        let broken = Project::read(&Facts {
            composer_json: Some("{".into()),
            composer_lock: Some("nope".into()),
            ..Facts::default()
        });
        assert_eq!(broken.kind(), Some(Kind::Php));
        assert!(broken.packages().all(|p| broken.has(p).is_none()));
    }

    #[test]
    fn an_environment_name_counts_when_it_has_a_value() {
        let names = names_set("BOOGLE_KEY=abc\n# CIPI_TOKEN=x\nEMPTY=\nQUOTED=\"\"\nexport CHECKIN_URL='https://a'\nNOTE= # later\n");
        assert_eq!(
            names.into_iter().collect::<Vec<_>>(),
            ["BOOGLE_KEY", "CHECKIN_URL"]
        );
    }
}
