use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

/// Something a project is made with whose releases are supported for a time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Version {
    /// As endoflife.date names it.
    pub product: String,
    /// As people name it.
    pub name: String,
    /// The one installed, without a `v`.
    pub version: String,
    /// The file that says so.
    pub from: String,
}

/// What the files of a project say. No value of the `.env` is in here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Project {
    /// Nothing when there is no `.env.example` to compare with.
    pub env: Option<EnvComparison>,
    /// PHP is not here: which one runs a site is known to the daemon.
    pub versions: Vec<Version>,
    /// Whether there is a `composer.json`.
    pub composer: bool,
    /// `package-lock.json`, `yarn.lock`… Several are a problem of their own.
    pub lockfiles: Vec<String>,
}

/// A `.env` next to its example, by name only: the values stay here.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct EnvComparison {
    /// There is an example and no `.env`.
    pub absent: bool,
    /// In the example, and not here.
    pub missing: Vec<String>,
    /// Here, and not in the example: whoever clones the project does not know.
    pub unlisted: Vec<String>,
    /// Empty here, with a value in the example.
    pub empty: Vec<String>,
    /// Written more than once: the last one counts in some readers, the first
    /// in others.
    pub repeated: Vec<String>,
    /// A secret with a value in the example, which goes to the repository.
    pub exposed: Vec<String>,
}

/// The names of a `.env` in order, each with whether it has a value.
fn names(text: &str) -> Vec<(String, bool)> {
    let mut out = Vec::new();
    let mut open: Option<char> = None;
    for line in text.lines() {
        if let Some(quote) = open {
            if line.trim_end().ends_with(quote) {
                open = None;
            }
            continue;
        }
        let line = line.trim();
        let line = line.strip_prefix("export ").unwrap_or(line);
        if line.starts_with('#') {
            continue;
        }
        let Some((name, value)) = line.split_once('=') else {
            continue;
        };
        let name = name.trim();
        if name.is_empty()
            || !name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.')
        {
            continue;
        }
        let value = value.trim();
        if let Some(quote) = value.chars().next().filter(|c| matches!(c, '"' | '\'')) {
            // A value between quotes can go on for more lines.
            if !value.chars().skip(1).any(|c| c == quote) {
                open = Some(quote);
            }
        }
        let bare = value.split(" #").next().unwrap_or_default().trim();
        let has = !matches!(bare, "" | "\"\"" | "''" | "null") && !bare.starts_with('#');
        out.push((name.to_owned(), has));
    }
    out
}

/// Whether a name is one that holds a secret.
fn is_secret(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    name == "APP_KEY"
        || ["PASSWORD", "SECRET", "TOKEN", "PRIVATE_KEY", "API_KEY"]
            .iter()
            .any(|word| name.ends_with(word))
}

/// Compares a `.env` with its example. `None` for a `.env` that is not there.
pub fn compare_env(env: Option<&str>, example: &str) -> EnvComparison {
    let listed = names(example);
    let exposed = listed
        .iter()
        .filter(|(name, has)| *has && is_secret(name))
        .map(|(name, _)| name.clone())
        .collect();
    let Some(env) = env else {
        return EnvComparison {
            absent: true,
            exposed,
            ..EnvComparison::default()
        };
    };
    let here = names(env);
    let in_example: BTreeMap<&str, bool> = listed.iter().map(|(n, h)| (n.as_str(), *h)).collect();
    let in_env: BTreeMap<&str, bool> = here.iter().map(|(n, h)| (n.as_str(), *h)).collect();
    let once = |names: &mut Vec<String>| {
        let mut seen = std::collections::BTreeSet::new();
        names.retain(|n| seen.insert(n.clone()));
    };
    let mut missing: Vec<String> = listed
        .iter()
        .filter(|(name, _)| !in_env.contains_key(name.as_str()))
        .map(|(name, _)| name.clone())
        .collect();
    let mut unlisted: Vec<String> = here
        .iter()
        .filter(|(name, _)| !in_example.contains_key(name.as_str()))
        .map(|(name, _)| name.clone())
        .collect();
    let mut empty: Vec<String> = here
        .iter()
        .filter(|(name, has)| !has && in_example.get(name.as_str()) == Some(&true))
        .map(|(name, _)| name.clone())
        .collect();
    let mut repeated: Vec<String> = here
        .iter()
        .filter(|(name, _)| here.iter().filter(|(other, _)| other == name).count() > 1)
        .map(|(name, _)| name.clone())
        .collect();
    for names in [&mut missing, &mut unlisted, &mut empty, &mut repeated] {
        once(names);
    }
    EnvComparison {
        absent: false,
        missing,
        unlisted,
        empty,
        repeated,
        exposed,
    }
}

