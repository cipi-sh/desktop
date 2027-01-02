//! Every name a text of Laravel or Symfony can have: the views there are, the
//! routes, the keys of the configuration, the columns of a table.

use std::ops::Range;

use tree_sitter::Node;

use crate::lang::{Family, Lang};
use crate::model::{Kind, Text};
use crate::php::names::short;
use crate::project::Project;
use crate::text::{cut, squeezed};
use crate::tree::{child, children, field, parse, text};

/// A name, and where it is said.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listed {
    /// The name.
    pub name: String,
    /// What is known of it: a path, a value.
    pub says: String,
    /// The file that says it.
    pub path: String,
    /// Where in the file.
    pub at: Range<usize>,
}

fn file(name: String, path: &str) -> Listed {
    Listed {
        name,
        says: path.to_owned(),
        path: path.to_owned(),
        at: 0..0,
    }
}

/// The names a text can have.
pub fn all(project: &Project, what: Text) -> Vec<Listed> {
    let mut out = match what {
        Text::View => views(project),
        Text::Route => routes(project),
        Text::Config => keys(project, "config", 3),
        Text::Translation => translations(project),
        Text::Component => components(project),
        Text::Livewire => livewire(project),
        Text::Page => pages(project),
        Text::Module => Vec::new(),
    };
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out.dedup_by(|a, b| a.name == b.name);
    out
}

/// The files under a folder whose names end in one of some ways: with what is
/// left of the path. Views are of no language the site is indexed by.
fn under(project: &Project, folder: &str, ends: &[&str]) -> Vec<(String, String)> {
    let top = project.root.join(folder);
    let walk = ignore::WalkBuilder::new(&top)
        .standard_filters(false)
        .max_depth(Some(12))
        .build();
    walk.flatten()
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()))
        .filter_map(|e| {
            let rest = e
                .path()
                .strip_prefix(&top)
                .ok()?
                .to_string_lossy()
                .replace('\\', "/");
            let bare = ends
                .iter()
                .find_map(|end| rest.strip_suffix(end))?
                .to_owned();
            Some((bare, format!("{folder}/{rest}")))
        })
        .take(5000)
        .collect()
}

fn views(project: &Project) -> Vec<Listed> {
    let blade = under(project, "resources/views", &[".blade.php", ".php"])
        .into_iter()
        .map(|(bare, path)| file(bare.replace('/', "."), &path));
    let twig = under(project, "templates", &[""])
        .into_iter()
        .filter(|(bare, _)| bare.contains('.'))
        .map(|(bare, path)| file(bare, &path));
    blade.chain(twig).collect()
}

fn components(project: &Project) -> Vec<Listed> {
    let files = under(project, "resources/views/components", &[".blade.php"])
        .into_iter()
        .map(|(bare, path)| {
            let name = bare.strip_suffix("/index").unwrap_or(&bare);
            // `card/card` is `card` too.
            let name = name
                .rsplit_once('/')
                .filter(|(before, last)| before.rsplit('/').next() == Some(last))
                .map_or(name, |(before, _)| before);
            file(name.replace('/', "."), &path)
        });
    files
        .chain(classes(project, "App\\View\\Components\\"))
        .collect()
}

fn livewire(project: &Project) -> Vec<Listed> {
    let files = under(project, "resources/views/livewire", &[".blade.php"])
        .into_iter()
        .map(|(bare, path)| file(bare.replace('/', "."), &path));
    files
        .chain(classes(project, "App\\Livewire\\"))
        .chain(classes(project, "App\\Http\\Livewire\\"))
        .collect()
}

/// The classes of a namespace, the way a tag says them.
fn classes(project: &Project, space: &str) -> Vec<Listed> {
    let mut out = Vec::new();
    for (path, entry) in project
        .files()
        .filter(|(_, f)| f.ours && f.family == Family::Php)
    {
        for def in entry.defs.iter().filter(|d| d.kind == Kind::Class) {
            if let Some(rest) = def.full.strip_prefix(space) {
                let name = rest
                    .split('\\')
                    .map(|p| dashed(p, '-'))
                    .collect::<Vec<_>>()
                    .join(".");
                out.push(file(name, path));
            }
        }
    }
    out
}

/// `OrderCard` is `order-card`.
pub fn dashed(name: &str, with: char) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c.is_uppercase() && !out.is_empty() {
            out.push(with);
        }
        out.extend(c.to_lowercase());
    }
    out
}

