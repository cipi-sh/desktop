//! The servers the user has in other programs already, to bring here in one
//! go, and the ones a Laravel project has in its code.

use std::path::{Path, PathBuf};

use cipi_mcp_client::{entries, name_from, Draft, Reach};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The servers of a program.
pub struct Shelf {
    pub program: &'static str,
    pub servers: Vec<Draft>,
}

/// A server of another program, as the app shows it: without its values.
#[derive(Debug, Serialize)]
pub struct Found {
    pub program: &'static str,
    pub name: String,
    /// Its address, or its command.
    pub what: String,
    /// It is here already.
    pub here: bool,
}

/// One the user chose.
#[derive(Debug, Deserialize)]
pub struct Chosen {
    pub program: String,
    pub name: String,
}

fn json(path: PathBuf) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

/// What each program has, for the user and for the project in `root`.
pub fn shelves(home: &Path, root: Option<&Path>) -> Vec<Shelf> {
    let app = if cfg!(target_os = "macos") {
        home.join("Library/Application Support")
    } else {
        home.join(".config")
    };
    let under = |value: Option<&Value>| -> Vec<Draft> {
        value
            .and_then(|v| v.get("mcpServers").or_else(|| v.get("servers")))
            .map(entries)
            .unwrap_or_default()
    };
    let claude = json(home.join(".claude.json"));
    let project = root
        .zip(claude.as_ref())
        .and_then(|(root, v)| v.get("projects")?.get(&*root.to_string_lossy()));
    let mut code = under(claude.as_ref());
    for more in under(project) {
        if !code.iter().any(|d| d.name == more.name) {
            code.push(more);
        }
    }
    let codex = std::fs::read_to_string(home.join(".codex/config.toml"))
        .ok()
        .filter(|t| t.contains("mcp_servers"))
        .and_then(|t| cipi_mcp_client::read(&only_servers(&t)).ok())
        .unwrap_or_default();
    [
        ("Claude Code", code),
        (
            "Claude Desktop",
            under(json(app.join("Claude/claude_desktop_config.json")).as_ref()),
        ),
        ("Codex", codex),
        (
            "Cursor",
            under(json(home.join(".cursor/mcp.json")).as_ref()),
        ),
        (
            "VS Code",
            under(json(app.join("Code/User/mcp.json")).as_ref()),
        ),
    ]
    .into_iter()
    .map(|(program, servers)| Shelf {
        program,
        servers: servers
            .into_iter()
            .filter(|d| !is_cipi(d))
            .map(tidy)
            .collect(),
    })
    .filter(|s| !s.servers.is_empty())
    .collect()
}