/// The packages whose releases have a date they are supported until.
const DATED: [(&str, &str, &str); 11] = [
    ("laravel/framework", "laravel", "Laravel"),
    ("symfony/framework-bundle", "symfony", "Symfony"),
    ("livewire/livewire", "livewire", "Livewire"),
    ("cakephp/cakephp", "cakephp", "CakePHP"),
    ("drupal/core", "drupal", "Drupal"),
    ("craftcms/cms", "craft-cms", "Craft CMS"),
    ("statamic/cms", "statamic", "Statamic"),
    ("shopware/core", "shopware", "Shopware"),
    ("typo3/cms-core", "typo3", "TYPO3"),
    ("magento/product-community-edition", "magento", "Magento"),
    ("roots/wordpress", "wordpress", "WordPress"),
];

const DATED_IN_NODE: [(&str, &str, &str); 9] = [
    ("vue", "vue", "Vue"),
    ("react", "react", "React"),
    ("nuxt", "nuxt", "Nuxt"),
    ("next", "nextjs", "Next.js"),
    ("svelte", "svelte", "Svelte"),
    ("@angular/core", "angular", "Angular"),
    ("tailwindcss", "tailwind-css", "Tailwind CSS"),
    ("bootstrap", "bootstrap", "Bootstrap"),
    ("jquery", "jquery", "jQuery"),
];

const LOCKFILES: [&str; 5] = [
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lock",
    "bun.lockb",
];

fn dated(product: &str, name: &str, version: &str, from: &str) -> Version {
    Version {
        product: product.to_owned(),
        name: name.to_owned(),
        version: version.trim_start_matches('v').to_owned(),
        from: from.to_owned(),
    }
}

fn from_composer(lock: &Value) -> Vec<Version> {
    let packages = || {
        ["packages", "packages-dev"]
            .iter()
            .filter_map(|list| lock.get(list)?.as_array())
            .flatten()
    };
    DATED
        .iter()
        .filter_map(|(package, product, name)| {
            let found = packages().find(|p| p.get("name").and_then(Value::as_str) == Some(package));
            let version = found?.get("version")?.as_str()?;
            Some(dated(product, name, version, "composer.lock"))
        })
        .collect()
}

/// Only what the project asks for itself: a library may bring its own copy of
/// jQuery without the project using it.
fn from_node(lock: &Value) -> Vec<Version> {
    let packages = lock.get("packages");
    let asked = |package: &str| {
        let root = packages.and_then(|p| p.get("")).or(Some(lock));
        ["dependencies", "devDependencies"]
            .iter()
            .any(|list| root.and_then(|r| r.get(list)?.get(package)).is_some())
    };
    DATED_IN_NODE
        .iter()
        .filter(|(package, _, _)| asked(package))
        .filter_map(|(package, product, name)| {
            let version = packages
                .and_then(|p| p.get(format!("node_modules/{package}")))?
                .get("version")?
                .as_str()?;
            Some(dated(product, name, version, "package-lock.json"))
        })
        .collect()
}

/// `$wp_version = '6.8.1';`
fn from_wordpress(text: &str) -> Option<Version> {
    let line = text
        .lines()
        .find(|l| l.trim_start().starts_with("$wp_version"))?;
    let version = line.split(['\'', '"']).nth(1)?;
    Some(dated(
        "wordpress",
        "WordPress",
        version,
        "wp-includes/version.php",
    ))
}