fn pages(project: &Project) -> Vec<Listed> {
    let ends = [".vue", ".tsx", ".jsx", ".svelte", ".ts", ".js"];
    ["resources/js/Pages", "resources/js/pages"]
        .iter()
        .flat_map(|folder| under(project, folder, &ends))
        .map(|(bare, path)| file(bare, &path))
        .collect()
}

// ── Arrays: config, translations ────────────────────────────────────────

/// What is in the quotes of a text.
fn quoted(node: Node<'_>, all: &str) -> Option<(String, Range<usize>)> {
    if !matches!(node.kind(), "string" | "encapsed_string") {
        return None;
    }
    let at = node.start_byte() + 1..node.end_byte().saturating_sub(1);
    Some((cut(all, at.clone()).to_owned(), at))
}

fn array(node: Node<'_>, all: &str, before: &str, deep: usize, path: &str, out: &mut Vec<Listed>) {
    for item in children(node)
        .into_iter()
        .filter(|n| n.kind() == "array_element_initializer")
    {
        let parts = children(item);
        let (Some(key), Some(value)) = (parts.first(), parts.get(1)) else {
            continue;
        };
        let Some((key, at)) = quoted(*key, all) else {
            continue;
        };
        let name = format!("{before}.{key}");
        let inner = value.kind() == "array_creation_expression";
        out.push(Listed {
            says: if inner {
                String::new()
            } else {
                squeezed(text(*value, all), 80)
            },
            name: name.clone(),
            path: path.to_owned(),
            at,
        });
        if inner && deep > 1 {
            array(*value, all, &name, deep - 1, path, out);
        }
    }
}

/// The keys of the arrays the files of a folder give back.
fn keys(project: &Project, folder: &str, deep: usize) -> Vec<Listed> {
    let mut out = Vec::new();
    for (bare, path) in under(project, folder, &[".php"]) {
        let Some(all) = project.text(&path) else {
            continue;
        };
        let Some(tree) = parse(&Lang::Php.grammar(), &all) else {
            continue;
        };
        let name = bare.replace('/', ".");
        out.push(file(name.clone(), &path));
        for node in children(tree.root_node())
            .into_iter()
            .filter(|n| n.kind() == "return_statement")
        {
            if let Some(list) = child(node, "array_creation_expression") {
                array(list, &all, &name, deep, &path, &mut out);
            }
        }
    }
    out
}

/// The languages of a site, the one it is written in first.
fn languages(project: &Project) -> Vec<String> {
    let mut out = Vec::new();
    for top in ["lang", "resources/lang"] {
        let Ok(found) = std::fs::read_dir(project.root.join(top)) else {
            continue;
        };
        let mut names: Vec<String> = found
            .flatten()
            .filter(|e| e.path().is_dir() && e.file_name() != "vendor")
            .map(|e| format!("{top}/{}", e.file_name().to_string_lossy()))
            .collect();
        names.sort_by_key(|n| (!n.ends_with("/en"), n.clone()));
        out.extend(names);
    }
    out
}

fn translations(project: &Project) -> Vec<Listed> {
    let mut out: Vec<Listed> = languages(project)
        .first()
        .map(|folder| keys(project, folder, 4))
        .unwrap_or_default();
    // Whole sentences, in one file for each language.
    for top in ["lang", "resources/lang"] {
        for (_, path) in under(project, top, &[".json"]).into_iter().take(1) {
            let all = project.text(&path).unwrap_or_default();
            let words: serde_json::Map<String, serde_json::Value> =
                serde_json::from_str(&all).unwrap_or_default();
            out.extend(words.into_iter().map(|(name, value)| {
                Listed {
                    says: squeezed(value.as_str().unwrap_or_default(), 80),
                    at: all
                        .find(&format!("\"{name}\""))
                        .map_or(0..0, |n| n + 1..n + 1 + name.len()),
                    name,
                    path: path.clone(),
                }
            }));
        }
    }
    // For Symfony the key is all there is to say.
    out.extend(
        under(project, "translations", &[".en.yaml", ".en.yml"])
            .into_iter()
            .flat_map(|(_, path)| {
                let all = project.text(&path).unwrap_or_default();
                yaml(&all, &path)
            }),
    );
    out
}

