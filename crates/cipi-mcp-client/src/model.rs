//! What an MCP server is, before anybody runs it.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use url::{Host, Url};

/// Why something is not an MCP server. The message is for the person who gave
/// it.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct Invalid(pub String);

impl Invalid {
    pub(crate) fn because<T>(why: impl Into<String>) -> Result<T, Self> {
        Err(Self(why.into()))
    }
}

/// A value a server needs: a variable of a command, or a header of an address.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Field {
    /// `GITHUB_TOKEN`, or `Authorization`.
    pub name: String,
    /// Empty when it is still to be given, or is a secret kept elsewhere.
    #[serde(default)]
    pub value: String,
    /// Its value is not written down with the rest.
    #[serde(default)]
    pub secret: bool,
    /// What it is, where its maker says so.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// More about it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    /// The server works without it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub optional: bool,
}

impl Field {
    /// A field as it is found written somewhere: what only stands for a value
    /// is left empty, and what looks like a secret is one.
    pub fn found(name: &str, value: &str) -> Self {
        let value = value.trim();
        let value = if stands_for_another(value) { "" } else { value };
        Self {
            name: name.trim().to_owned(),
            value: value.to_owned(),
            secret: looks_secret(name, value),
            ..Self::default()
        }
    }
}

/// Whether what is written in a settings file is taken as it is, or read as
/// what somebody pasted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Values {
    AsWritten,
    Pasted,
}

impl Values {
    pub(crate) fn field(self, name: &str, value: &str) -> Field {
        match self {
            Self::Pasted => Field::found(name, value),
            Self::AsWritten => Field {
                name: name.to_owned(),
                value: value.to_owned(),
                secret: looks_secret(name, value),
                ..Field::default()
            },
        }
    }
}

/// How a server is reached.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Reach {
    /// A program of this computer, which speaks over its input and output.
    Command {
        /// The program.
        command: String,
        /// Its arguments. `${NAME}` in one is the value of that variable.
        #[serde(default)]
        args: Vec<String>,
        /// The variables it is given.
        #[serde(default)]
        env: Vec<Field>,
    },
    /// An address that answers over HTTP.
    Address {
        /// The address.
        url: String,
        /// The headers it is sent.
        #[serde(default)]
        headers: Vec<Field>,
    },
}

impl Reach {
    /// What it needs to be given.
    pub fn fields(&self) -> &[Field] {
        match self {
            Self::Command { env, .. } => env,
            Self::Address { headers, .. } => headers,
        }
    }

    /// The same, to change.
    pub fn fields_mut(&mut self) -> &mut Vec<Field> {
        match self {
            Self::Command { env, .. } => env,
            Self::Address { headers, .. } => headers,
        }
    }
}

/// A server: what it is called, and how it is reached.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Draft {
    /// The name the assistants know it by.
    pub name: String,
    /// How it is reached.
    #[serde(flatten)]
    pub reach: Reach,
}

impl Draft {
    /// A tidy copy of it, or why it cannot work.
    pub fn checked(mut self) -> Result<Self, Invalid> {
        self.name = self.name.trim().to_owned();
        for field in self.reach.fields_mut() {
            field.name = field.name.trim().to_owned();
        }
        self.reach.fields_mut().retain(|f| !f.name.is_empty());
        self.plain_names()?;
        match &mut self.reach {
            Reach::Command { command, args, .. } => {
                *command = command.trim().to_owned();
                if command.is_empty() {
                    return Invalid::because("Say which command starts it.");
                }
                if std::iter::once(&*command)
                    .chain(&*args)
                    .any(|a| a.contains(['\0', '\n']))
                {
                    return Invalid::because("A command is one line.");
                }
            }
            Reach::Address { url, .. } => {
                *url = url.trim().to_owned();
                check_address(url)?;
            }
        }
        if self
            .reach
            .fields()
            .iter()
            .any(|f| f.value.contains(['\0', '\n', '\r']))
        {
            return Invalid::because("A value is one line.");
        }
        Ok(self)
    }

    /// Whether its names are only names: they end up in the settings of every
    /// assistant, and in a script.
    pub(crate) fn plain_names(&self) -> Result<(), Invalid> {
        check_name(&self.name)?;
        let of = |name: &str, more: char| {
            !name.is_empty()
                && name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == more)
        };
        match &self.reach {
            Reach::Command { env, .. } => {
                let plain =
                    |name: &str| of(name, '_') && !name.starts_with(|c: char| c.is_ascii_digit());
                match env.iter().find(|f| !plain(&f.name)) {
                    Some(f) => Invalid::because(format!("“{}” is not a variable name.", f.name)),
                    None => Ok(()),
                }
            }
            Reach::Address { headers, .. } => match headers.iter().find(|f| !of(&f.name, '-')) {
                Some(f) => Invalid::because(format!("“{}” is not a header name.", f.name)),
                None => Ok(()),
            },
        }
    }
}

