//! A server in one file: `.mcpb`, or `.dxt` as it was called before. It is a
//! ZIP with the server in it and a `manifest.json` that says how it starts and
//! what it has to be given.

use std::fs::File;
use std::io::Read;
use std::path::{Component, Path};

use serde_json::{Map, Value};
use zip::ZipArchive;

use crate::model::{name_from, placeholders, Draft, Field, Invalid, Reach};

/// All of it, unpacked. Servers that bring their own libraries are large.
const MAX: u64 = 512 * 1024 * 1024;
const MAX_FILES: usize = 60_000;

fn broken(why: impl std::fmt::Display) -> Invalid {
    Invalid(format!("This bundle cannot be opened: {why}."))
}

/// Unpacks the bundle at `file` in `into`, a folder that is not there yet, and
/// says how its server starts.
pub fn unpack(file: &Path, into: &Path) -> Result<Draft, Invalid> {
    let mut zip = ZipArchive::new(File::open(file).map_err(broken)?).map_err(broken)?;
    let manifest: Value = {
        let inside = zip
            .by_name("manifest.json")
            .map_err(|_| broken("there is no manifest.json in it"))?;
        let mut text = String::new();
        inside
            .take(1024 * 1024)
            .read_to_string(&mut text)
            .map_err(broken)?;
        serde_json::from_str(&text).map_err(broken)?
    };
    let draft = describe(&manifest, into)?;
    if zip.len() > MAX_FILES {
        return Err(broken("it has too many files"));
    }
    std::fs::create_dir_all(into).map_err(broken)?;
    if let Err(e) = extract(&mut zip, into) {
        let _ = std::fs::remove_dir_all(into);
        return Err(e);
    }
    Ok(draft)
}

fn extract(zip: &mut ZipArchive<File>, into: &Path) -> Result<(), Invalid> {
    let mut left = MAX;
    for at in 0..zip.len() {
        let mut item = zip.by_index(at).map_err(broken)?;
        // Nothing leaves the folder, by its path or by a link.
        let inside = item
            .enclosed_name()
            .filter(|_| item.name().is_ok_and(|n| !n.starts_with(['/', '\\'])))
            .filter(|p| p.components().all(|c| matches!(c, Component::Normal(_))));
        let Some(inside) = inside else {
            return Err(broken("a file in it would go somewhere else"));
        };
        let path = into.join(inside);
        if item.is_dir() {
            std::fs::create_dir_all(&path).map_err(broken)?;
            continue;
        }
        if item.is_symlink() {
            continue;
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(broken)?;
        }
        let mut out = File::create(&path).map_err(broken)?;
        // What it says it is long is not to be trusted.
        let written = std::io::copy(&mut item.by_ref().take(left + 1), &mut out).map_err(broken)?;
        left = left
            .checked_sub(written)
            .ok_or_else(|| broken("it is too large"))?;
        #[cfg(unix)]
        if let Some(mode) = item.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            let mode = 0o600 | (mode & 0o100);
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode))
                .map_err(broken)?;
        }
    }
    Ok(())
}

fn platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    }
}

/// The server a manifest describes, whose files are in `home`.
fn describe(manifest: &Value, home: &Path) -> Result<Draft, Invalid> {
    let platforms = manifest
        .pointer("/compatibility/platforms")
        .and_then(Value::as_array);
    if platforms.is_some_and(|all| !all.iter().any(|p| p == platform())) {
        return Err(broken("it is not made for this system"));
    }
    let server = manifest
        .get("server")
        .ok_or_else(|| broken("its manifest.json names no server"))?;
    let config = server.get("mcp_config").unwrap_or(&Value::Null);
    let over = config.pointer(&format!("/platform_overrides/{}", platform()));
    let pick = |key: &str| over.and_then(|o| o.get(key)).or_else(|| config.get(key));

    let entry = server.get("entry_point").and_then(Value::as_str);
    let kind = server
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let here = |text: &str| known(text, home);
    let command = match (pick("command").and_then(Value::as_str), kind, entry) {
        (Some(command), _, _) => here(command),
        (None, "node", Some(_)) => "node".to_owned(),
        (None, "python", Some(_)) => "python3".to_owned(),
        (None, "uv", Some(_)) => "uv".to_owned(),
        (None, _, Some(entry)) => here(&format!("${{__dirname}}/{entry}")),
        _ => return Err(broken("its manifest.json does not say what to start")),
    };
    let args: Vec<String> = match (pick("args").and_then(Value::as_array), entry) {
        (Some(all), _) => all.iter().filter_map(Value::as_str).map(here).collect(),
        (None, Some(entry)) if matches!(kind, "node" | "python") => {
            vec![here(&format!("${{__dirname}}/{entry}"))]
        }
        (None, Some(entry)) if kind == "uv" => ["run", "--directory"]
            .iter()
            .map(|a| (*a).to_owned())
            .chain([home.to_string_lossy().into_owned(), entry.to_owned()])
            .collect(),
        _ => Vec::new(),
    };

    let empty = Map::new();
    let asks = manifest
        .get("user_config")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let mut env: Vec<Field> = Vec::new();
    for (name, value) in pick("env").and_then(Value::as_object).into_iter().flatten() {
        let text = here(value.as_str().unwrap_or_default());
        let asked = text
            .strip_prefix("${user_config.")
            .and_then(|t| t.strip_suffix('}'))
            .and_then(|key| Some((key, asks.get(key)?)));
        env.push(match asked {
            Some((key, about)) => asked_for(name, key, about, home),
            None => Field::found(name, &text),
        });
    }
    // What goes in an argument, or in part of a value, is a variable too.
    let mut args = args;
    for (key, about) in asks {
        let mark = format!("${{user_config.{key}}}");
        let variable = key
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() {
                    c.to_ascii_uppercase()
                } else {
                    '_'
                }
            })
            .collect::<String>();
        let mut used = false;
        for text in args.iter_mut().chain(env.iter_mut().map(|f| &mut f.value)) {
            if text.contains(&mark) {
                *text = text.replace(&mark, &format!("${{{variable}}}"));
                used = true;
            }
        }
        if used && !env.iter().any(|f| f.name == variable) {
            env.push(asked_for(&variable, key, about, home));
        }
    }
    if let Some(unknown) = args
        .iter()
        .flat_map(|a| placeholders(a))
        .find(|p| p.starts_with("user_config."))
    {
        return Err(broken(format!(
            "it uses {unknown}, which it does not explain"
        )));
    }
    Ok(Draft {
        name: name_from(
            manifest
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("server"),
        ),
        reach: Reach::Command { command, args, env },
    })
}