/// The keys of a file of YAML, as deep as they go.
fn yaml(all: &str, path: &str) -> Vec<Listed> {
    let mut out = Vec::new();
    let mut above: Vec<(usize, String)> = Vec::new();
    let mut at = 0;
    for line in all.split_inclusive('\n') {
        let bare = line.trim_end();
        let space = bare.len() - bare.trim_start().len();
        if let Some((key, value)) = bare
            .trim_start()
            .split_once(':')
            .filter(|(k, _)| !k.starts_with(['#', '-']))
        {
            above.retain(|(s, _)| *s < space);
            let key = key.trim_matches(['"', '\'']);
            let name = above
                .iter()
                .map(|(_, k)| k.as_str())
                .chain([key])
                .collect::<Vec<_>>()
                .join(".");
            if value.trim().is_empty() {
                above.push((space, key.to_owned()));
            } else {
                out.push(Listed {
                    name,
                    says: squeezed(value, 80),
                    path: path.to_owned(),
                    at: at + space..at + space + key.len(),
                });
            }
        }
        at += line.len();
    }
    out
}

/// The variables of the `.env`: only their names.
pub fn env(project: &Project) -> Vec<String> {
    let mut out: Vec<String> = [".env", ".env.example", ".env.local"]
        .iter()
        .filter_map(|p| project.text(p))
        .flat_map(|t| {
            t.lines()
                .filter_map(|l| {
                    l.split_once('=')
                        .map(|(k, _)| k.trim().trim_start_matches("export ").to_owned())
                })
                .collect::<Vec<_>>()
        })
        .filter(|k| !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
        .collect();
    out.sort();
    out.dedup();
    out
}

// ── Routes ──────────────────────────────────────────────────────────────

/// A call in a chain: `->name('orders')`.
struct Call<'t> {
    name: &'t str,
    args: Vec<Node<'t>>,
}

fn chain<'t>(mut node: Node<'t>, all: &'t str) -> Option<Vec<Call<'t>>> {
    let mut out = Vec::new();
    loop {
        let name = field(node, "name")
            .map(|n| text(n, all))
            .unwrap_or_default();
        let args = field(node, "arguments")
            .map(|a| {
                children(a)
                    .into_iter()
                    .filter_map(|n| n.named_child(0).filter(|_| n.kind() == "argument"))
                    .collect()
            })
            .unwrap_or_default();
        match node.kind() {
            "member_call_expression" => {
                out.push(Call { name, args });
                node = field(node, "object")?;
            }
            "scoped_call_expression" => {
                out.push(Call { name, args });
                out.reverse();
                let scope = field(node, "scope")
                    .map(|n| text(n, all))
                    .unwrap_or_default();
                return matches!(short(scope), "Route" | "Volt" | "Livewire").then_some(out);
            }
            _ => return None,
        }
    }
}

const ACTIONS: &[&str] = &[
    "index", "create", "store", "show", "edit", "update", "destroy",
];

