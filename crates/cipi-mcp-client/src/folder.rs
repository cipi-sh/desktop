//! A server the user wrote, or has the files of: how its script or its folder
//! is started.

use std::path::Path;

use serde_json::Value;

use crate::model::{name_from, Draft, Invalid, Reach};
use crate::paste::{entries, from_command};

/// Most settings files are far smaller.
const MAX: u64 = 1024 * 1024;

/// The servers at `path`: a script, a program, a settings file, or the folder
/// of a project that is one. A bundle is for [`crate::unpack`].
pub fn from_path(path: &Path) -> Result<Vec<Draft>, Invalid> {
    if path.is_dir() {
        return folder(path).map(|d| vec![d]);
    }
    if !path.is_file() {
        return Invalid::because("There is nothing there any more.");
    }
    let at = |p: &Path| p.to_string_lossy().into_owned();
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_lowercase();
    let run = |program: &str, before: &[&str]| {
        let args = before
            .iter()
            .map(|a| (*a).to_owned())
            .chain([at(path)])
            .collect();
        Ok(vec![from_command(program.to_owned(), args, Vec::new())])
    };
    match extension.as_str() {
        "json" | "toml" => settings(path),
        "js" | "mjs" | "cjs" => run("node", &[]),
        "ts" | "mts" => run("npx", &["-y", "tsx"]).map(|mut all| {
            if let Some(one) = all.first_mut() {
                one.name = script_name(path);
            }
            all
        }),
        "py" => Ok(vec![python(path)]),
        "php" => run("php", &[]),
        "rb" => run("ruby", &[]),
        "sh" => run("sh", &[]),
        "jar" => run("java", &["-jar"]).map(|mut all| {
            if let Some(one) = all.first_mut() {
                one.name = script_name(path);
            }
            all
        }),
        _ if is_program(path) => Ok(vec![Draft {
            name: name_from(&at(path)),
            reach: Reach::Command {
                command: at(path),
                args: Vec::new(),
                env: Vec::new(),
            },
        }]),
        _ => Invalid::because(
            "Cipi does not know how to start this file. Write the command that does.",
        ),
    }
}

fn script_name(path: &Path) -> String {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    if matches!(stem, "index" | "main" | "server") {
        let folder = path
            .ancestors()
            .skip(1)
            .filter_map(|p| p.file_name()?.to_str())
            .find(|n| !matches!(*n, "src" | "dist" | "build" | "bin" | "out"));
        return name_from(folder.unwrap_or(stem));
    }
    name_from(stem)
}

#[cfg(unix)]
fn is_program(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.metadata()
        .is_ok_and(|m| m.permissions().mode() & 0o111 != 0)
}
#[cfg(not(unix))]
fn is_program(_: &Path) -> bool {
    false
}

fn small(path: &Path) -> Option<String> {
    (path.metadata().ok()?.len() <= MAX).then(|| std::fs::read_to_string(path).ok())?
}

fn settings(path: &Path) -> Result<Vec<Draft>, Invalid> {
    let text = small(path)
        .ok_or_else(|| Invalid("This file cannot be read, or is too long.".to_owned()))?;
    if path.extension().is_some_and(|e| e == "json") {
        let value: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        let found = entries(&value);
        return if found.is_empty() {
            crate::paste::read(&text)
        } else {
            Ok(found)
        };
    }
    crate::paste::read(&text)
}

/// The Python of the folder of a script, where it has its own.
fn python(script: &Path) -> Draft {
    let text = script.to_string_lossy().into_owned();
    let home = script.parent().unwrap_or(script);
    let own = [".venv/bin/python", "venv/bin/python"]
        .iter()
        .map(|p| home.join(p))
        .find(|p| p.is_file());
    let (command, args) = if let Some(own) = own {
        (own.to_string_lossy().into_owned(), vec![text])
    } else if home.join("pyproject.toml").is_file() {
        let home = home.to_string_lossy().into_owned();
        (
            "uv".to_owned(),
            ["--directory".to_owned(), home, "run".to_owned(), text].into(),
        )
    } else {
        ("python3".to_owned(), vec![text])
    };
    Draft {
        name: script_name(script),
        reach: Reach::Command {
            command,
            args,
            env: Vec::new(),
        },
    }
}