fn known(text: &str, home: &Path) -> String {
    let user = std::env::var("HOME").unwrap_or_default();
    text.replace("${__dirname}", &home.to_string_lossy())
        .replace("${HOME}", &user)
        .replace("${DESKTOP}", &format!("{user}/Desktop"))
        .replace("${DOCUMENTS}", &format!("{user}/Documents"))
        .replace("${DOWNLOADS}", &format!("{user}/Downloads"))
        .replace("${pathSeparator}", "/")
        .replace("${/}", "/")
}

fn asked_for(name: &str, key: &str, about: &Value, home: &Path) -> Field {
    let text = |k: &str| about.get(k).and_then(Value::as_str).map(str::to_owned);
    let usual = match about.get("default") {
        Some(Value::String(s)) => known(s, home),
        Some(Value::Array(all)) => all
            .first()
            .and_then(Value::as_str)
            .map(|s| known(s, home))
            .unwrap_or_default(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    };
    Field {
        name: name.to_owned(),
        value: usual,
        secret: about
            .get("sensitive")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        label: text("title").or_else(|| Some(key.to_owned())),
        hint: text("description"),
        optional: !about
            .get("required")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    const MANIFEST: &str = r#"{"manifest_version": "0.3", "name": "tides-mcp", "version": "1.0.0", "description": "Tides",
        "server": {"type": "node", "entry_point": "server/index.js", "mcp_config": {"command": "node",
            "args": ["${__dirname}/server/index.js", "--port=${user_config.port}"], "env": {"TIDES_KEY": "${user_config.api_key}", "MODE": "quiet"}}},
        "user_config": {"api_key": {"type": "string", "title": "API key", "description": "From tides.dev", "sensitive": true, "required": true},
            "port": {"type": "number", "title": "Port", "default": 9}}}"#;

    fn zip(files: &[(&str, &str)]) -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tides.mcpb");
        let mut zip = ZipWriter::new(File::create(&path).unwrap());
        for (name, text) in files {
            zip.start_file(*name, SimpleFileOptions::default().unix_permissions(0o755))
                .unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        (dir, path)
    }

    #[test]
    fn a_bundle_says_what_it_needs() {
        let (dir, path) = zip(&[("manifest.json", MANIFEST), ("server/index.js", "hi")]);
        let into = dir.path().join("here");
        let found = unpack(&path, &into).unwrap();
        assert_eq!(found.name, "tides");
        assert_eq!(
            std::fs::read_to_string(into.join("server/index.js")).unwrap(),
            "hi"
        );
        let Reach::Command { command, args, env } = found.reach else {
            unreachable!()
        };
        assert_eq!(command, "node");
        assert_eq!(
            args,
            [
                into.join("server/index.js").to_string_lossy().into_owned(),
                "--port=${PORT}".to_owned()
            ]
        );
        let by = |name: &str| env.iter().find(|f| f.name == name).unwrap();
        assert!(by("TIDES_KEY").secret && !by("TIDES_KEY").optional);
        assert_eq!(by("TIDES_KEY").label.as_deref(), Some("API key"));
        assert_eq!(
            (by("PORT").value.as_str(), by("PORT").optional),
            ("9", true)
        );
        assert_eq!(by("MODE").value, "quiet");
    }

    #[test]
    fn nothing_leaves_its_folder() {
        for bad in ["../out.js", "/tmp/out.js", "a/../../out.js"] {
            let (dir, path) = zip(&[("manifest.json", MANIFEST), (bad, "x")]);
            let into = dir.path().join("here");
            assert!(unpack(&path, &into).is_err(), "{bad}");
            assert!(
                !dir.path().join("out.js").exists() && !into.exists(),
                "{bad}"
            );
        }
    }

    #[test]
    fn a_bundle_for_another_system_is_refused() {
        let other = MANIFEST.replacen('{', r#"{"compatibility": {"platforms": ["win32"]}, "#, 1);
        let (dir, path) = zip(&[("manifest.json", &other)]);
        let said = unpack(&path, &dir.path().join("here")).unwrap_err().0;
        assert!(said.contains("not made for this system"), "{said}");
        let (dir, path) = zip(&[("readme.md", "x")]);
        assert!(unpack(&path, &dir.path().join("here")).is_err());
    }
}
