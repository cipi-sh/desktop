//! Gives the servers to an assistant, in the way each of them takes them. None
//! of it is written in the project, nor in the settings the assistant has in
//! the user's terminal.

use std::path::Path;

use cipi_mcp_client::{CodexHas, Reach};
use serde_json::{json, Map, Value};

use super::super::assistants::{acts, put, Mode};
use crate::error::GuiError;

/// A server with everything in its place, secrets too.
#[derive(Debug, Clone)]
pub struct Ready {
    pub name: String,
    pub reach: Reach,
    /// It is used without asking.
    pub free: bool,
    /// The tools that say they change nothing.
    pub looks: Vec<String>,
}

/// One that the assistant goes without, and why.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Left {
    pub id: String,
    pub name: String,
    pub why: String,
}

/// What an assistant works with in a turn.
#[derive(Debug, Default)]
pub struct Kit {
    pub servers: Vec<Ready>,
    pub left: Vec<Left>,
    /// The names in the `.mcp.json` of the project and of the folders it is
    /// in. Claude Code would start them by itself, without a question: Cipi
    /// gives it the ones the user said yes to. `None` when one of these files
    /// cannot be read here.
    pub in_file: Option<Vec<String>>,
}

impl Kit {
    /// Gives none of them, and says `why`.
    pub fn leave_out(&mut self, why: &str) {
        let out = self.servers.drain(..).map(|s| Left {
            id: s.name.clone(),
            name: s.name,
            why: why.to_owned(),
        });
        self.left.extend(out);
    }
}

/// The settings file Claude Code and Cursor have in common.
fn settings<'a>(servers: impl Iterator<Item = &'a Ready>, cipi: Option<&Path>) -> Value {
    let mut all = Map::new();
    if let Some(program) = cipi {
        all.insert(
            super::super::assistants::CIPI.to_owned(),
            json!({ "command": program, "args": ["mcp"] }),
        );
    }
    for server in servers {
        let entry = cipi_mcp_client::to_entry(&server.reach, |f| f.value.clone());
        all.insert(server.name.clone(), entry);
    }
    json!({ "mcpServers": all })
}

/// The arguments of Claude Code. The servers go in `file`, which only the user
/// can read: on the command line everybody could.
pub fn to_claude(
    kit: &Kit,
    cipi: Option<&Path>,
    mode: Mode,
    file: &Path,
) -> Result<Vec<String>, GuiError> {
    let mut args = Vec::new();
    match &kit.in_file {
        Some(names) if names.is_empty() => {}
        Some(names) => {
            args.push("--settings".to_owned());
            args.push(json!({ "disabledMcpjsonServers": names }).to_string());
        }
        // It may read what Cipi cannot: then it gets nothing but what it is
        // given.
        None => args.push("--strict-mcp-config".to_owned()),
    }
    if kit.servers.is_empty() && cipi.is_none() {
        return Ok(args);
    }
    put(
        file,
        settings(kit.servers.iter(), cipi).to_string().as_bytes(),
    )?;
    args.push("--mcp-config".to_owned());
    args.push(file.to_string_lossy().into_owned());
    for server in kit.servers.iter().filter(|s| s.free) {
        let name = &server.name;
        // A plan changes nothing, here neither.
        if mode == Mode::Plan {
            for tool in server.looks.iter().filter(|t| plain(t)) {
                args.push("--allowedTools".to_owned());
                args.push(format!("mcp__{name}__{tool}"));
            }
        } else {
            args.push("--allowedTools".to_owned());
            args.push(format!("mcp__{name}"));
        }
    }
    Ok(args)
}