/// Every assistant takes a name like this one: it becomes part of the names of
/// the tools.
pub fn check_name(name: &str) -> Result<(), Invalid> {
    if name.is_empty() {
        return Invalid::because("Give it a name.");
    }
    let plain = name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !plain || name.contains("__") || name.len() > 40 {
        return Invalid::because(
            "A name has letters, digits, - and _ only, and no more than 40 of them.",
        );
    }
    if name.eq_ignore_ascii_case("cipi") {
        return Invalid::because("Cipi is a server already. Choose another name.");
    }
    Ok(())
}

/// What goes over the network is encrypted, except on this computer.
fn check_address(url: &str) -> Result<Url, Invalid> {
    let parsed = Url::parse(url)
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https") && u.host().is_some())
        .ok_or_else(|| Invalid("An address starts with https://".to_owned()))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Invalid::because("Take the password out of the address, and give it as a header.");
    }
    if parsed.scheme() == "http" && !is_near(&parsed) {
        return Invalid::because("This address is not encrypted. Use the one with https://");
    }
    Ok(parsed)
}

/// Whether `url` is on this computer, or in the network it is in.
pub(crate) fn is_near(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(name)) => {
            let last = name.rsplit('.').next().unwrap_or_default();
            name == "localhost"
                || matches!(last, "localhost" | "test" | "local" | "internal")
                || !name.contains('.')
        }
        Some(Host::Ipv4(ip)) => ip.is_loopback() || ip.is_private(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

const SECRET: [&str; 11] = [
    "KEY",
    "TOKEN",
    "SECRET",
    "PASS",
    "PWD",
    "AUTH",
    "CREDENTIAL",
    "COOKIE",
    "PRIVATE",
    "BEARER",
    "DSN",
];

/// Whether the value of `name` is one to keep to oneself.
pub fn looks_secret(name: &str, value: &str) -> bool {
    let name = name.to_uppercase();
    SECRET.iter().any(|word| name.contains(word))
        || Url::parse(value).is_ok_and(|u| u.password().is_some())
        || [
            "sk-",
            "sk_",
            "ghp_",
            "github_pat_",
            "glpat-",
            "xoxb-",
            "Bearer ",
        ]
        .iter()
        .any(|start| value.starts_with(start))
}

/// Whether `value` is there for the reader to put theirs: `<your token>`,
/// `YOUR_API_KEY`, `${input:token}`.
fn stands_for_another(value: &str) -> bool {
    let bare = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("token "))
        .unwrap_or(value)
        .trim();
    let lower = bare.to_lowercase();
    (bare.starts_with('<') && bare.ends_with('>'))
        || (bare.starts_with("${") && bare.ends_with('}'))
        || (bare.starts_with('[') && bare.ends_with(']'))
        || [
            "your-",
            "your_",
            "your ",
            "yourkey",
            "yourtoken",
            "my-api",
            "my_api",
            "replace",
        ]
        .iter()
        .any(|start| lower.starts_with(start))
        || (bare.len() >= 3 && bare.chars().all(|c| matches!(c, 'x' | 'X' | '*' | '.')))
        || lower.ends_with("_here")
        || lower.ends_with("-here")
}

/// The names between `${` and `}` in `text`, without what may follow `:-`.
pub fn placeholders(text: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some((_, after)) = rest.split_once("${") {
        let Some((inside, next)) = after.split_once('}') else {
            break;
        };
        let name = inside.split_once(":-").map_or(inside, |(name, _)| name);
        if !name.is_empty() && !found.iter().any(|f| f == name) {
            found.push(name.to_owned());
        }
        rest = next;
    }
    found
}

/// `text` with every `${NAME}` and `${NAME:-other}` put in its place. A name
/// nobody knows stays as it is, as the assistants leave it.
pub fn expand(text: &str, known: &BTreeMap<String, String>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, after)) = rest.split_once("${") {
        out.push_str(before);
        let Some((inside, next)) = after.split_once('}') else {
            out.push_str("${");
            rest = after;
            continue;
        };
        let (name, other) = inside
            .split_once(":-")
            .map_or((inside, None), |(name, other)| (name, Some(other)));
        let value = known
            .get(name)
            .map(String::as_str)
            .filter(|v| !v.is_empty())
            .or(other);
        if let Some(value) = value {
            out.push_str(value);
        } else {
            out.push_str("${");
            out.push_str(inside);
            out.push('}');
        }
        rest = next;
    }
    out.push_str(rest);
    out
}

