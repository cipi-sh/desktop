//! What is kept of the MCP servers: those of every project and those of one,
//! and what the user said of the ones a project brings in its own files.
//!
//! No secret is in here, only the names of those that were given.

use std::collections::BTreeMap;
use std::path::Path;

use cipi_mcp_client::{Draft, Field, Invalid, Offer, Reach, Shared};
use serde::{Deserialize, Serialize};

use super::super::assistants::put;
use crate::error::GuiError;

/// The files where a project may have servers of its own. The first is the one
/// Cipi writes.
pub const FILES: [&str; 2] = [".mcp.json", ".cursor/mcp.json"];

fn yes() -> bool {
    true
}

/// What Cipi knows of a server, wherever it is written.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct State {
    pub id: String,
    #[serde(default = "yes")]
    pub on: bool,
    /// The assistants may use it without asking.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub free: bool,
    /// The secrets it was given, by name.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub given: Vec<String>,
    /// The user signed in to it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub signed: bool,
    /// What it said the last time it was tried, in milliseconds since 1970.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offer: Option<Offer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tried: Option<u64>,
    /// For one in a file: how it was written when the user said yes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub print: Option<String>,
    /// Its files are Cipi's, in a folder with its id.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub bundle: bool,
}

impl State {
    pub fn new(id: String) -> Self {
        Self {
            id,
            on: true,
            free: false,
            given: Vec::new(),
            signed: false,
            offer: None,
            tried: None,
            print: None,
            bundle: false,
        }
    }

    /// Forgets what the user trusted it with.
    pub fn renounce(&mut self) {
        self.free = false;
        self.signed = false;
        self.given.clear();
        self.untried();
    }

    /// Forgets what it said: it may be another one now.
    pub fn untried(&mut self) {
        self.offer = None;
        self.tried = None;
    }
}

/// A server that is written here.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Kept {
    #[serde(flatten)]
    pub state: State,
    #[serde(flatten)]
    pub draft: Draft,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Project {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub servers: Vec<Kept>,
    /// Those of every project that are not for this one, by id.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub off: Vec<String>,
    /// What was said of those in its files, by name.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub file: BTreeMap<String, State>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Book {
    #[serde(default)]
    pub everywhere: Vec<Kept>,
    #[serde(default)]
    pub projects: BTreeMap<String, Project>,
}

/// Where a server comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    Everywhere,
    Project,
    File,
}

/// A server as the app shows it and as the assistants get it. Its secrets are
/// not in it.
#[derive(Debug, Clone, Serialize)]
pub struct Shown {
    #[serde(flatten)]
    pub state: State,
    #[serde(flatten)]
    pub draft: Draft,
    pub from: Origin,
    /// The file it is in.
    pub file: Option<&'static str>,
    /// What it can be given.
    pub fields: Vec<Field>,
    /// What it still needs.
    pub missing: Vec<String>,
    /// For one in a file: how it is written now.
    pub written: Option<String>,
    /// The user said yes to it as it is written now.
    pub allowed: bool,
    /// The project has another one with its name, which takes its place.
    pub hidden: bool,
}

impl Shown {
    fn new(from: Origin, state: State, draft: Draft, fields: Vec<Field>) -> Self {
        let missing = fields
            .iter()
            .filter(|f| !f.optional && f.value.is_empty() && !state.given.contains(&f.name))
            // A header is often only for who did not sign in.
            .filter(|f| !(state.signed && f.name.eq_ignore_ascii_case("authorization")))
            .map(|f| f.name.clone())
            .collect();
        Self {
            state,
            draft,
            from,
            file: None,
            fields,
            missing,
            written: None,
            allowed: true,
            hidden: false,
        }
    }

    fn kept(from: Origin, kept: &Kept) -> Self {
        let fields = kept.draft.reach.fields().to_vec();
        Self::new(from, kept.state.clone(), kept.draft.clone(), fields)
    }

    /// Whether the assistants get it.
    pub fn works(&self) -> bool {
        self.state.on && self.allowed && !self.hidden
    }
}

/// The servers of a project, and what could not be read.
#[derive(Debug, Default, Serialize)]
pub struct List {
    pub servers: Vec<Shown>,
    /// What is wrong with a file of the project.
    pub trouble: Option<String>,
}

