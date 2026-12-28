//! What to run to change a package.

use serde_json::{Map, Value};

use crate::catalogue::{Kind, Package, Step, When, WP_PLUGIN, WP_ZIP};
use crate::project::Project;

/// What a person asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    /// Put it in.
    Install,
    /// Move it to the latest version its constraint allows.
    Update,
    /// Take it out.
    Remove,
}

/// One program to run in the project's folder, or one file to change.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Run {
    /// Composer, with these arguments.
    Composer(Vec<String>),
    /// `artisan`, or `bin/console` for Symfony, with these arguments, when the
    /// condition holds at that moment.
    Console(Vec<String>, When),
    /// WP-CLI, with these arguments.
    Wp(Vec<String>),
    /// Set these files aside, those that are there, under another name. They go
    /// back when a later step fails.
    SetAside(&'static [&'static str]),
    /// Give the files set aside when the package was removed their name again.
    BringBack(&'static [&'static str]),
    /// Name this package in `boost.json`, when there is one.
    TellBoost(&'static str),
}

/// The steps that make `change` to `package` in `project`, in order.
#[must_use]
pub fn plan(project: &Project, package: &'static Package, change: Change) -> Vec<Run> {
    if package.kind == Kind::WordPress && !project.composed_wordpress() {
        return match change {
            // The plugin is not in the directory of WordPress: an update is the
            // latest release over the one that is there.
            Change::Install => vec![wp(&["plugin", "install", WP_ZIP, "--activate"])],
            Change::Update => vec![wp(&["plugin", "install", WP_ZIP, "--force"])],
            Change::Remove => vec![wp(&["plugin", "uninstall", WP_PLUGIN, "--deactivate"])],
        };
    }
    match change {
        Change::Install => {
            let mut runs = Vec::new();
            let mut wanted = package.composer.to_owned();
            if let Some((repository, version)) = package.from {
                runs.push(composer(&[
                    "config",
                    &format!("repositories.{}", package.id),
                    "vcs",
                    repository,
                ]));
                wanted = format!("{wanted}:{version}");
            }
            let mut args = vec!["require", wanted.as_str()];
            if package.dev {
                args.push("--dev");
            }
            if package.moves_others {
                args.push("--with-all-dependencies");
            }
            runs.push(composer(&args));
            if !package.ties.is_empty() {
                runs.push(Run::BringBack(package.ties));
            }
            runs.extend(package.setup.iter().map(|s| after(package, *s)));
            runs
        }
        Change::Update => {
            let mut runs = vec![composer(&[
                "update",
                package.composer,
                "--with-dependencies",
            ])];
            runs.extend(package.refresh.iter().map(|s| after(package, *s)));
            runs
        }
        Change::Remove => {
            let mut args = vec!["remove", package.composer];
            if package.dev {
                args.push("--dev");
            }
            let mut runs = Vec::new();
            if !package.ties.is_empty() {
                runs.push(Run::SetAside(package.ties));
            }
            runs.push(composer(&args));
            if package.from.is_some() {
                runs.push(composer(&[
                    "config",
                    "--unset",
                    &format!("repositories.{}", package.id),
                ]));
            }
            runs
        }
    }
}

fn after(package: &'static Package, step: Step) -> Run {
    match step {
        Step::Console(args, when) => Run::Console(console(args), when),
        Step::TellBoost => Run::TellBoost(package.composer),
    }
}

/// Every argument list says that nobody is there to answer.
fn console(args: &[&str]) -> Vec<String> {
    owned(args, &["--no-interaction", "--no-ansi"])
}

fn composer(args: &[&str]) -> Run {
    let quiet: &[&str] = if args.first() == Some(&"config") {
        &["--no-interaction", "--no-ansi"]
    } else {
        &["--no-interaction", "--no-ansi", "--no-progress"]
    };
    Run::Composer(owned(args, quiet))
}

fn wp(args: &[&str]) -> Run {
    Run::Wp(owned(args, &["--no-color"]))
}

fn owned(args: &[&str], more: &[&str]) -> Vec<String> {
    args.iter().chain(more).map(|a| (*a).to_owned()).collect()
}

