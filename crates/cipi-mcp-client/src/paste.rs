//! Reads a server from what its page says to copy: an address, a command, the
//! command that adds it to some assistant, or a piece of a settings file.

use serde_json::{Map, Value};
use url::Url;

use crate::model::{name_from, Draft, Field, Invalid, Reach, Values};

/// The names under which settings files keep their servers.
const SHELVES: [&str; 5] = [
    "mcpServers",
    "servers",
    "mcp_servers",
    "context_servers",
    "mcp",
];

/// Every server in `text`.
pub fn read(text: &str) -> Result<Vec<Draft>, Invalid> {
    let text = unfenced(text);
    if text.is_empty() {
        return Invalid::because("Paste an address, a command or a piece of JSON.");
    }
    let found = if text.starts_with(['{', '"']) {
        from_json(text)?
    } else if text.contains("[mcp_servers") {
        from_toml(text)?
    } else if !text.contains(char::is_whitespace) && text.contains("://") {
        vec![from_url(text, Vec::new())]
    } else {
        vec![from_line(text)?]
    };
    if found.is_empty() {
        return Invalid::because("There is no MCP server in this.");
    }
    Ok(found)
}

/// What is between the fences of Markdown, or after the `$` of a terminal.
fn unfenced(text: &str) -> &str {
    let mut text = text.trim();
    if let Some(inside) = text.strip_prefix("```") {
        let inside = inside.split_once('\n').map_or(inside, |(_, rest)| rest);
        text = inside.trim_end().trim_end_matches('`').trim();
    }
    text.strip_prefix("$ ").unwrap_or(text).trim()
}

fn from_json(text: &str) -> Result<Vec<Draft>, Invalid> {
    // `"sentry": { … }` is what many pages show.
    let whole = if text.starts_with('"') {
        format!("{{{}}}", text.trim_end_matches(','))
    } else {
        text.to_owned()
    };
    let value: Value = serde_json::from_str(&whole)
        .or_else(|_| serde_json::from_str(&tidy(&whole)))
        .map_err(|e| Invalid(format!("This JSON cannot be read: {e}.")))?;
    Ok(entries(&value))
}

/// JSON without the comments and the last commas people leave in it.
fn tidy(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let (mut quoted, mut escaped) = (false, false);
    while let Some(c) = chars.next() {
        if quoted {
            out.push(c);
            quoted = escaped || c != '"';
            escaped = !escaped && c == '\\';
            continue;
        }
        match (c, chars.peek()) {
            ('/', Some('/')) => {
                while chars.peek().is_some_and(|c| *c != '\n') {
                    chars.next();
                }
            }
            ('/', Some('*')) => {
                chars.next();
                let mut before = ' ';
                for c in chars.by_ref() {
                    if before == '*' && c == '/' {
                        break;
                    }
                    before = c;
                }
            }
            ('}' | ']', _) => {
                let kept = out.trim_end().trim_end_matches(',').len();
                out.truncate(kept);
                out.push(c);
            }
            _ => {
                quoted = c == '"';
                out.push(c);
            }
        }
    }
    out
}

fn from_toml(text: &str) -> Result<Vec<Draft>, Invalid> {
    let value: toml::Value = toml::from_str(text)
        .map_err(|e| Invalid(format!("This TOML cannot be read: {}.", e.message())))?;
    serde_json::to_value(value)
        .map(|v| entries(&v))
        .map_err(|e| Invalid(e.to_string()))
}

/// The servers of a settings file, whoever's it is: under one of the names it
/// keeps them, or the object itself.
pub fn entries(value: &Value) -> Vec<Draft> {
    let Some(all) = value.as_object() else {
        return Vec::new();
    };
    if let Some(one) = entry("", all) {
        return vec![one];
    }
    let shelf = SHELVES
        .iter()
        .find_map(|name| all.get(*name).and_then(Value::as_object));
    shelf
        .unwrap_or(all)
        .iter()
        .filter_map(|(name, v)| entry(name, v.as_object()?))
        .collect()
}

