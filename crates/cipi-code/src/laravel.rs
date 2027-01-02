//! What the texts of Laravel and Symfony stand for.

use std::sync::LazyLock;

use regex::Regex;

use crate::ask::Target;
use crate::file::pascal;
use crate::lang::Family;
use crate::model::{Kind, Text};
use crate::project::Project;

fn file(project: &Project, paths: impl IntoIterator<Item = String>) -> Target {
    let found = paths
        .into_iter()
        .find(|p| project.root.join(p).is_file() && !p.contains(".."));
    Target {
        sure: found.is_some(),
        files: found.into_iter().collect(),
        ..Target::default()
    }
}

/// Where a text leads.
pub fn find(project: &mut Project, text: Text, name: &str) -> Target {
    let path = name.replace('.', "/");
    match text {
        Text::View => {
            // `mail::message` is of a package.
            let bare = path
                .split_once("::")
                .map_or(path.as_str(), |(_, rest)| rest);
            file(
                project,
                [
                    format!("resources/views/{path}.blade.php"),
                    format!("resources/views/{path}.php"),
                    format!(
                        "resources/views/vendor/{}.blade.php",
                        path.replace("::", "/")
                    ),
                    format!("resources/views/{bare}.blade.php"),
                    // Symfony says all of the name.
                    format!("templates/{name}"),
                ],
            )
        }
        Text::Component => {
            let bare = path
                .split_once("::")
                .map_or(path.as_str(), |(_, rest)| rest);
            let last = bare.rsplit('/').next().unwrap_or(bare);
            let class: Vec<String> = bare.split('/').map(pascal).collect();
            let found = project.php(
                &format!("App\\View\\Components\\{}", class.join("\\")),
                Kind::holds,
            );
            if !found.is_empty() {
                return Target {
                    sure: true,
                    places: found,
                    ..Target::default()
                };
            }
            file(
                project,
                [
                    format!("resources/views/components/{bare}.blade.php"),
                    format!("resources/views/components/{bare}/index.blade.php"),
                    format!("resources/views/components/{bare}/{last}.blade.php"),
                    format!("resources/views/{bare}.blade.php"),
                    format!("resources/views/flux/{bare}.blade.php"),
                ],
            )
        }
        Text::Livewire => {
            let class: Vec<String> = path.split('/').map(pascal).collect();
            for space in ["App\\Livewire", "App\\Http\\Livewire"] {
                let found = project.php(&format!("{space}\\{}", class.join("\\")), Kind::holds);
                if !found.is_empty() {
                    return Target {
                        sure: true,
                        places: found,
                        ..Target::default()
                    };
                }
            }
            file(
                project,
                [
                    format!("resources/views/livewire/{path}.blade.php"),
                    format!("resources/views/components/{path}.blade.php"),
                ],
            )
        }
        Text::Page => file(
            project,
            ["vue", "tsx", "jsx", "svelte", "ts", "js"]
                .iter()
                .flat_map(|e| {
                    [
                        format!("resources/js/Pages/{name}.{e}"),
                        format!("resources/js/pages/{name}.{e}"),
                    ]
                }),
        ),
        Text::Config => key(project, "config", name),
        Text::Translation => {
            let found = [
                "lang/en",
                "resources/lang/en",
                "lang/it",
                "resources/lang/it",
            ]
            .iter()
            .map(|folder| key(project, folder, name))
            .find(|t| t.sure);
            found.unwrap_or_default()
        }
        Text::Route => route(project, name),
        Text::Module => Target::default(),
    }
}

/// `app.name` is `'name' =>` in `config/app.php`, at its level.
fn key(project: &Project, folder: &str, name: &str) -> Target {
    let mut parts = name.split('.');
    let Some(first) = parts.next() else {
        return Target::default();
    };
    let path = format!("{folder}/{first}.php");
    let Some(text) = project.text(&path) else {
        return Target::default();
    };
    let mut spot = (0, 0);
    let mut from = 0;
    for part in parts {
        let found = ['\'', '"'].iter().find_map(|q| {
            let quoted = format!("{q}{part}{q}");
            let mut at = from;
            loop {
                let next = at + text.get(at..)?.find(&quoted)?;
                let after = text.get(next + quoted.len()..)?.trim_start();
                if after.starts_with("=>") {
                    return Some(next + 1);
                }
                at = next + 1;
            }
        });
        let Some(found) = found else { break };
        spot = (found, found + part.len());
        from = found;
    }
    Target {
        sure: true,
        spots: vec![(path, spot.0, spot.1)],
        ..Target::default()
    }
}

static NAMED: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r#"(?:->|::|\b)(name|as|prefix|resource|apiResource|resources|singleton|group|#\[Route)\s*\(\s*['"]([^'"]*)['"]"#).ok()
});