/// The text of `boost.json` with `package` among those that give skills to the
/// agents. `None` when it is there already, or the file is not one to change.
#[must_use]
pub fn with_boost_package(text: &str, package: &str) -> Option<String> {
    let mut json: Map<String, Value> = serde_json::from_str(text).ok()?;
    let packages = json
        .entry("packages")
        .or_insert_with(|| Value::Array(Vec::new()))
        .as_array_mut()?;
    if packages.iter().any(|p| p.as_str() == Some(package)) {
        return None;
    }
    packages.push(Value::String(package.to_owned()));
    // Boost writes it with four spaces.
    let mut out = Vec::new();
    let format = serde_json::ser::PrettyFormatter::with_indent(b"    ");
    let mut writer = serde_json::Serializer::with_formatter(&mut out, format);
    serde::Serialize::serialize(&json, &mut writer).ok()?;
    out.push(b'\n');
    String::from_utf8(out).ok()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::catalogue::{package, PACKAGES};
    use crate::project::Facts;

    fn laravel() -> Project {
        Project::read(&Facts {
            composer_json: Some("{}".into()),
            artisan: true,
            ..Facts::default()
        })
    }

    fn lines(project: &Project, id: &str, change: Change) -> Vec<String> {
        plan(project, package(id).unwrap(), change)
            .iter()
            .map(|run| match run {
                Run::Composer(args) => format!("composer {}", args.join(" ")),
                Run::Console(args, when) => format!("console {} {when:?}", args.join(" ")),
                Run::Wp(args) => format!("wp {}", args.join(" ")),
                Run::TellBoost(name) => format!("boost {name}"),
                Run::SetAside(files) => format!("aside {}", files.join(" ")),
                Run::BringBack(files) => format!("back {}", files.join(" ")),
            })
            .collect()
    }

    #[test]
    fn larapilot_goes_in_with_the_skills_of_its_agents() {
        assert_eq!(
            lines(&laravel(), "larapilot", Change::Install),
            [
                "composer require andreapollastri/larapilot --dev --no-interaction --no-ansi --no-progress",
                "console larapilot:install --no-interaction --no-ansi Missing(\".larapilot/config.yaml\")",
                "console boost:install --no-interaction --no-ansi Missing(\"boost.json\")",
                "boost andreapollastri/larapilot",
                "console larapilot:update --no-interaction --no-ansi Always",
            ]
        );
    }

    #[test]
    fn a_package_outside_packagist_brings_its_repository_and_takes_it_away() {
        assert_eq!(
            lines(&laravel(), "checkin-client", Change::Install)[..2],
            [
                "composer config repositories.checkin-client vcs https://github.com/andreapollastri/checkin-client --no-interaction --no-ansi",
                "composer require andreapollastri/checkin-client:dev-main --no-interaction --no-ansi --no-progress",
            ]
        );
        assert_eq!(
            lines(&laravel(), "checkin-client", Change::Remove),
            [
                "composer remove andreapollastri/checkin-client --no-interaction --no-ansi --no-progress",
                "composer config --unset repositories.checkin-client --no-interaction --no-ansi",
            ]
        );
    }

    #[test]
    fn a_symfony_app_starts_again_after_partitura() {
        let symfony = Project::read(&Facts {
            composer_json: Some(r#"{"require":{"symfony/framework-bundle":"*"}}"#.into()),
            console: true,
            ..Facts::default()
        });
        assert_eq!(
            lines(&symfony, "partitura", Change::Install)
                .get(1)
                .unwrap(),
            "back config/routes/partitura.yaml config/packages/partitura.yaml"
        );
        assert_eq!(
            lines(&symfony, "partitura", Change::Remove),
            [
                "aside config/routes/partitura.yaml config/packages/partitura.yaml",
                "composer remove andreapollastri/partitura --dev --no-interaction --no-ansi --no-progress",
            ]
        );
    }

    #[test]
    fn wordpress_takes_a_plugin_and_bedrock_a_package() {
        let classic = Project::read(&Facts {
            wordpress: true,
            ..Facts::default()
        });
        assert_eq!(
            lines(&classic, "cache-wp", Change::Install),
            ["wp plugin install https://github.com/cipi-sh/cache-wp/releases/latest/download/cipi-cache.zip --activate --no-color"]
        );
        let bedrock = Project::read(&Facts {
            composer_json: Some(r#"{"require":{"roots/wordpress":"*"}}"#.into()),
            wordpress: true,
            ..Facts::default()
        });
        assert!(lines(&bedrock, "cache-wp", Change::Install)[0]
            .starts_with("composer require cipi/cache-wp"));
    }

    #[test]
    fn every_change_of_every_package_is_something_to_run_without_questions() {
        for one in PACKAGES {
            for change in [Change::Install, Change::Update, Change::Remove] {
                let runs = plan(&laravel(), one, change);
                assert!(!runs.is_empty(), "{} {change:?}", one.id);
                for run in runs {
                    if let Run::Composer(args) | Run::Console(args, _) = run {
                        assert!(args.contains(&"--no-interaction".to_owned()), "{args:?}");
                    }
                }
            }
        }
    }

    #[test]
    fn boost_is_told_once_and_the_rest_of_its_file_stays() {
        let told =
            with_boost_package("{\"agents\":[\"claude_code\"],\"mcp\":true}", "a/b").unwrap();
        let json: Value = serde_json::from_str(&told).unwrap();
        assert_eq!(json["packages"], serde_json::json!(["a/b"]));
        assert_eq!(json["agents"], serde_json::json!(["claude_code"]));
        assert!(told.ends_with("}\n"));
        assert_eq!(with_boost_package(&told, "a/b"), None);
        assert_eq!(with_boost_package("[]", "a/b"), None);
        assert_eq!(with_boost_package("{\"packages\":\"no\"}", "a/b"), None);
    }
}