fn plain(tool: &str) -> bool {
    tool.chars()
        .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// What a variable with a secret is called on its way to Codex.
const CARRIER: &str = "CIPI_MCP_TOKEN_";

/// The settings of Codex, and the variables with the secrets, which its
/// command line must not show. `has` is what its settings have already.
pub fn to_codex(kit: &Kit, mode: Mode, has: &CodexHas) -> (Vec<String>, Vec<(String, String)>) {
    let mut all = Vec::new();
    let mut carried: Vec<(String, String)> = Vec::new();
    for server in &kit.servers {
        // It cannot ask: without a yes for all it only looks.
        let only = (!(server.free && acts(mode))).then_some(&server.looks);
        if only.is_some_and(Vec::is_empty) {
            continue;
        }
        // Two with one name would be mixed into one that does not work.
        let mut name = server.name.clone();
        if has.servers.contains(&name) {
            all.push(format!("mcp_servers.{name}.enabled=false"));
            name.push_str("-cipi");
        }
        let mut of = |key: &str, value: Value| {
            all.push(format!("mcp_servers.{name}.{key}={}", toml(&value)))
        };
        let mut carry = |value: &str| {
            let name = format!("{CARRIER}{}", carried.len() + 1);
            carried.push((name.clone(), value.to_owned()));
            name
        };
        match &server.reach {
            Reach::Address { url, headers } => {
                of("url", json!(url));
                let named: Map<String, Value> = headers
                    .iter()
                    .filter(|f| !f.value.is_empty())
                    .map(|f| (f.name.clone(), carry(&f.value).into()))
                    .collect();
                if !named.is_empty() {
                    of("env_http_headers", named.into());
                }
            }
            Reach::Command { command, args, env } => {
                let (secret, open): (Vec<_>, Vec<_>) = env
                    .iter()
                    .filter(|f| !f.value.is_empty())
                    .partition(|f| f.secret);
                let open: Map<String, Value> = open
                    .iter()
                    .map(|f| (f.name.clone(), f.value.clone().into()))
                    .collect();
                if secret.is_empty() {
                    of("command", json!(command));
                    of("args", json!(args));
                } else {
                    // Two servers may want another value under the same name.
                    let mut script = String::new();
                    let mut names = Vec::new();
                    for field in &secret {
                        let from = carry(&field.value);
                        script.push_str(&format!(
                            "export {}=\"${from}\"; unset {from}; ",
                            field.name
                        ));
                        names.push(from);
                    }
                    script.push_str("exec \"$@\"");
                    let whole: Vec<&str> = ["-c", &script, "cipi", command]
                        .into_iter()
                        .chain(args.iter().map(String::as_str))
                        .collect();
                    of("command", json!("/bin/sh"));
                    of("args", json!(whole));
                    of("env_vars", json!(names));
                }
                if !open.is_empty() {
                    of("env", open.into());
                }
                of("startup_timeout_sec", json!(60));
            }
        }
        of("default_tools_approval_mode", json!("approve"));
        if let Some(only) = only {
            of("enabled_tools", json!(only));
        }
    }
    if !carried.is_empty() {
        let hide: Vec<&str> = has
            .hidden
            .iter()
            .map(String::as_str)
            .chain(["CIPI_MCP_TOKEN_*"])
            .collect();
        all.push(format!("shell_environment_policy.exclude={}", json!(hide)));
    }
    (all, carried)
}

/// JSON, but for objects, which TOML writes `{"a"="b"}`.
fn toml(value: &Value) -> String {
    match value {
        Value::Object(all) => {
            let pairs: Vec<String> = all
                .iter()
                .map(|(k, v)| format!("{}={}", json!(k), toml(v)))
                .collect();
            format!("{{{}}}", pairs.join(","))
        }
        other => other.to_string(),
    }
}

/// Puts the servers in `folder` as a plugin of Cursor, and returns its
/// arguments. The ones the project itself brings are left to what the user
/// said to Cursor.
pub fn to_cursor(
    kit: &Kit,
    cipi: Option<&Path>,
    mode: Mode,
    folder: &Path,
) -> Result<Vec<String>, GuiError> {
    // It cannot ask, nor be told which tools only look.
    if !acts(mode) {
        return Ok(Vec::new());
    }
    let mut given = kit.servers.iter().filter(|s| s.free).peekable();
    if given.peek().is_none() && cipi.is_none() {
        return Ok(Vec::new());
    }
    put(
        &folder.join(".cursor-plugin/plugin.json"),
        json!({ "name": "cipi", "description": "The MCP servers of Cipi" })
            .to_string()
            .as_bytes(),
    )?;
    put(
        &folder.join("mcp.json"),
        settings(given, cipi).to_string().as_bytes(),
    )?;
    Ok(vec![
        "--plugin-dir".to_owned(),
        folder.to_string_lossy().into_owned(),
    ])
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    fn ready(name: &str, json: &str, free: bool, looks: &[&str]) -> Ready {
        let mut draft = cipi_mcp_client::read(&format!("{{\"{name}\": {json}}}"))
            .unwrap()
            .remove(0);
        draft.name = name.to_owned();
        Ready {
            name: draft.name,
            reach: draft.reach,
            free,
            looks: looks.iter().map(|t| (*t).to_owned()).collect(),
        }
    }
    fn kit() -> Kit {
        Kit {
            servers: vec![
                ready(
                    "sentry",
                    r#"{"url":"https://s.dev/mcp","headers":{"Authorization":"Bearer s3cret"}}"#,
                    false,
                    &["find_issue"],
                ),
                ready(
                    "tool",
                    r#"{"command":"npx","args":["-y","t"],"env":{"API_KEY":"k3y","MODE":"x"}}"#,
                    true,
                    &["look"],
                ),
                ready("blind", r#"{"command":"blind"}"#, false, &[]),
            ],
            left: Vec::new(),
            in_file: Some(vec!["boost".to_owned()]),
        }
    }

    #[test]
    fn claude_gets_a_file_and_asks_for_what_is_not_free() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("run/mcp.json");
        let args = to_claude(&kit(), Some(Path::new("/opt/cipi-local")), Mode::Ask, &file).unwrap();
        let line = args.join(" ");
        assert!(line.contains(r#"--settings {"disabledMcpjsonServers":["boost"]}"#));
        assert!(line.contains("--allowedTools mcp__tool") && !line.contains("mcp__sentry"));
        assert!(!line.contains("s3cret") && !line.contains("k3y"));
        let written: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        assert_eq!(
            written["mcpServers"]["sentry"]["headers"]["Authorization"],
            "Bearer s3cret"
        );
        assert_eq!(written["mcpServers"]["cipi"]["args"], json!(["mcp"]));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(file.metadata().unwrap().permissions().mode() & 0o777, 0o600);
        }
        let plan = to_claude(&kit(), None, Mode::Plan, &file)
            .unwrap()
            .join(" ");
        assert!(plan.contains("--allowedTools mcp__tool__look") && !plan.ends_with("mcp__tool"));
        // With nothing to give, what the project brings is still not started.
        let none = Kit {
            in_file: Some(vec!["boost".to_owned()]),
            ..Kit::default()
        };
        assert_eq!(to_claude(&none, None, Mode::Ask, &file).unwrap().len(), 2);
        let unread = Kit {
            in_file: None,
            ..Kit::default()
        };
        assert_eq!(
            to_claude(&unread, None, Mode::Ask, &file).unwrap(),
            ["--strict-mcp-config"]
        );
    }

    #[test]
    fn codex_gets_no_secret_on_its_command_line() {
        let has = CodexHas {
            servers: vec!["tool".to_owned()],
            hidden: vec!["MINE_*".to_owned()],
        };
        let (settings, carried) = to_codex(&kit(), Mode::Edit, &has);
        let all = settings.join("\n");
        assert!(!all.contains("s3cret") && !all.contains("k3y"));
        assert!(all.contains(
            r#"mcp_servers.sentry.env_http_headers={"Authorization"="CIPI_MCP_TOKEN_1"}"#
        ));
        assert!(all.contains(r#"mcp_servers.sentry.enabled_tools=["find_issue"]"#));
        assert!(
            all.contains(r#"mcp_servers.tool-cipi.env={"MODE"="x"}"#)
                && !all.contains("tool-cipi.enabled_tools")
        );
        assert!(all.contains("mcp_servers.tool.enabled=false"));
        assert!(all.contains(
            r#"export API_KEY=\"$CIPI_MCP_TOKEN_2\"; unset CIPI_MCP_TOKEN_2; exec \"$@\""#
        ));
        assert!(all.contains(r#"shell_environment_policy.exclude=["MINE_*","CIPI_MCP_TOKEN_*"]"#));
        assert!(!all.contains("blind"));
        assert_eq!(
            carried[0],
            ("CIPI_MCP_TOKEN_1".to_owned(), "Bearer s3cret".to_owned())
        );
        // When it may not act, what is free only looks too.
        let looks = to_codex(&kit(), Mode::Ask, &CodexHas::default())
            .0
            .join("\n");
        assert!(looks.contains(r#"mcp_servers.tool.enabled_tools=["look"]"#));
    }

    #[test]
    fn cursor_gets_what_is_free_when_it_may_act() {
        let dir = tempfile::tempdir().unwrap();
        for (mode, count) in [
            (Mode::Plan, 0),
            (Mode::Ask, 0),
            (Mode::Edit, 2),
            (Mode::Auto, 2),
        ] {
            assert_eq!(
                to_cursor(&kit(), None, mode, dir.path()).unwrap().len(),
                count
            );
        }
        let written = std::fs::read_to_string(dir.path().join("mcp.json")).unwrap();
        assert!(written.contains("k3y") && !written.contains("sentry"));
    }
}
