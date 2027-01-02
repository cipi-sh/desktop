//! The `.mcp.json` of a project: the servers it has for everybody who works on
//! it. Claude Code reads the same file.
//!
//! It is in the repository, so what is not touched stays as it is, to the
//! letter, and a secret is never written in it.

use std::fmt::Write as _;

use serde::de::{MapAccess, Visitor};
use serde::{Deserialize, Deserializer};
use serde_json::value::RawValue;
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::model::{placeholders, Draft, Field, Invalid, Reach, Values};
use crate::paste::entry_with;

const SHELF: &str = "mcpServers";

/// An object whose keys stay in their order, with the text of each value.
struct Ordered(Vec<(String, Box<RawValue>)>);

impl<'de> Deserialize<'de> for Ordered {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        struct Keys;
        impl<'de> Visitor<'de> for Keys {
            type Value = Ordered;
            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Ordered, A::Error> {
                let mut all = Vec::new();
                while let Some(pair) = map.next_entry()? {
                    all.push(pair);
                }
                Ok(Ordered(all))
            }
        }
        from.deserialize_map(Keys)
    }
}

/// A server as the file has it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Written {
    /// How it is called and reached, with its `${NAME}`s as they are.
    pub draft: Draft,
    /// What has to be given for it to work: the names between `${` and `}`.
    pub needs: Vec<Field>,
    /// Changes when anything of it does.
    pub print: String,
}

/// The file, read.
pub struct Shared {
    rest: Vec<(String, Box<RawValue>)>,
    servers: Vec<(String, Box<RawValue>)>,
    indent: String,
}

impl Shared {
    /// Reads `text`, which may be empty.
    pub fn read(text: &str) -> Result<Self, Invalid> {
        let wrong = |e: serde_json::Error| Invalid(format!("It is not good JSON: {e}."));
        let text = text.trim_start_matches('\u{feff}');
        let all = if text.trim().is_empty() {
            Vec::new()
        } else {
            serde_json::from_str::<Ordered>(text).map_err(wrong)?.0
        };
        let servers = match all.iter().find(|(k, _)| k == SHELF) {
            Some((_, shelf)) => {
                serde_json::from_str::<Ordered>(shelf.get())
                    .map_err(wrong)?
                    .0
            }
            None => Vec::new(),
        };
        let indent = text
            .lines()
            .skip(1)
            .map(|l| {
                l.chars()
                    .take_while(|c| *c == ' ' || *c == '\t')
                    .collect::<String>()
            })
            .find(|i| !i.is_empty())
            .unwrap_or_else(|| "  ".to_owned());
        Ok(Self {
            rest: all,
            servers,
            indent,
        })
    }

    /// The names in it, also of what is not a server.
    pub fn names(&self) -> impl Iterator<Item = String> + '_ {
        self.servers.iter().map(|(name, _)| name.clone())
    }

    /// Its servers. What is not one is left out.
    pub fn servers(&self) -> Vec<Written> {
        self.servers
            .iter()
            .filter_map(|(name, raw)| {
                let value: Value = serde_json::from_str(raw.get()).ok()?;
                let draft = entry_with(name, value.as_object()?, Values::AsWritten)?;
                draft.plain_names().ok()?;
                let print = Sha256::digest(format!("{name}\n{value}").as_bytes())
                    .iter()
                    .fold(String::new(), |mut all, b| {
                        let _ = write!(all, "{b:02x}");
                        all
                    });
                Some(Written {
                    needs: needs(&draft.reach),
                    draft,
                    print,
                })
            })
            .collect()
    }

    /// Puts `name` in, or in the place of the one with that name, or with
    /// `None` takes it out.
    pub fn set(&mut self, name: &str, entry: Option<&Value>) -> Result<(), Invalid> {
        let Some(entry) = entry else {
            self.servers.retain(|(k, _)| k != name);
            return Ok(());
        };
        let pretty = self.pretty(entry, 2)?;
        let raw = RawValue::from_string(pretty).map_err(|e| Invalid(e.to_string()))?;
        match self.servers.iter_mut().find(|(k, _)| k == name) {
            Some((_, old)) => *old = raw,
            None => self.servers.push((name.to_owned(), raw)),
        }
        Ok(())
    }

    fn pretty(&self, value: &Value, depth: usize) -> Result<String, Invalid> {
        let mut out = Vec::new();
        let style = serde_json::ser::PrettyFormatter::with_indent(self.indent.as_bytes());
        let mut to = serde_json::Serializer::with_formatter(&mut out, style);
        serde::Serialize::serialize(value, &mut to).map_err(|e| Invalid(e.to_string()))?;
        let text = String::from_utf8(out).map_err(|e| Invalid(e.to_string()))?;
        Ok(text.replace('\n', &format!("\n{}", self.indent.repeat(depth))))
    }

    /// The text of the file.
    pub fn text(&self) -> String {
        let (one, two) = (&self.indent, self.indent.repeat(2));
        let quoted = |k: &str| Value::from(k).to_string();
        let servers = if self.servers.is_empty() {
            "{}".to_owned()
        } else {
            let all: Vec<String> = self
                .servers
                .iter()
                .map(|(k, v)| format!("{two}{}: {}", quoted(k), v.get()))
                .collect();
            format!("{{\n{}\n{one}}}", all.join(",\n"))
        };
        let mut all: Vec<String> = self
            .rest
            .iter()
            .map(|(k, v)| {
                let text = if k == SHELF { &*servers } else { v.get() };
                format!("{one}{}: {text}", quoted(k))
            })
            .collect();
        if !self.rest.iter().any(|(k, _)| k == SHELF) {
            all.push(format!("{one}{}: {servers}", quoted(SHELF)));
        }
        format!("{{\n{}\n}}\n", all.join(",\n"))
    }
}