/// The part of a settings file of Codex about servers: the rest may have what
/// another version of TOML does not read.
fn only_servers(text: &str) -> String {
    let mut inside = false;
    text.lines()
        .filter(|line| {
            if line.trim_start().starts_with('[') {
                inside = line.trim_start().starts_with("[mcp_servers");
            }
            inside
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Cipi itself, which the assistants have from here in another way.
fn is_cipi(draft: &Draft) -> bool {
    matches!(&draft.reach, Reach::Command { command, .. } if command.ends_with("cipi-local"))
}

fn tidy(mut draft: Draft) -> Draft {
    if cipi_mcp_client::check_name(&draft.name).is_err() {
        draft.name = name_from(&draft.name);
    }
    draft
}

/// A line that says which server it is.
pub fn what(reach: &Reach) -> String {
    match reach {
        Reach::Address { url, .. } => url.clone(),
        Reach::Command { command, args, .. } => std::iter::once(command.as_str())
            .chain(args.iter().map(String::as_str))
            .collect::<Vec<_>>()
            .join(" "),
    }
}

/// A server a project has in its code.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Own {
    #[serde(flatten)]
    pub draft: Draft,
    /// Where it was found.
    pub place: String,
}

/// The servers of a Laravel project: Boost, and the ones its `routes/ai.php`
/// registers with Laravel MCP.
pub fn in_laravel(root: &Path, url: &str) -> Vec<Own> {
    let mut all = Vec::new();
    let artisan = |name: &str, args: &[&str]| Draft {
        name: name_from(name),
        reach: Reach::Command {
            command: "php".to_owned(),
            args: std::iter::once("artisan")
                .chain(args.iter().copied())
                .map(str::to_owned)
                .collect(),
            env: Vec::new(),
        },
    };
    if root.join("vendor/laravel/boost").is_dir() {
        all.push(Own {
            draft: artisan("laravel-boost", &["boost:mcp"]),
            place: "laravel/boost".to_owned(),
        });
    }
    let routes = std::fs::read_to_string(root.join("routes/ai.php")).unwrap_or_default();
    for line in routes.lines().filter(|l| !l.trim_start().starts_with("//")) {
        if let Some(name) = quoted_after(line, "Mcp::local(") {
            all.push(Own {
                draft: artisan(&name, &["mcp:start", &name]),
                place: "routes/ai.php".to_owned(),
            });
        }
        if let Some(path) = quoted_after(line, "Mcp::web(") {
            let path = path.trim_start_matches('/');
            all.push(Own {
                draft: Draft {
                    name: name_from(path),
                    reach: Reach::Address {
                        url: format!("{}/{path}", url.trim_end_matches('/')),
                        headers: Vec::new(),
                    },
                },
                place: "routes/ai.php".to_owned(),
            });
        }
    }
    all
}

fn quoted_after(line: &str, mark: &str) -> Option<String> {
    let (_, rest) = line.split_once(mark)?;
    let rest = rest.trim_start();
    let quote = rest.chars().next().filter(|c| matches!(c, '\'' | '"'))?;
    let (inside, _) = rest.get(1..)?.split_once(quote)?;
    (!inside.is_empty() && !inside.contains(['$', '{'])).then(|| inside.to_owned())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    #[test]
    fn finds_what_other_programs_have() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        std::fs::write(home.join(".claude.json"), r#"{"mcpServers":{"sentry":{"type":"http","url":"https://s.dev/mcp"},"cipi":{"command":"cipi-local","args":["mcp"]}},"projects":{"/w/shop":{"mcpServers":{"db":{"command":"db"}}}}}"#).unwrap();
        std::fs::create_dir(home.join(".codex")).unwrap();
        std::fs::write(home.join(".codex/config.toml"), "model = \"x\"\n[mcp_servers.\"my docs\"]\ncommand = \"docs\"\nargs = [\n  \"a\",\n]\n[tui]\nthing = 1\n").unwrap();
        let names = |root: Option<&Path>| -> Vec<(&str, Vec<String>)> {
            shelves(home, root)
                .into_iter()
                .map(|s| (s.program, s.servers.into_iter().map(|d| d.name).collect()))
                .collect()
        };
        assert_eq!(
            names(None),
            [
                ("Claude Code", vec!["sentry".to_owned()]),
                ("Codex", vec!["my-docs".to_owned()])
            ]
        );
        assert_eq!(names(Some(Path::new("/w/shop")))[0].1, ["sentry", "db"]);
        assert!(shelves(&home.join("nobody"), None).is_empty());
    }

    #[test]
    fn finds_the_servers_of_a_laravel_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(in_laravel(root, "https://shop.test").is_empty());
        std::fs::create_dir_all(root.join("vendor/laravel/boost")).unwrap();
        std::fs::create_dir_all(root.join("routes")).unwrap();
        std::fs::write(root.join("routes/ai.php"), "<?php\n// Mcp::local('old', Old::class);\nMcp::local('orders', OrderServer::class);\nMcp::web('/mcp/weather', Weather::class)->middleware('auth');\nMcp::web($path, X::class);\n").unwrap();
        let found = in_laravel(root, "https://shop.test/");
        let lines: Vec<(String, String)> = found
            .iter()
            .map(|o| (o.draft.name.clone(), what(&o.draft.reach)))
            .collect();
        assert_eq!(
            lines,
            [
                (
                    "laravel-boost".to_owned(),
                    "php artisan boost:mcp".to_owned()
                ),
                (
                    "orders".to_owned(),
                    "php artisan mcp:start orders".to_owned()
                ),
                (
                    "weather".to_owned(),
                    "https://shop.test/mcp/weather".to_owned()
                ),
            ]
        );
    }
}