/// A name for `text`, such as a package or a host: `@scope/mcp-server-git@2`
/// is `git`.
pub fn name_from(text: &str) -> String {
    let (scope, base) = match text.strip_prefix('@').and_then(|t| t.split_once('/')) {
        Some((scope, base)) => (Some(scope), base),
        None => (None, text.rsplit('/').next().unwrap_or(text)),
    };
    let base = base.split(['@', ':']).next().unwrap_or(base);
    let words: Vec<&str> = base
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    let own: Vec<&str> = words
        .iter()
        .filter(|w| !matches!(w.to_lowercase().as_str(), "mcp" | "server" | "remote"))
        .copied()
        .collect();
    let name = if own.is_empty() {
        scope.map_or_else(|| words.join("-"), str::to_owned)
    } else {
        own.join("-")
    };
    let mut name: String = name.to_lowercase();
    name.retain(|c| c.is_ascii_alphanumeric() || c == '-');
    name.truncate(40);
    if name.is_empty() || name == "cipi" {
        "server".to_owned()
    } else {
        name
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn address(url: &str) -> Draft {
        Draft {
            name: "one".to_owned(),
            reach: Reach::Address {
                url: url.to_owned(),
                headers: Vec::new(),
            },
        }
    }

    #[test]
    fn a_name_fits_every_assistant() {
        for good in ["sentry", "laravel-boost", "My_Server2"] {
            assert!(check_name(good).is_ok(), "{good}");
        }
        for bad in [
            "",
            "two words",
            "a__b",
            "über",
            "cipi",
            "Cipi",
            &"x".repeat(41),
        ] {
            assert!(check_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn an_address_far_away_is_encrypted() {
        for good in [
            "https://mcp.sentry.dev/mcp",
            "http://localhost:3000/mcp",
            "http://127.0.0.1:8080/mcp",
            "http://shop.test/mcp",
            "http://192.168.1.4/mcp",
        ] {
            assert!(address(good).checked().is_ok(), "{good}");
        }
        for bad in [
            "http://mcp.sentry.dev/mcp",
            "ftp://x.test",
            "mcp.sentry.dev",
            "https://me:secret@x.test/mcp",
            "",
        ] {
            assert!(address(bad).checked().is_err(), "{bad}");
        }
    }

    #[test]
    fn a_command_is_one_line_with_plain_variables() {
        let with = |command: &str, name: &str| Draft {
            name: "one".to_owned(),
            reach: Reach::Command {
                command: command.to_owned(),
                args: Vec::new(),
                env: vec![Field::found(name, "x")],
            },
        };
        assert!(with("npx", "API_KEY").checked().is_ok());
        assert!(with(" ", "API_KEY").checked().is_err());
        assert!(with("npx\nrm", "API_KEY").checked().is_err());
        assert!(with("npx", "A=B").checked().is_err());
        assert!(with("npx", "1A").checked().is_err());
        let tidy = with("npx", " ").checked().unwrap();
        assert!(tidy.reach.fields().is_empty());
    }

    #[test]
    fn what_looks_like_a_secret_is_one_and_what_stands_for_it_is_empty() {
        assert!(Field::found("GITHUB_TOKEN", "ghp_1").secret);
        assert!(Field::found("DATABASE_URL", "mysql://root:pw@127.0.0.1/shop").secret);
        assert!(!Field::found("LOG_LEVEL", "debug").secret);
        for empty in [
            "<your token>",
            "YOUR_API_KEY",
            "${input:token}",
            "Bearer YOUR_TOKEN",
            "xxxx",
            "sentry_token_here",
        ] {
            assert_eq!(Field::found("TOKEN", empty).value, "", "{empty}");
        }
        assert_eq!(Field::found("LOG", "debug").value, "debug");
    }

    #[test]
    fn variables_are_put_in_their_place() {
        let known = BTreeMap::from([
            ("A".to_owned(), "1".to_owned()),
            ("E".to_owned(), String::new()),
        ]);
        assert_eq!(expand("x${A}y${B}z${C:-3}${E:-4}", &known), "x1y${B}z34");
        assert_eq!(expand("${A", &known), "${A");
        assert_eq!(placeholders("${A} ${B:-2} ${A}"), ["A", "B"]);
    }

    #[test]
    fn a_package_gives_its_name() {
        for (from, name) in [
            ("@modelcontextprotocol/server-filesystem", "filesystem"),
            ("@playwright/mcp@latest", "playwright"),
            ("chrome-devtools-mcp@latest", "chrome-devtools"),
            ("mcp-server-git", "git"),
            ("ghcr.io/github/github-mcp-server:v1", "github"),
            ("mcp", "mcp"),
            ("", "server"),
        ] {
            assert_eq!(name_from(from), name, "{from}");
        }
    }
}