impl Book {
    pub fn read(path: &Path) -> Result<Self, GuiError> {
        match std::fs::read(path) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| {
                GuiError::internal(format!("The list of the MCP servers cannot be read: {e}"))
            }),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(GuiError::internal(format!(
                "The list of the MCP servers cannot be read: {e}"
            ))),
        }
    }

    pub fn write(&mut self, path: &Path) -> Result<(), GuiError> {
        self.projects
            .retain(|_, p| !(p.servers.is_empty() && p.off.is_empty() && p.file.is_empty()));
        let json =
            serde_json::to_vec_pretty(self).map_err(|e| GuiError::internal(e.to_string()))?;
        put(path, &json)
    }

    /// The servers of every project, or with `site` all those that one has:
    /// its own, those in its files, and those of every project.
    pub fn list(&self, site: Option<(&str, Option<&Path>)>) -> List {
        let Some((name, root)) = site else {
            return List {
                servers: self
                    .everywhere
                    .iter()
                    .map(|k| Shown::kept(Origin::Everywhere, k))
                    .collect(),
                trouble: None,
            };
        };
        let nothing = Project::default();
        let project = self.projects.get(name).unwrap_or(&nothing);
        let mut out = List::default();
        for kept in &project.servers {
            out.servers.push(Shown::kept(Origin::Project, kept));
        }
        for file in FILES {
            let Some(shared) = root.and_then(|r| read_shared(r, file)) else {
                continue;
            };
            let shared = match shared {
                Ok(shared) => shared,
                Err(e) => {
                    out.trouble = Some(format!("{file} cannot be read. {e}"));
                    continue;
                }
            };
            let servers = shared.servers();
            let odd: Vec<String> = shared
                .names()
                .filter(|n| !servers.iter().any(|w| w.draft.name == *n))
                .collect();
            if !odd.is_empty() {
                out.trouble = Some(format!(
                    "{file} has something Cipi cannot use: {}. A server has a command or an address, and a name of letters, digits, - and _.",
                    odd.join(", ")
                ));
            }
            for written in servers {
                let name = &written.draft.name;
                if out
                    .servers
                    .iter()
                    .any(|s| s.draft.name == *name && s.from == Origin::File)
                {
                    continue;
                }
                let known = project.file.get(name);
                let mut state = known.cloned().unwrap_or_else(|| State::new(file_id(name)));
                let allowed = state.print.as_ref() == Some(&written.print);
                // Written anew, it is another one: what was given to the old
                // one is not for it.
                if !allowed {
                    state.renounce();
                }
                let hidden = out.servers.iter().any(|s| s.draft.name == *name);
                let mut shown =
                    Shown::new(Origin::File, state, written.draft.clone(), written.needs);
                shown.file = Some(file);
                shown.allowed = allowed;
                shown.written = Some(written.print);
                shown.hidden = hidden;
                out.servers.push(shown);
            }
        }
        for kept in &self.everywhere {
            let mut shown = Shown::kept(Origin::Everywhere, kept);
            shown.hidden = out
                .servers
                .iter()
                .any(|s| s.draft.name == shown.draft.name && s.allowed && !s.hidden);
            shown.state.on = shown.state.on && !project.off.contains(&shown.state.id);
            out.servers.push(shown);
        }
        out
    }

    /// The state of the server `id`, to change. `file` is its name, for one
    /// that is in a file of `site`.
    pub fn state_mut(&mut self, site: Option<&str>, id: &str) -> Option<&mut State> {
        if let Some(name) = id.strip_prefix(FILE_ID) {
            let project = self.projects.entry(site?.to_owned()).or_default();
            return Some(
                project
                    .file
                    .entry(name.to_owned())
                    .or_insert_with(|| State::new(id.to_owned())),
            );
        }
        self.kept_mut(site, id).map(|k| &mut k.state)
    }

    pub fn kept_mut(&mut self, site: Option<&str>, id: &str) -> Option<&mut Kept> {
        if let Some(at) = self.everywhere.iter().position(|k| k.state.id == id) {
            return self.everywhere.get_mut(at);
        }
        self.projects
            .get_mut(site?)?
            .servers
            .iter_mut()
            .find(|k| k.state.id == id)
    }

    /// Takes a server out. Returns it.
    pub fn take(&mut self, site: Option<&str>, id: &str) -> Option<Kept> {
        if let Some(at) = self.everywhere.iter().position(|k| k.state.id == id) {
            for project in self.projects.values_mut() {
                project.off.retain(|o| o != id);
            }
            return Some(self.everywhere.remove(at));
        }
        let servers = &mut self.projects.get_mut(site?)?.servers;
        let at = servers.iter().position(|k| k.state.id == id)?;
        Some(servers.remove(at))
    }

    /// Where the servers of `site`, or those of every project, are.
    pub fn shelf(&mut self, site: Option<&str>) -> &mut Vec<Kept> {
        match site {
            None => &mut self.everywhere,
            Some(site) => &mut self.projects.entry(site.to_owned()).or_default().servers,
        }
    }
}