fn folder(path: &Path) -> Result<Draft, Invalid> {
    let at = |p: &Path| p.to_string_lossy().into_owned();
    let named = |name: &str, command: &str, args: Vec<String>| {
        Ok(Draft {
            name: name_from(name),
            reach: Reach::Command {
                command: command.to_owned(),
                args,
                env: Vec::new(),
            },
        })
    };
    let own = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("server");
    if let Some(package) =
        small(&path.join("package.json")).and_then(|t| serde_json::from_str::<Value>(&t).ok())
    {
        let name = package.get("name").and_then(Value::as_str).unwrap_or(own);
        let entry = match package.get("bin") {
            Some(Value::String(file)) => Some(file.as_str()),
            Some(Value::Object(all)) => all.values().find_map(Value::as_str),
            _ => package.get("main").and_then(Value::as_str),
        };
        let found = entry
            .into_iter()
            .chain([
                "dist/index.js",
                "build/index.js",
                "index.js",
                "server.js",
                "index.mjs",
            ])
            .map(|f| path.join(f))
            .find(|f| f.is_file());
        return match found {
            Some(file) => named(name, "node", vec![at(&file)]),
            None => Invalid::because(
                "This project is not built yet: what its package.json starts is not there. Build it, then choose it again.",
            ),
        };
    }
    if let Some(project) =
        small(&path.join("pyproject.toml")).and_then(|t| toml::from_str::<toml::Value>(&t).ok())
    {
        let about = project.get("project");
        let name = about
            .and_then(|p| p.get("name"))
            .and_then(toml::Value::as_str)
            .unwrap_or(own);
        let script = about
            .and_then(|p| p.get("scripts"))
            .and_then(toml::Value::as_table)
            .and_then(|t| t.keys().next().cloned());
        let file = ["server.py", "main.py", "app.py"]
            .iter()
            .find(|f| path.join(f).is_file());
        return match script.or(file.map(|f| (*f).to_owned())) {
            Some(what) => named(
                name,
                "uv",
                ["--directory".to_owned(), at(path), "run".to_owned(), what].into(),
            ),
            None => {
                Invalid::because("The pyproject.toml of this folder does not say what to start.")
            }
        };
    }
    for file in ["server.py", "main.py"] {
        if path.join(file).is_file() {
            return Ok(python(&path.join(file)));
        }
    }
    if path.join("artisan").is_file() {
        return Invalid::because(
            "This is a Laravel project. Add its server from the settings of its site, with php artisan mcp:start and its name.",
        );
    }
    Invalid::because("There is no server in this folder that Cipi knows how to start. Choose its script, or write the command.")
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use std::fs;

    fn started(path: &Path) -> (String, String, Vec<String>) {
        let found = from_path(path).unwrap().remove(0);
        match found.reach {
            Reach::Command { command, args, .. } => (found.name, command, args),
            Reach::Address { .. } => unreachable!(),
        }
    }

    #[test]
    fn a_script_is_started_by_its_language() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("weather");
        fs::create_dir_all(home.join("dist")).unwrap();
        for (file, name, command) in [
            ("dist/index.js", "weather", "node"),
            ("tides.py", "tides", "python3"),
            ("moon.php", "moon", "php"),
            ("server.ts", "weather", "npx"),
            ("sun.sh", "sun", "sh"),
        ] {
            fs::write(home.join(file), "x").unwrap();
            let (n, c, args) = started(&home.join(file));
            assert_eq!((n.as_str(), c.as_str()), (name, command), "{file}");
            assert!(args.last().unwrap().ends_with(file));
        }
        fs::write(home.join("notes.txt"), "x").unwrap();
        assert!(from_path(&home.join("notes.txt")).is_err());
        assert!(from_path(&home.join("gone.js")).is_err());
    }

    #[test]
    fn python_is_the_one_of_its_folder() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("tides.py"), "x").unwrap();
        fs::create_dir_all(dir.path().join(".venv/bin")).unwrap();
        fs::write(dir.path().join(".venv/bin/python"), "x").unwrap();
        assert!(started(&dir.path().join("tides.py"))
            .1
            .ends_with(".venv/bin/python"));
    }

    #[test]
    fn a_folder_says_what_it_starts() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("mcp-tides");
        fs::create_dir_all(home.join("build")).unwrap();
        assert!(from_path(&home).is_err());
        fs::write(
            home.join("package.json"),
            r#"{"name":"@me/tides-mcp","bin":{"tides":"build/index.js"}}"#,
        )
        .unwrap();
        assert!(from_path(&home).unwrap_err().0.contains("not built yet"));
        fs::write(home.join("build/index.js"), "x").unwrap();
        let (name, command, args) = started(&home);
        assert_eq!((name.as_str(), command.as_str()), ("tides", "node"));
        assert!(args[0].ends_with("build/index.js"));

        let other = dir.path().join("sea");
        fs::create_dir_all(&other).unwrap();
        fs::write(
            other.join("pyproject.toml"),
            "[project]\nname = \"sea-mcp\"\n[project.scripts]\nsea = \"sea:main\"\n",
        )
        .unwrap();
        let (name, command, args) = started(&other);
        assert_eq!(
            (
                name.as_str(),
                command.as_str(),
                args.last().unwrap().as_str()
            ),
            ("sea", "uv", "sea")
        );
    }

    #[test]
    fn a_settings_file_gives_all_it_has() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("claude_desktop_config.json");
        fs::write(&file, r#"{"mcpServers":{"a":{"command":"x"},"b":{"url":"https://b.dev/mcp"}},"theme":"dark"}"#).unwrap();
        assert_eq!(from_path(&file).unwrap().len(), 2);
    }
}