/// Reads the files of the project in `root`. May block.
pub fn look_at(root: &Path) -> Project {
    let read = |file: &str| std::fs::read_to_string(root.join(file)).ok();
    let json = |file: &str| read(file).and_then(|text| serde_json::from_str::<Value>(&text).ok());
    let mut versions = json("composer.lock").map_or_else(Vec::new, |lock| from_composer(&lock));
    if let Some(wordpress) = read("wp-includes/version.php").and_then(|t| from_wordpress(&t)) {
        versions.push(wordpress);
    }
    versions.extend(json("package-lock.json").map_or_else(Vec::new, |lock| from_node(&lock)));
    Project {
        env: read(".env.example").map(|example| compare_env(read(".env").as_deref(), &example)),
        versions,
        composer: root.join("composer.json").is_file(),
        lockfiles: LOCKFILES
            .iter()
            .filter(|file| root.join(file).is_file())
            .map(|file| (*file).to_owned())
            .collect(),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn compares_by_name_and_keeps_the_values() {
        let example = "APP_NAME=Laravel\nAPP_KEY=\nDB_PASSWORD=\nMAIL_HOST=127.0.0.1\nQUEUE=sync\nSTRIPE_SECRET=sk_live_x\n";
        let env = "# mine\nAPP_NAME=\"My shop\"\nAPP_KEY=base64:abc\nMAIL_HOST=\nexport EXTRA=1\nAPP_NAME=twice\nQUEUE= # later\n";
        let found = compare_env(Some(env), example);
        assert_eq!(found.missing, ["DB_PASSWORD", "STRIPE_SECRET"]);
        assert_eq!(found.unlisted, ["EXTRA"]);
        assert_eq!(found.empty, ["MAIL_HOST", "QUEUE"]);
        assert_eq!(found.repeated, ["APP_NAME"]);
        assert_eq!(found.exposed, ["STRIPE_SECRET"]);
        let told = serde_json::to_string(&found).unwrap();
        assert!(!told.contains("My shop") && !told.contains("sk_live_x") && !told.contains("abc"));
    }

    #[test]
    fn a_project_just_cloned_has_no_env() {
        let found = compare_env(None, "APP_KEY=\n");
        assert!(found.absent && found.missing.is_empty() && found.exposed.is_empty());
    }

    #[test]
    fn a_key_over_many_lines_is_one_value() {
        let env = "KEY=\"-----BEGIN\nA=b\nEND-----\"\nNEXT=1\n";
        let read: Vec<String> = names(env).into_iter().map(|(n, _)| n).collect();
        assert_eq!(read, ["KEY", "NEXT"]);
    }

    #[test]
    fn finds_what_the_project_is_made_with() {
        let dir = tempfile::tempdir().unwrap();
        let write = |file: &str, text: &str| std::fs::write(dir.path().join(file), text).unwrap();
        write("composer.json", "{}");
        write(
            "composer.lock",
            r#"{"packages":[{"name":"laravel/framework","version":"v12.4.1"},{"name":"monolog/monolog","version":"3.0.0"}],"packages-dev":[{"name":"livewire/livewire","version":"v3.5.0"}]}"#,
        );
        write(
            "package-lock.json",
            r#"{"packages":{"":{"dependencies":{"vue":"^3"}},"node_modules/vue":{"version":"3.5.13"},"node_modules/jquery":{"version":"3.7.1"}}}"#,
        );
        write("yarn.lock", "");
        let found = look_at(dir.path());
        let versions: Vec<(&str, &str)> = found
            .versions
            .iter()
            .map(|v| (v.product.as_str(), v.version.as_str()))
            .collect();
        assert_eq!(
            versions,
            [
                ("laravel", "12.4.1"),
                ("livewire", "3.5.0"),
                ("vue", "3.5.13")
            ]
        );
        assert!(found.composer && found.env.is_none());
        assert_eq!(found.lockfiles, ["package-lock.json", "yarn.lock"]);

        std::fs::create_dir(dir.path().join("wp-includes")).unwrap();
        write("wp-includes/version.php", "<?php\n$wp_version = '6.8.1';\n");
        assert!(look_at(dir.path())
            .versions
            .iter()
            .any(|v| v.product == "wordpress" && v.version == "6.8.1"));
    }
}