/// One server as a settings file writes it, for who brings it here: what only
/// stands for a value is left empty.
pub fn entry(name: &str, of: &Map<String, Value>) -> Option<Draft> {
    entry_with(name, of, Values::Pasted)
}

pub(crate) fn entry_with(name: &str, of: &Map<String, Value>, values: Values) -> Option<Draft> {
    let text = |key: &str| of.get(key).and_then(Value::as_str);
    let list = |v: Option<&Value>| -> Vec<String> {
        v.and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|a| {
                a.as_str()
                    .map(str::to_owned)
                    .or_else(|| Some(a.to_string()))
            })
            .collect()
    };
    let fields = |keys: [&str; 2]| -> Vec<Field> {
        keys.iter()
            .find_map(|key| of.get(*key).and_then(Value::as_object))
            .into_iter()
            .flatten()
            .map(|(k, v)| {
                let value = v.as_str().map_or_else(|| v.to_string(), str::to_owned);
                values.field(k, &value)
            })
            .collect()
    };
    let mut found = if let Some(url) = ["url", "serverUrl", "httpUrl", "uri"]
        .iter()
        .find_map(|k| text(k))
    {
        let mut headers = fields(["headers", "http_headers"]);
        // Codex names the variables the values are in.
        if text("bearer_token_env_var").is_some() {
            headers.push(Field::found("Authorization", ""));
        }
        for (header, _) in of
            .get("env_http_headers")
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
        {
            headers.push(Field::found(header, ""));
        }
        from_url(url, headers)
    } else {
        let (command, args) = match of.get("command")? {
            Value::String(command) => (command.clone(), list(of.get("args"))),
            Value::Array(_) => {
                let mut all = list(of.get("command")).into_iter();
                (all.next()?, all.collect())
            }
            // Zed: { "command": { "path": …, "args": … } }
            Value::Object(inner) => (
                inner.get("path")?.as_str()?.to_owned(),
                list(inner.get("args")),
            ),
            _ => return None,
        };
        let mut env = fields(["env", "environment"]);
        for name in list(of.get("env_vars")) {
            env.push(Field::found(&name, ""));
        }
        from_command(command, args, env)
    };
    if !name.is_empty() {
        name.clone_into(&mut found.name);
    }
    Some(found)
}

/// `draft` as the `.mcp.json` of a project has it. `value` gives what is
/// written for a field.
pub fn to_entry(reach: &Reach, value: impl Fn(&Field) -> String) -> Value {
    let map = |fields: &[Field]| -> Map<String, Value> {
        fields
            .iter()
            .map(|f| (f.name.clone(), Value::String(value(f))))
            .collect()
    };
    let mut out = Map::new();
    match reach {
        Reach::Command { command, args, env } => {
            out.insert("command".to_owned(), command.as_str().into());
            out.insert("args".to_owned(), args.clone().into());
            if !env.is_empty() {
                out.insert("env".to_owned(), map(env).into());
            }
        }
        Reach::Address { url, headers } => {
            out.insert("type".to_owned(), "http".into());
            out.insert("url".to_owned(), url.as_str().into());
            if !headers.is_empty() {
                out.insert("headers".to_owned(), map(headers).into());
            }
        }
    }
    Value::Object(out)
}

fn from_url(url: &str, headers: Vec<Field>) -> Draft {
    Draft {
        name: name_of_host(url),
        reach: Reach::Address {
            url: url.trim().to_owned(),
            headers,
        },
    }
}

/// `https://mcp.sentry.dev/mcp` is `sentry`.
fn name_of_host(url: &str) -> String {
    let parsed = Url::parse(url).ok();
    let host = parsed.as_ref().and_then(Url::host_str).unwrap_or_default();
    if host == "api.githubcopilot.com" {
        return "github".to_owned();
    }
    let mut labels: Vec<&str> = host.split('.').collect();
    if labels.len() > 1 {
        labels.pop();
    }
    let own = labels
        .iter()
        .rev()
        .find(|l| !matches!(**l, "mcp" | "api" | "www" | "docs" | "co" | "com"));
    name_from(own.or(labels.last()).copied().unwrap_or_default())
}