/// Where a route gets its name, with the names of the groups around it.
fn route(project: &Project, name: &str) -> Target {
    if let Some(found) = crate::listed::routes(project)
        .into_iter()
        .find(|r| r.name == name)
    {
        return Target {
            sure: true,
            spots: vec![(found.path, found.at.start, found.at.end)],
            ..Target::default()
        };
    }
    let Some(named) = NAMED.as_ref() else {
        return Target::default();
    };
    let mut near: Option<(usize, (String, usize, usize))> = None;
    let mut paths: Vec<String> = project
        .files()
        .filter(|(p, f)| {
            f.ours
                && f.family == Family::Php
                && (p.starts_with("routes/")
                    || p.contains("/routes/")
                    || p.contains("RouteServiceProvider")
                    || p.contains("Controller"))
        })
        .map(|(p, _)| p.to_string())
        .collect();
    paths.sort();
    for path in paths {
        let Some(text) = project.text(&path) else {
            continue;
        };
        for found in named.captures_iter(&text) {
            let (Some(what), Some(value)) = (found.get(1), found.get(2)) else {
                continue;
            };
            let score = match what.as_str() {
                "resource" | "apiResource" | "singleton" => {
                    // `orders` gives `orders.index`, and all the others.
                    let base = value.as_str().replace('/', ".");
                    name.rsplit_once('.')
                        .filter(|(b, _)| *b == base || b.ends_with(&format!(".{base}")))
                        .map(|_| base.len())
                }
                "name" | "as" if !value.as_str().is_empty() && !value.as_str().ends_with('.') => {
                    (name == value.as_str() || name.ends_with(&format!(".{}", value.as_str())))
                        .then(|| value.len() + usize::from(name == value.as_str()) * 1000)
                }
                _ => None,
            };
            if let Some(score) = score.filter(|s| near.as_ref().is_none_or(|(n, _)| s > n)) {
                near = Some((score, (path.clone(), value.start(), value.end())));
            }
        }
        // Symfony names them where they are: `#[Route('/', name: 'home')]`.
        for quote in ['\'', '"'] {
            let wanted = format!("name: {quote}{name}{quote}");
            if let Some(at) = text.find(&wanted) {
                near = Some((2000, (path.clone(), at + 7, at + 7 + name.len())));
            }
        }
    }
    let spots: Vec<_> = near.into_iter().map(|(_, spot)| spot).collect();
    Target {
        sure: !spots.is_empty(),
        spots,
        ..Target::default()
    }
}

/// A column of the table of a model: where the model or a migration says it.
pub fn column(project: &mut Project, class: &str, name: &str) -> Target {
    if !project.is(class, "Illuminate\\Database\\Eloquent\\Model") {
        return Target::default();
    }
    let model = project.php(class, Kind::holds).into_iter().next();
    let table = crate::file::pascal(crate::php::names::short(class));
    let mut snake = String::new();
    for c in table.chars() {
        if c.is_uppercase() && !snake.is_empty() {
            snake.push('_');
        }
        snake.extend(c.to_lowercase());
    }
    let quoted = [format!("'{name}'"), format!("\"{name}\"")];
    let mut migrations: Vec<String> = project
        .files()
        .filter(|(p, _)| p.starts_with("database/migrations/"))
        .map(|(p, _)| p.to_string())
        .collect();
    migrations.sort();
    // The one that makes the table first, then the ones that change it.
    let stem = snake.trim_end_matches('y').to_owned();
    migrations.retain(|p| p.contains(&stem));
    migrations.extend(model.map(|p| p.path.to_string()));
    for path in migrations {
        let Some(text) = project.text(&path) else {
            continue;
        };
        for quoted in &quoted {
            if let Some(at) = text.find(quoted) {
                return Target {
                    sure: true,
                    spots: vec![(path, at + 1, at + 1 + name.len())],
                    ..Target::default()
                };
            }
        }
    }
    Target::default()
}

/// The name of a view, by its file.
pub fn view_of(path: &str) -> Option<String> {
    let bare = path.strip_prefix("resources/views/")?;
    let bare = bare
        .strip_suffix(".blade.php")
        .or_else(|| bare.strip_suffix(".php"))?;
    Some(bare.replace('/', "."))
}

/// The names some files are asked for with: a view, a component.
pub fn names_of(files: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for path in files {
        if let Some(view) = view_of(path) {
            if let Some(component) = view.strip_prefix("components.") {
                out.push(format!("x-{}", component.trim_end_matches(".index")));
            }
            out.push(view);
        } else {
            let name = path.rsplit('/').next().unwrap_or(path);
            out.push(name.split('.').next().unwrap_or(name).to_owned());
        }
    }
    out
}

fn lower_first(name: &str) -> String {
    let mut letters = name.chars();
    letters
        .next()
        .map(|c| c.to_lowercase().chain(letters).collect())
        .unwrap_or_default()
}

/// What Laravel calls a method with another name: `scopePaid` is `paid`.
pub fn called(name: &str) -> Option<String> {
    if let Some(rest) = name
        .strip_prefix("scope")
        .filter(|r| r.starts_with(char::is_uppercase))
    {
        return Some(lower_first(rest));
    }
    let rest = name
        .strip_prefix("get")
        .or_else(|| name.strip_prefix("set"))?
        .strip_suffix("Attribute")?;
    (!rest.is_empty()).then(|| crate::listed::dashed(&crate::file::pascal(rest), '_'))
}