fn route(node: Node<'_>, all: &str, before: &str, path: &str, out: &mut Vec<Listed>) {
    for each in children(node) {
        let calls = (each.kind() == "expression_statement")
            .then(|| each.named_child(0))
            .flatten()
            .and_then(|n| chain(n, all));
        let Some(calls) = calls else {
            // `if (…) { Route::… }`
            if matches!(
                each.kind(),
                "if_statement" | "compound_statement" | "else_clause"
            ) {
                route(each, all, before, path, out);
            }
            continue;
        };
        let first = |c: &Call<'_>| c.args.first().and_then(|n| quoted(*n, all));
        let named = |c: &Call<'_>| matches!(c.name, "name" | "as");
        let inside = calls.iter().find(|c| c.name == "group").and_then(|c| {
            c.args
                .iter()
                .rev()
                .find(|n| {
                    matches!(
                        n.kind(),
                        "anonymous_function"
                            | "arrow_function"
                            | "anonymous_function_creation_expression"
                    )
                })
                .copied()
        });
        let mut name = before.to_owned();
        let mut at = None;
        for call in calls.iter().filter(|c| named(c)) {
            if let Some((value, range)) = first(call) {
                name.push_str(&value);
                at = Some(range);
            }
        }
        if let Some(body) = inside {
            // `Route::group(['as' => 'admin.'], …)`
            let list = calls
                .iter()
                .filter(|c| c.name == "group")
                .flat_map(|c| c.args.iter())
                .find(|n| n.kind() == "array_creation_expression");
            let mut found = Vec::new();
            if let Some(list) = list {
                array(*list, all, "", 1, path, &mut found);
            }
            if let Some(more) = found.iter().find(|l| l.name == ".as") {
                name.push_str(more.says.trim_matches(['\'', '"']));
            }
            if let Some(body) = field(body, "body") {
                route(body, all, &name, path, out);
            }
            continue;
        }
        let many = calls
            .iter()
            .find(|c| matches!(c.name, "resource" | "apiResource" | "singleton"));
        if let Some((what, (base, at))) = many.and_then(|c| Some((c.name, first(c)?))) {
            let only = calls.iter().find(|c| matches!(c.name, "only" | "except"));
            let said: Option<(bool, String)> = only.map(|c| {
                (
                    c.name == "only",
                    c.args
                        .iter()
                        .map(|n| text(*n, all))
                        .collect::<Vec<_>>()
                        .join(","),
                )
            });
            for action in ACTIONS {
                let api = what == "apiResource" && matches!(*action, "create" | "edit");
                let one = what == "singleton"
                    && matches!(*action, "index" | "create" | "store" | "destroy");
                let left = said.as_ref().is_some_and(|(only, said)| {
                    *only
                        != (said.contains(&format!("'{action}'"))
                            || said.contains(&format!("\"{action}\"")))
                });
                if !api && !one && !left {
                    out.push(Listed {
                        name: format!(
                            "{before}{}.{action}",
                            base.trim_matches('/').replace('/', ".")
                        ),
                        says: squeezed(text(each, all), 90),
                        path: path.to_owned(),
                        at: at.clone(),
                    });
                }
            }
        } else if let Some(at) = at {
            out.push(Listed {
                name,
                says: squeezed(text(each, all), 90),
                path: path.to_owned(),
                at,
            });
        }
    }
}

/// The routes with a name.
pub fn routes(project: &Project) -> Vec<Listed> {
    let mut out = Vec::new();
    for (path, _) in project
        .files()
        .filter(|(_, f)| f.ours && f.family == Family::Php)
    {
        let laravel =
            path.starts_with("routes/") || path.contains("/routes/") || path.contains("/Routes/");
        if !laravel && !path.contains("Controller") {
            continue;
        }
        let Some(all) = project.text(path) else {
            continue;
        };
        if laravel {
            if let Some(tree) = parse(&Lang::Php.grammar(), &all) {
                route(tree.root_node(), &all, "", path, &mut out);
            }
        } else {
            attributes(&all, path, &mut out);
        }
    }
    out
}

/// Symfony says them above what they lead to: `#[Route('/', name: 'home')]`.
fn attributes(all: &str, path: &str, out: &mut Vec<Listed>) {
    let mut before = String::new();
    let mut from = 0;
    while let Some(at) = all
        .get(from..)
        .and_then(|t| t.find("#[Route("))
        .map(|n| from + n)
    {
        let end = all
            .get(at..)
            .and_then(|t| t.find(")]"))
            .map_or(all.len(), |n| at + n);
        from = end.max(at + 1);
        let said = cut(all, at..end);
        let found = ["name: '", "name: \""]
            .iter()
            .find_map(|k| said.find(k).map(|n| n + k.len()));
        let name = found.and_then(|n| Some((n, said.get(n..)?.split(['\'', '"']).next()?)));
        // Above the class it is what all the others begin with.
        let rest = all.get(end + 2..).unwrap_or_default();
        let whole = rest
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty() && !l.starts_with("#["))
            .is_some_and(|l| l.contains("class "));
        let Some((n, name)) = name else { continue };
        if whole {
            name.clone_into(&mut before);
        } else {
            out.push(Listed {
                name: format!("{before}{name}"),
                says: squeezed(said.trim_start_matches("#["), 90),
                path: path.to_owned(),
                at: at + n..at + n + name.len(),
            });
        }
    }
}

// ── Tables ──────────────────────────────────────────────────────────────

/// What a word is when there are many.
fn many(name: &str) -> String {
    let ends = |e: &[&str]| e.iter().any(|e| name.ends_with(e));
    if name.ends_with("person") {
        name.replace("person", "people")
    } else if name.ends_with("child") {
        format!("{name}ren")
    } else if name.ends_with('y') && !ends(&["ay", "ey", "oy", "uy"]) {
        format!("{}ies", name.trim_end_matches('y'))
    } else if ends(&["s", "x", "z", "ch", "sh"]) {
        format!("{name}es")
    } else {
        format!("{name}s")
    }
}