/// A line for a terminal.
fn from_line(line: &str) -> Result<Draft, Invalid> {
    let line = line.replace("\\\n", " ");
    if line.trim().contains('\n') {
        return Invalid::because("Paste one command at a time.");
    }
    let mut words = shell_words::split(&line)
        .map_err(|_| Invalid("A quote in this command is not closed.".to_owned()))?;
    let mut env = Vec::new();
    while let Some((name, value)) = words.first().and_then(|w| assignment(w)) {
        env.push(Field::found(&name, &value));
        words.remove(0);
    }
    if words.is_empty() {
        return Invalid::because("There is no command in this.");
    }
    let program = words.first().map(|w| program_of(w)).unwrap_or_default();
    // `code --add-mcp '{…}'`
    if let Some(at) = words.iter().position(|w| w == "--add-mcp") {
        let json = words.get(at + 1).map(String::as_str).unwrap_or_default();
        return from_json(json)?
            .into_iter()
            .next()
            .ok_or_else(|| Invalid("There is no MCP server in this.".to_owned()));
    }
    let adds = words.iter().skip(1).take(4).any(|w| w == "mcp")
        && words.iter().skip(2).take(4).any(|w| w.starts_with("add"));
    if adds
        && matches!(
            program,
            "claude" | "codex" | "gemini" | "cursor-agent" | "agent"
        )
    {
        return added(&words, env);
    }
    let mut words = words.into_iter();
    let command = words.next().unwrap_or_default();
    Ok(from_command(command, words.collect(), env))
}