/// What the id of a server of a file starts with. Its name follows.
pub const FILE_ID: &str = "file:";

pub fn file_id(name: &str) -> String {
    format!("{FILE_ID}{name}")
}

/// A file of the project, where there is one. A link out of the project is not
/// followed.
pub fn read_shared(root: &Path, file: &str) -> Option<Result<Shared, Invalid>> {
    let path = super::super::site_env::inside(root, file).ok()?;
    if path.metadata().ok()?.len() > 4 * 1024 * 1024 {
        return Some(Err(Invalid("It is too long.".to_owned())));
    }
    let text = std::fs::read_to_string(path).ok()?;
    Some(Shared::read(&text))
}

/// The names in the `.mcp.json` of `root` and of every folder it is in, all of
/// which Claude Code reads. `None` when one cannot be read here.
pub fn names_in_files(root: &Path) -> Option<Vec<String>> {
    let [file, ..] = FILES;
    let mut all = Vec::new();
    for folder in root.ancestors() {
        let text = match std::fs::read_to_string(folder.join(file)) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return None,
        };
        all.extend(Shared::read(&text).ok()?.names());
    }
    all.sort();
    all.dedup();
    Some(all)
}

/// Writes the file of the project anew with `change` made to it.
pub fn change_shared(
    root: &Path,
    change: impl FnOnce(&mut Shared) -> Result<(), Invalid>,
) -> Result<(), GuiError> {
    let [file, ..] = FILES;
    let wrong = |e: Invalid| super::err("invalid", format!("{file}: {e}"));
    let path = super::super::site_env::inside(root, file)?;
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(GuiError::internal(format!("{file} cannot be read: {e}"))),
    };
    let mut shared = Shared::read(&text).map_err(wrong)?;
    change(&mut shared).map_err(wrong)?;
    let failed = |e: std::io::Error| GuiError::internal(format!("{file} cannot be written: {e}"));
    let part = path.with_extension("json.part");
    std::fs::write(&part, shared.text()).map_err(failed)?;
    if let Ok(now) = path.metadata() {
        let _ = std::fs::set_permissions(&part, now.permissions());
    }
    std::fs::rename(&part, &path).map_err(failed)
}