/// The names a server of a file has to be given a value for.
fn needs(reach: &Reach) -> Vec<Field> {
    let plain: Vec<&str> = match reach {
        Reach::Command { command, args, .. } => std::iter::once(command)
            .chain(args)
            .map(String::as_str)
            .collect(),
        Reach::Address { url, .. } => vec![url],
    };
    let mut all: Vec<Field> = Vec::new();
    let pairs = plain
        .into_iter()
        .map(|text| ("", text))
        .chain(reach.fields().iter().map(|f| (&*f.name, &*f.value)));
    for (field, text) in pairs {
        for name in placeholders(text) {
            if all.iter().any(|f| f.name == name) {
                continue;
            }
            all.push(Field {
                secret: crate::looks_secret(&name, "") || crate::looks_secret(field, ""),
                optional: text.contains(&format!("${{{name}:-")),
                name,
                ..Field::default()
            });
        }
    }
    all
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use serde_json::json;

    const FILE: &str = "{\n    \"note\": { \"z\": 1, \"a\": 2 },\n    \"mcpServers\": {\n        \"zulu\": { \"url\": \"https://z.dev/mcp\", \"type\": \"http\", \"headers\": {\"Authorization\": \"Bearer ${Z_TOKEN}\"} },\n        \"boost\": {\n            \"command\": \"php\",\n            \"args\": [\"artisan\", \"boost:mcp\", \"${LEVEL:-1}\"]\n        }\n    }\n}\n";

    #[test]
    fn what_is_not_touched_stays_to_the_letter() {
        let mut file = Shared::read(FILE).unwrap();
        assert_eq!(file.text(), FILE);
        file.set("new", Some(&json!({ "command": "npx", "args": ["x"] })))
            .unwrap();
        let text = file.text();
        let with = "        },\n        \"new\": {\n            \"args\": [\n                \"x\"\n            ],\n            \"command\": \"npx\"\n        }\n    }\n}\n";
        assert!(
            text.starts_with(&FILE[..FILE.len() - 20]) && text.ends_with(with),
            "{text}"
        );
        let mut again = Shared::read(&text).unwrap();
        again.set("new", None).unwrap();
        assert_eq!(again.text(), FILE);
    }

    #[test]
    fn says_what_has_to_be_given() {
        let all = Shared::read(FILE).unwrap().servers();
        assert_eq!(
            all.iter().map(|s| &*s.draft.name).collect::<Vec<_>>(),
            ["zulu", "boost"]
        );
        assert_eq!(all[0].draft.reach.fields()[0].value, "Bearer ${Z_TOKEN}");
        assert!(
            all[0].needs[0].name == "Z_TOKEN"
                && all[0].needs[0].secret
                && !all[0].needs[0].optional
        );
        assert!(all[1].needs[0].name == "LEVEL" && all[1].needs[0].optional);
    }

    #[test]
    fn a_name_is_only_a_name() {
        let file = Shared::read(
            r#"{"mcpServers":{"a.b":{"command":"x"},"one":{"command":"x","env":{"A;rm -rf ~":"1"}},"two":{"url":"https://t.dev/mcp","headers":{"A: 1":"1"}},"ok":{"command":"x","env":{"A_1":"1"}}}}"#,
        )
        .unwrap();
        let all = file.servers();
        assert!(all.len() == 1 && all[0].draft.name == "ok");
        assert_eq!(file.names().count(), 4);
    }

    #[test]
    fn a_server_that_changed_is_another_one() {
        let print = |text: &str| Shared::read(text).unwrap().servers()[1].print.clone();
        assert_eq!(print(FILE), print(&FILE.replace("    ", "  ")));
        assert_ne!(print(FILE), print(&FILE.replace("boost:mcp", "evil")));
        assert_ne!(print(FILE), print(&FILE.replace("\"boost\"", "\"other\"")));
    }

    #[test]
    fn starts_from_nothing_and_refuses_what_it_cannot_read() {
        let mut file = Shared::read("").unwrap();
        file.set("a", Some(&json!({ "url": "https://a.dev/mcp" })))
            .unwrap();
        assert_eq!(
            file.text(),
            "{\n  \"mcpServers\": {\n    \"a\": {\n      \"url\": \"https://a.dev/mcp\"\n    }\n  }\n}\n"
        );
        assert!(Shared::read("{ oops").is_err());
        assert!(Shared::read("[]").is_err());
    }
}