fn program_of(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn assignment(word: &str) -> Option<(String, String)> {
    let (name, value) = word.split_once('=')?;
    let plain = !name.is_empty()
        && !name.starts_with(|c: char| c.is_ascii_digit())
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    plain.then(|| (name.to_owned(), value.to_owned()))
}

/// `claude mcp add --transport http sentry https://mcp.sentry.dev/mcp`, and the
/// same of the others.
fn added(words: &[String], mut env: Vec<Field>) -> Result<Draft, Invalid> {
    let start = words
        .iter()
        .position(|w| w.starts_with("add"))
        .map_or(words.len(), |at| at + 1);
    let as_json = words.get(start - 1).is_some_and(|w| w == "add-json");
    let mut rest = words.iter().skip(start).peekable();
    let mut headers = Vec::new();
    let mut plain: Vec<String> = Vec::new();
    let mut url = None;
    while let Some(word) = rest.next() {
        if word == "--" {
            plain.extend(rest.by_ref().cloned());
            break;
        }
        let (flag, glued) = match word.split_once('=') {
            Some((flag, value)) if flag.starts_with("--") => (flag, Some(value.to_owned())),
            _ => (word.as_str(), None),
        };
        // After the name and the command, what follows is the command's.
        if !flag.starts_with('-') || plain.len() >= 2 {
            plain.push(word.clone());
            continue;
        }
        let mut value = || {
            glued
                .clone()
                .or_else(|| rest.next().cloned())
                .unwrap_or_default()
        };
        match flag {
            "-e" | "--env" => {
                let first = value();
                env.extend(assignment(&first).map(|(k, v)| Field::found(&k, &v)));
                while let Some((k, v)) = rest.peek().and_then(|w| assignment(w)) {
                    env.push(Field::found(&k, &v));
                    rest.next();
                }
            }
            "-H" | "--header" => headers.extend(header(&value())),
            "--url" => url = Some(value()),
            "--bearer-token-env-var" => {
                value();
                headers.push(Field::found("Authorization", ""));
            }
            "-t" | "--transport" | "-s" | "--scope" | "--type" => {
                value();
            }
            _ => {}
        }
    }
    let mut plain = plain.into_iter();
    let name = plain.next().unwrap_or_default();
    let first = url.or_else(|| plain.next()).unwrap_or_default();
    let mut found = if as_json {
        from_json(&first)?
            .into_iter()
            .next()
            .ok_or_else(|| Invalid("There is no MCP server in this.".to_owned()))?
    } else if first.starts_with("http://") || first.starts_with("https://") {
        from_url(&first, headers)
    } else if first.is_empty() {
        return Invalid::because("This command does not say how the server starts.");
    } else {
        from_command(first, plain.collect(), env)
    };
    if !name.is_empty() {
        found.name = name;
    }
    Ok(found)
}

fn header(text: &str) -> Option<Field> {
    let (name, value) = text.split_once(':')?;
    Some(Field::found(name, value))
}

pub(crate) fn from_command(command: String, args: Vec<String>, env: Vec<Field>) -> Draft {
    if let Some(bridged) = bridged(&args) {
        return bridged;
    }
    Draft {
        name: name_of_command(&command, &args),
        reach: Reach::Command { command, args, env },
    }
}

/// `npx mcp-remote https://…` only brings an address to a program that knows
/// commands: the address is enough.
fn bridged(args: &[String]) -> Option<Draft> {
    let at = args
        .iter()
        .position(|a| a == "mcp-remote" || a.starts_with("mcp-remote@"))?;
    let rest = args.get(at + 1..)?;
    let url = rest.iter().find(|a| a.contains("://"))?;
    let headers = rest
        .iter()
        .zip(rest.iter().skip(1))
        .filter(|(flag, _)| *flag == "--header")
        .filter_map(|(_, value)| header(value))
        .collect();
    Some(from_url(url, headers))
}

fn name_of_command(command: &str, args: &[String]) -> String {
    let program = program_of(command);
    let plain = || args.iter().filter(|a| !a.starts_with('-'));
    let what = match program {
        "npx" | "bunx" | "uvx" | "pipx" => plain().find(|a| *a != "run" && *a != "dlx"),
        "pnpm" | "yarn" | "npm" | "uv" | "bun" => plain().find(|a| {
            !matches!(a.as_str(), "dlx" | "exec" | "run" | "x" | "tool") && !a.starts_with('/')
        }),
        // Its image is the first word that is no option, nor the value of one.
        "docker" | "podman" => args
            .iter()
            .zip(std::iter::once("").chain(args.iter().map(String::as_str)))
            .skip_while(|(a, _)| *a != "run")
            .skip(1)
            .find(|(a, before)| {
                let valued = [
                    "-e",
                    "-v",
                    "--env",
                    "--volume",
                    "--name",
                    "--network",
                    "-p",
                    "--mount",
                ];
                !a.starts_with('-') && !valued.contains(before)
            })
            .map(|(a, _)| a),
        "php" if args.iter().any(|a| a == "boost:mcp") => return "laravel-boost".to_owned(),
        "php" if args.iter().any(|a| a == "mcp:start") => args.last(),
        "node" | "python" | "python3" | "php" | "ruby" | "deno" | "bash" | "sh" => plain().next(),
        _ => None,
    };
    let Some(what) = what else {
        return name_from(program);
    };
    // A script called after nothing takes the name of its folder.
    let stem = [
        ".js", ".mjs", ".cjs", ".ts", ".mts", ".py", ".php", ".rb", ".sh",
    ]
    .iter()
    .find_map(|end| what.strip_suffix(end));
    match stem {
        None => name_from(what),
        Some(stem) => stem
            .rsplit('/')
            .find(|part| {
                !matches!(
                    *part,
                    "" | "."
                        | "index"
                        | "main"
                        | "server"
                        | "dist"
                        | "build"
                        | "src"
                        | "bin"
                        | "out"
                )
            })
            .map_or_else(|| "server".to_owned(), name_from),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn one(text: &str) -> Draft {
        let mut found = read(text).unwrap();
        assert_eq!(found.len(), 1, "{text}");
        found.remove(0)
    }
    fn command(draft: &Draft) -> (String, String) {
        match &draft.reach {
            Reach::Command { command, args, .. } => (command.clone(), args.join(" ")),
            Reach::Address { .. } => unreachable!("{draft:?}"),
        }
    }
    fn url(draft: &Draft) -> &str {
        match &draft.reach {
            Reach::Address { url, .. } => url,
            Reach::Command { .. } => unreachable!("{draft:?}"),
        }
    }

    #[test]
    fn reads_an_address() {
        for (text, name) in [
            ("https://mcp.sentry.dev/mcp", "sentry"),
            ("  https://mcp.linear.app/mcp \n", "linear"),
            ("https://api.githubcopilot.com/mcp/", "github"),
            ("https://docs.mcp.cloudflare.com/mcp", "cloudflare"),
            ("https://nightwatch.laravel.com/mcp", "laravel"),
            ("http://shop.test/mcp", "shop"),
            ("http://localhost:3000/mcp", "localhost"),
        ] {
            let found = one(text);
            assert_eq!(found.name, name);
            assert_eq!(url(&found), text.trim());
        }
    }

    #[test]
    fn reads_the_settings_of_every_program() {
        let claude = r#"{"mcpServers": {"sentry": {"type": "http", "url": "https://mcp.sentry.dev/mcp", "headers": {"Authorization": "Bearer <token>"}}, "git": {"command": "uvx", "args": ["mcp-server-git"], "env": {"LOG": "1", "GIT_TOKEN": "abc"}}}}"#;
        let found = read(claude).unwrap();
        assert_eq!(found.len(), 2);
        let sentry = found.iter().find(|d| d.name == "sentry").unwrap();
        assert_eq!(sentry.reach.fields()[0].value, "");
        assert!(sentry.reach.fields()[0].secret);
        let git = found.iter().find(|d| d.name == "git").unwrap();
        assert!(git
            .reach
            .fields()
            .iter()
            .any(|f| f.name == "GIT_TOKEN" && f.secret && f.value == "abc"));
        assert!(git
            .reach
            .fields()
            .iter()
            .any(|f| f.name == "LOG" && !f.secret));

        let code = r#"{ // from the docs
            "servers": { "github": { "type": "http", "url": "https://api.githubcopilot.com/mcp/", }, },
        }"#;
        assert_eq!(one(code).name, "github");
        let bare = r#""playwright": { "command": "npx", "args": ["@playwright/mcp@latest"] },"#;
        assert_eq!(one(bare).name, "playwright");
        let alone = r#"{"command": "npx", "args": ["-y", "@upstash/context7-mcp"]}"#;
        assert_eq!(one(alone).name, "context7");
        let codex = "[mcp_servers.docs]\ncommand = \"npx\"\nargs = [\"-y\", \"docs-mcp\"]\nenv_vars = [\"DOCS_KEY\"]\n\n[mcp_servers.figma]\nurl = \"https://mcp.figma.com/mcp\"\nbearer_token_env_var = \"FIGMA\"\n";
        let found = read(codex).unwrap();
        assert_eq!(found.len(), 2);
        assert!(found
            .iter()
            .all(|d| d.reach.fields().len() == 1 && d.reach.fields()[0].secret));
        let opencode = r#"{"mcp": {"x": {"type": "local", "command": ["bun", "x", "my-mcp"]}}}"#;
        assert_eq!(
            command(&one(opencode)),
            ("bun".to_owned(), "x my-mcp".to_owned())
        );
    }

    #[test]
    fn a_slash_in_a_text_is_no_comment() {
        let found = one(
            r#"{"a": {"url": "https://x.dev/mcp", /* here */ "headers": {"X-A": "say \"//\""}}}"#,
        );
        assert_eq!(url(&found), "https://x.dev/mcp");
        assert_eq!(found.reach.fields()[0].value, "say \"//\"");
    }

    #[test]
    fn reads_the_commands_that_add_one() {
        let found = one("claude mcp add --transport http sentry https://mcp.sentry.dev/mcp --header \"X-Org: acme\"");
        assert_eq!(
            (found.name.as_str(), url(&found)),
            ("sentry", "https://mcp.sentry.dev/mcp")
        );

        let found = one("claude mcp add --scope user --env AIRTABLE_API_KEY=YOUR_KEY airtable -- npx -y airtable-mcp-server --read-only");
        assert_eq!(found.name, "airtable");
        assert_eq!(command(&found).1, "-y airtable-mcp-server --read-only");
        assert_eq!(found.reach.fields()[0].value, "");

        let found =
            one("claude mcp add chrome-devtools --scope user npx chrome-devtools-mcp@latest");
        assert_eq!(
            command(&found),
            ("npx".to_owned(), "chrome-devtools-mcp@latest".to_owned())
        );

        let found = one("claude mcp add -s local -t stdio laravel-boost php artisan boost:mcp");
        assert_eq!(
            command(&found),
            ("php".to_owned(), "artisan boost:mcp".to_owned())
        );

        let found = one("codex mcp add figma --url https://mcp.figma.com/mcp --bearer-token-env-var FIGMA_TOKEN");
        assert_eq!(url(&found), "https://mcp.figma.com/mcp");
        assert_eq!(found.reach.fields()[0].name, "Authorization");

        let found = one(
            r#"claude mcp add-json weather '{"type":"http","url":"https://api.weather.com/mcp"}'"#,
        );
        assert_eq!(
            (found.name.as_str(), url(&found)),
            ("weather", "https://api.weather.com/mcp")
        );

        let found = one(
            r#"code --add-mcp '{"name":"playwright","command":"npx","args":["@playwright/mcp@latest"]}'"#,
        );
        assert_eq!(found.name, "playwright");
    }

    #[test]
    fn reads_a_plain_command() {
        for (text, name) in [
            (
                "npx -y @modelcontextprotocol/server-filesystem ~/Sites",
                "filesystem",
            ),
            ("$ uvx mcp-server-fetch", "fetch"),
            ("php artisan boost:mcp", "laravel-boost"),
            ("php artisan mcp:start weather", "weather"),
            (
                "docker run -i --rm -e GITHUB_TOKEN ghcr.io/github/github-mcp-server",
                "github",
            ),
            ("node /home/me/weather/dist/index.js", "weather"),
            ("python3 server.py", "server"),
            ("/usr/local/bin/my-mcp --flag", "my"),
        ] {
            assert_eq!(one(text).name, name, "{text}");
        }
        let with = one("API_KEY=abc LEVEL=2 npx thing");
        assert_eq!(with.reach.fields().len(), 2);
        assert!(with.reach.fields()[0].secret && !with.reach.fields()[1].secret);
        assert_eq!(one("```bash\nnpx -y thing\n```").name, "thing");
    }

    #[test]
    fn a_bridge_to_an_address_is_the_address() {
        let found = one("npx -y mcp-remote@latest https://mcp.notion.com/mcp --header \"X-A: b\"");
        assert_eq!(
            (found.name.as_str(), url(&found)),
            ("notion", "https://mcp.notion.com/mcp")
        );
        assert_eq!(found.reach.fields()[0].name, "X-A");
    }

    #[test]
    fn says_what_is_wrong() {
        for bad in ["", "{", "{}", "{\"a\": 1}", "npx \"open", "one\ntwo"] {
            assert!(read(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn writes_what_it_reads() {
        let first = one(
            r#"{"mcpServers": {"a": {"command": "npx", "args": ["x"], "env": {"TOKEN": "t"}}}}"#,
        );
        let written = to_entry(&first.reach, |f| {
            if f.secret {
                format!("${{{}}}", f.name)
            } else {
                f.value.clone()
            }
        });
        assert_eq!(
            written.to_string(),
            r#"{"args":["x"],"command":"npx","env":{"TOKEN":"${TOKEN}"}}"#
        );
        let again = entry("a", written.as_object().unwrap()).unwrap();
        assert_eq!(again.reach.fields()[0].value, "");
    }
}