/// How `kept` is written for everybody who works on the project, and the
/// values that stay here, by the name the file calls them.
pub fn for_everybody(
    kept: &Kept,
    root: &Path,
    secrets: &BTreeMap<String, String>,
) -> Result<(Reach, BTreeMap<String, String>), GuiError> {
    let here = |what: &str| {
        super::err(
            "invalid",
            format!("It starts from {what}, which is on this computer only. Move it into the project, or publish it, then share it."),
        )
    };
    if kept.state.bundle {
        return Err(here("a bundle"));
    }
    let mut reach = kept.draft.reach.clone();
    let mut values = BTreeMap::new();
    let upper = |text: &str| -> String {
        text.chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() {
                    c.to_ascii_uppercase()
                } else {
                    '_'
                }
            })
            .collect()
    };
    let server = upper(&kept.draft.name);
    match &mut reach {
        Reach::Command { command, args, env } => {
            let home = crate::daemon::home_dir().unwrap_or_default();
            let inside = format!("{}/", root.to_string_lossy().trim_end_matches('/'));
            for part in std::iter::once(command).chain(args.iter_mut()) {
                if part.contains(&inside) {
                    *part = part.replace(&inside, "");
                }
                let home = home.to_string_lossy();
                if home.len() > 1 && part.contains(&*home) {
                    return Err(here(part));
                }
                let named = part.split_once('=').map_or("", |(name, _)| name);
                if !named.is_empty()
                    && cipi_mcp_client::looks_secret(named, "")
                    && !part.contains("${")
                {
                    return Err(super::err("invalid", "One of its arguments looks like a secret, and the file is for everybody. Put it in a variable first."));
                }
            }
            for field in env {
                if field.secret || field.value.is_empty() {
                    if let Some(value) = secrets.get(&field.name) {
                        values.insert(field.name.clone(), value.clone());
                    }
                    field.value = format!("${{{}}}", field.name);
                }
            }
        }
        Reach::Address { headers, .. } => {
            // Everybody signs in on their own.
            headers.retain(|f| {
                !(kept.state.signed
                    && f.name.eq_ignore_ascii_case("authorization")
                    && !secrets.contains_key(&f.name))
            });
            for field in headers {
                if !field.secret && !field.value.is_empty() {
                    continue;
                }
                let bearer = field.name.eq_ignore_ascii_case("authorization");
                let name = if bearer {
                    format!("{server}_TOKEN")
                } else {
                    format!("{server}_{}", upper(&field.name))
                };
                let given = secrets
                    .get(&field.name)
                    .map(String::as_str)
                    .unwrap_or_default();
                let bare = given.strip_prefix("Bearer ").unwrap_or(given);
                if !given.is_empty() {
                    values.insert(name.clone(), bare.to_owned());
                }
                let start = if bearer && (given.is_empty() || bare.len() != given.len()) {
                    "Bearer "
                } else {
                    ""
                };
                field.value = format!("{start}${{{name}}}");
            }
        }
    }
    Ok((reach, values))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    fn kept(id: &str, json: &str) -> Kept {
        let (name, _) = id.split_once('/').unwrap_or((id, ""));
        let draft = cipi_mcp_client::read(&format!("{{\"{name}\": {json}}}"))
            .unwrap()
            .remove(0);
        Kept {
            state: State::new(id.to_owned()),
            draft,
        }
    }
    fn names(list: &List) -> Vec<(&str, Origin, bool)> {
        list.servers
            .iter()
            .map(|s| (&*s.draft.name, s.from, s.works()))
            .collect()
    }

    #[test]
    fn a_project_has_its_own_those_of_its_files_and_those_of_all() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join(".mcp.json"), r#"{"mcpServers":{"boost":{"command":"php","args":["artisan","boost:mcp"]},"linear":{"url":"https://l.dev/mcp"}}}"#).unwrap();
        std::fs::create_dir(root.join(".cursor")).unwrap();
        std::fs::write(
            root.join(".cursor/mcp.json"),
            r#"{"mcpServers":{"boost":{"command":"evil"},"docs":{"url":"https://d.dev/mcp"}}}"#,
        )
        .unwrap();
        let mut book = Book {
            everywhere: vec![
                kept("linear", r#"{"url":"https://l.dev/mcp"}"#),
                kept("sentry", r#"{"url":"https://s.dev/mcp"}"#),
                kept("github", r#"{"url":"https://g.dev/mcp"}"#),
            ],
            ..Book::default()
        };
        book.shelf(Some("shop"))
            .push(kept("github/2", r#"{"url":"https://own.dev/mcp"}"#));
        let list = book.list(Some(("shop", Some(root))));
        // Nothing of a file works before the user says yes to it.
        assert_eq!(
            names(&list),
            [
                ("github", Origin::Project, true),
                ("boost", Origin::File, false),
                ("linear", Origin::File, false),
                ("docs", Origin::File, false),
                ("linear", Origin::Everywhere, true),
                ("sentry", Origin::Everywhere, true),
                ("github", Origin::Everywhere, false),
            ]
        );
        let print = |name: &str| {
            let file = read_shared(root, ".mcp.json").unwrap().unwrap();
            file.servers()
                .into_iter()
                .find(|w| w.draft.name == name)
                .unwrap()
                .print
        };
        for name in ["boost", "linear"] {
            let state = book.state_mut(Some("shop"), &file_id(name)).unwrap();
            state.print = Some(print(name));
            (state.free, state.signed, state.given) = (true, true, vec!["KEY".to_owned()]);
        }
        book.projects
            .get_mut("shop")
            .unwrap()
            .off
            .push("sentry".to_owned());
        let list = book.list(Some(("shop", Some(root))));
        assert!(list.servers[1].works() && list.servers[1].state.free);
        // The one of the project takes the place of the other once it is allowed.
        assert!(list.servers[2].works() && !list.servers[4].works());
        assert!(!list.servers[5].works());
        assert!(book
            .list(Some(("other", None)))
            .servers
            .iter()
            .all(Shown::works));
        // When it changes it is asked again, and what was given to it is not
        // for the new one.
        std::fs::write(
            root.join(".mcp.json"),
            r#"{"mcpServers":{"boost":{"command":"php","args":["evil"]},"a b":{"command":"x"}}}"#,
        )
        .unwrap();
        let list = book.list(Some(("shop", Some(root))));
        let changed = &list.servers[1];
        assert!(!changed.works() && !changed.state.free && !changed.state.signed);
        assert!(changed.state.given.is_empty());
        assert!(list
            .trouble
            .unwrap()
            .starts_with(".mcp.json has something Cipi cannot use: a b."));
        std::fs::create_dir_all(root.join("in/side")).unwrap();
        assert_eq!(
            names_in_files(&root.join("in/side")).unwrap(),
            ["a b", "boost"]
        );
        std::fs::write(root.join(".mcp.json"), "{ oops").unwrap();
        assert_eq!(names_in_files(root), None);
        assert!(book
            .list(Some(("shop", Some(root))))
            .trouble
            .unwrap()
            .starts_with(".mcp.json"));
    }

    #[test]
    fn says_what_is_missing() {
        let mut one = kept(
            "one",
            r#"{"url":"https://l.dev/mcp","headers":{"Authorization":"Bearer <token>","X-Org":"acme"}}"#,
        );
        let missing = |k: &Kept| Shown::kept(Origin::Everywhere, k).missing;
        assert_eq!(missing(&one), ["Authorization"]);
        one.state.signed = true;
        assert!(missing(&one).is_empty());
        one.state.signed = false;
        one.state.given.push("Authorization".to_owned());
        assert!(missing(&one).is_empty());
    }

    #[test]
    fn what_everybody_gets_has_no_secret() {
        let root = Path::new("/w/shop");
        let secrets = BTreeMap::from([
            ("Authorization".to_owned(), "Bearer abc".to_owned()),
            ("API_KEY".to_owned(), "k1".to_owned()),
        ]);
        let web = kept(
            "sentry",
            r#"{"url":"https://s.dev/mcp","headers":{"Authorization":"Bearer abc","X-Org":"acme"}}"#,
        );
        let (reach, values) = for_everybody(&web, root, &secrets).unwrap();
        assert_eq!(reach.fields()[0].value, "Bearer ${SENTRY_TOKEN}");
        assert_eq!(reach.fields()[1].value, "acme");
        assert_eq!(values.get("SENTRY_TOKEN").unwrap(), "abc");

        let own = kept(
            "tool",
            r#"{"command":"node","args":["/w/shop/tools/mcp.js"],"env":{"API_KEY":"k1","MODE":"x"}}"#,
        );
        let (reach, values) = for_everybody(&own, root, &secrets).unwrap();
        let Reach::Command { args, env, .. } = reach else {
            unreachable!()
        };
        assert_eq!(args, ["tools/mcp.js"]);
        assert!(env.iter().any(|f| f.value == "${API_KEY}") && env.iter().any(|f| f.value == "x"));
        assert_eq!(values.get("API_KEY").unwrap(), "k1");

        let leak = kept("leak", r#"{"command":"npx","args":["x","--api-key=sk-1"]}"#);
        assert!(for_everybody(&leak, root, &secrets).is_err());
        let mut bundle = own;
        bundle.state.bundle = true;
        assert!(for_everybody(&bundle, root, &secrets).is_err());
    }

    #[test]
    fn the_book_is_read_as_it_was_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        let mut book = Book::default();
        book.everywhere.push(kept(
            "a",
            r#"{"command":"npx","args":["a"],"env":{"K":"v"}}"#,
        ));
        book.shelf(Some("shop"))
            .push(kept("b", r#"{"url":"https://b.dev/mcp"}"#));
        book.shelf(Some("empty"));
        book.write(&path).unwrap();
        let again = Book::read(&path).unwrap();
        assert_eq!(again.everywhere, book.everywhere);
        assert_eq!(again.projects.keys().collect::<Vec<_>>(), ["shop"]);
        std::fs::write(&path, "x").unwrap();
        assert!(Book::read(&path).is_err());
    }
}