/// The columns of the table of a model, as the migrations make them.
pub fn columns(project: &mut Project, class: &str) -> Vec<Listed> {
    if !project.is(class, "Illuminate\\Database\\Eloquent\\Model") {
        return Vec::new();
    }
    let place = project.php(class, Kind::holds).into_iter().next();
    let told = place.and_then(|p| {
        let all = project.text(&p.path)?;
        let rest = all.split("$table =").nth(1)?;
        rest.trim_start()
            .trim_start_matches(['\'', '"'])
            .split(['\'', '"'])
            .next()
            .map(str::to_owned)
    });
    let table = told.unwrap_or_else(|| many(&dashed(short(class), '_')));
    let mut out: Vec<Listed> = vec![];
    let mut paths: Vec<String> = project
        .files()
        .filter(|(p, _)| p.contains("database/migrations/"))
        .map(|(p, _)| p.to_string())
        .collect();
    paths.sort();
    for path in paths {
        let Some(all) = project
            .text(&path)
            .filter(|t| t.contains(&format!("'{table}'")) || t.contains(&format!("\"{table}\"")))
        else {
            continue;
        };
        let Some(tree) = parse(&Lang::Php.grammar(), &all) else {
            continue;
        };
        let mut left = vec![tree.root_node()];
        while let Some(node) = left.pop() {
            let mine = node.kind() == "scoped_call_expression"
                && field(node, "scope").is_some_and(|n| short(text(n, &all)) == "Schema");
            if !mine {
                left.extend(children(node));
                continue;
            }
            let args = field(node, "arguments").map(children).unwrap_or_default();
            let named = args
                .first()
                .and_then(|n| n.named_child(0))
                .and_then(|n| quoted(n, &all))
                .is_some_and(|(n, _)| n == table);
            if named {
                if let Some(body) = args.get(1) {
                    made(*body, &all, &path, &mut out);
                }
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    out.retain(|c| seen.insert(c.name.clone()));
    out
}

/// What `$table->string('name')` makes.
fn made(body: Node<'_>, all: &str, path: &str, out: &mut Vec<Listed>) {
    let mut left = vec![body];
    while let Some(node) = left.pop() {
        let call = node.kind() == "member_call_expression"
            && field(node, "object").is_some_and(|o| o.kind() == "variable_name");
        if !call {
            let mut more = children(node);
            more.reverse();
            left.extend(more);
            continue;
        }
        let kind = field(node, "name")
            .map(|n| text(n, all))
            .unwrap_or_default();
        let first = field(node, "arguments")
            .and_then(|a| a.named_child(0))
            .and_then(|a| a.named_child(0))
            .and_then(|n| quoted(n, all));
        let mut add = |name: String, says: &str, at: Range<usize>| {
            out.push(Listed {
                name,
                says: says.to_owned(),
                path: path.to_owned(),
                at,
            });
        };
        let at = field(node, "name").map_or(0..0, |n| n.byte_range());
        match (kind, first) {
            ("dropColumn", Some((name, _))) => out.retain(|c| c.name != name),
            (
                "index" | "unique" | "primary" | "foreign" | "dropForeign" | "dropIndex"
                | "dropUnique" | "renameColumn" | "fullText",
                _,
            ) => {}
            ("morphs" | "nullableMorphs" | "uuidMorphs" | "ulidMorphs", Some((name, at))) => {
                add(format!("{name}_id"), "integer", at.clone());
                add(format!("{name}_type"), "string", at);
            }
            ("timestamps" | "timestampsTz" | "nullableTimestamps", _) => {
                add("created_at".into(), "timestamp", at.clone());
                add("updated_at".into(), "timestamp", at);
            }
            ("softDeletes" | "softDeletesTz", None) => add("deleted_at".into(), "timestamp", at),
            ("rememberToken", _) => add("remember_token".into(), "string", at),
            ("id", None) => add("id".into(), "integer", at),
            (kind, Some((name, at))) if !kind.starts_with("drop") => add(name, kind, at),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    fn site(files: &[(&str, &str)]) -> (tempfile::TempDir, Project) {
        let top = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let path = top.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        let mut project = Project::new(top.path());
        project.refresh();
        (top, project)
    }
    fn names(found: &[Listed]) -> Vec<&str> {
        found.iter().map(|l| l.name.as_str()).collect()
    }

    #[test]
    fn routes_have_the_names_of_what_they_are_in() {
        let (_top, project) = site(&[
            ("routes/web.php", "<?php
Route::get('/', Home::class)->name('home');
Route::get('/none', Home::class);
Route::middleware('auth')->prefix('admin')->name('admin.')->group(function () {
    Route::get('/', Board::class)->name('board');
    Route::resource('orders', OrderController::class)->only(['index', 'show']);
    Route::group(['as' => 'team.', 'prefix' => 'team'], function () {
        Route::apiResource('people', P::class)->except('destroy');
    });
});
if (app()->isLocal()) { Route::view('/debug', 'debug')->name('debug'); }
"),
            ("src/Controller/ShopController.php", "<?php
#[Route('/shop', name: 'shop_')]
final class ShopController { #[Route('/', name: 'index')] public function a() {} #[Route('/{id}', name: \"show\", methods: ['GET'])] public function b() {} }
"),
        ]);
        assert_eq!(
            names(&all(&project, Text::Route)),
            [
                "admin.board",
                "admin.orders.index",
                "admin.orders.show",
                "admin.team.people.index",
                "admin.team.people.show",
                "admin.team.people.store",
                "admin.team.people.update",
                "debug",
                "home",
                "shop_index",
                "shop_show",
            ]
        );
    }

    #[test]
    fn what_a_site_has_is_listed() {
        let (_top, project) = site(&[
            ("resources/views/orders/index.blade.php", ""),
            ("resources/views/components/card/card.blade.php", ""),
            ("resources/views/components/forms/input.blade.php", ""),
            ("resources/views/components/nav/index.blade.php", ""),
            ("app/View/Components/PriceTag.php", "<?php namespace App\\View\\Components; class PriceTag {}"),
            ("config/app.php", "<?php return ['name' => env('APP_NAME', 'x'), 'mail' => ['from' => ['address' => 'a']]];"),
            ("lang/en/messages.php", "<?php return ['hello' => 'Hello :name'];"),
            ("lang/it.json", "{\"Log in\": \"Entra\"}"),
            (".env", "APP_NAME=x\n# NO=1\nexport KEY_1=\"a=b\"\n"),
        ]);
        assert!(names(&all(&project, Text::View)).contains(&"orders.index"));
        assert_eq!(
            names(&all(&project, Text::Component)),
            ["card", "forms.input", "nav", "price-tag"]
        );
        assert_eq!(
            names(&all(&project, Text::Config)),
            [
                "app",
                "app.mail",
                "app.mail.from",
                "app.mail.from.address",
                "app.name"
            ]
        );
        assert_eq!(
            names(&all(&project, Text::Translation)),
            ["Log in", "messages", "messages.hello"]
        );
        assert_eq!(env(&project), ["APP_NAME", "KEY_1"]);
    }

    #[test]
    fn a_model_has_the_columns_of_its_table() {
        let (_top, mut project) = site(&[
            ("vendor/m/Model.php", "<?php namespace Illuminate\\Database\\Eloquent; class Model {}"),
            ("app/Models/Category.php", "<?php namespace App\\Models; class Category extends \\Illuminate\\Database\\Eloquent\\Model {}"),
            ("database/migrations/1_a.php", "<?php return new class { function up() { Schema::create('categories', function (Blueprint $table) { $table->id(); $table->string('name', 90)->unique(); $table->foreignId('shop_id')->constrained(); $table->morphs('owner'); $table->string('old'); $table->index('name'); $table->timestamps(); }); Schema::create('others', function ($table) { $table->string('no'); }); } };"),
            ("database/migrations/2_b.php", "<?php return new class { function up() { Schema::table('categories', function ($table) { $table->dropColumn('old'); $table->boolean('open')->default(true); }); } };"),
        ]);
        project.load("vendor/m/Model.php");
        assert_eq!(
            names(&columns(&mut project, "App\\Models\\Category")),
            [
                "id",
                "name",
                "shop_id",
                "owner_id",
                "owner_type",
                "created_at",
                "updated_at",
                "open"
            ]
        );
    }
}
