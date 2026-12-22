//! What an import would do, worked out in one place: the preview and the
//! import itself are the same computation, so they cannot disagree.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::entry::project_named;
use crate::model::{new_id, Id, Item, ItemData, Login, OldPassword, SshAuth, VaultData};
use crate::ops::{folder_of, is_day, merge_history, tags_of};
use crate::view::{host_of, Reference};

/// What happens to what the vault already has.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// It stays; the file adds to it and brings newer versions.
    #[default]
    Merge,
    /// The vault becomes what the file holds, and the rest goes to the trash.
    Replace,
}

/// Which project the items go in.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "to", rename_all = "snake_case")]
pub enum Destination {
    /// The one the file says, if it does.
    #[default]
    Keep,
    /// One of the vault's.
    Project {
        /// The project.
        id: Id,
    },
    /// A new one.
    New {
        /// Its name.
        name: String,
    },
}

/// What the folders of another program become.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Groups {
    /// Folders.
    #[default]
    Folders,
    /// Projects: the first level of each folder is one.
    Projects,
}

/// Where the items of a file go.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Placement {
    /// The project.
    pub project: Destination,
    /// What folders become.
    pub groups: Groups,
}

/// What bringing in an item does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    /// Adds it.
    Add,
    /// Replaces the vault's version.
    Update,
    /// Nothing: the vault has it as it is.
    Nothing,
}

/// Why an item is, or is not, brought in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Because {
    /// The vault has nothing like it.
    New,
    /// The file has a newer version.
    Newer,
    /// The vault has it, exactly.
    Same,
    /// The vault has a newer version.
    Older,
    /// Another item, `twin`, already holds the same things.
    Duplicate,
    /// Another item, `twin`, is for the same account, with other details.
    Similar,
    /// It is in the vault's trash.
    Trashed,
}

/// An item of the file, and what becomes of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PlannedItem {
    /// Its id in the file, to choose it by.
    pub id: Id,
    /// Its kind.
    pub kind: &'static str,
    /// Its name.
    pub name: String,
    /// Its second line.
    pub detail: String,
    /// The project it goes in, by name.
    pub project: Option<String>,
    /// The folder it goes in.
    pub folder: String,
    /// What taking it does.
    pub action: Action,
    /// Why.
    pub because: Because,
    /// The item it was compared with.
    pub twin: Option<String>,
    /// Whether it is brought in.
    pub taken: bool,
}

/// A project of the file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PlannedProject {
    /// Its name.
    pub name: String,
    /// Whether the vault gets it from the file.
    pub new: bool,
    /// How many items it gets.
    pub items: usize,
}

/// How much an import changes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Outcome {
    /// Items added.
    pub added: usize,
    /// Items replaced by the file's version.
    pub updated: usize,
    /// Items of the file left out.
    pub skipped: usize,
    /// Items moved to the trash.
    pub removed: usize,
    /// Projects added.
    pub projects: usize,
    /// Saved queries added or updated.
    pub queries: usize,
    /// Snippets added or updated.
    pub snippets: usize,
    /// Host keys added.
    pub hosts: usize,
}

/// What an import would do.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Plan {
    /// The items of the file.
    pub items: Vec<PlannedItem>,
    /// Its projects.
    pub projects: Vec<PlannedProject>,
    /// The vault's items that would go to the trash.
    pub removed: Vec<Reference>,
    /// The sums.
    pub outcome: Outcome,
}

/// Makes contents from a file safe to keep: ids that work in links and are
/// used once, names, days that exist, no dates in the future, no trash.
pub(super) fn tidy(data: &mut VaultData, now: u64) {
    let good = |id: &str| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit());
    let mut ids: HashMap<Id, Id> = HashMap::new();
    data.items.retain(|item| item.trashed_at.is_none());
    for item in &mut data.items {
        if !good(&item.id) || ids.contains_key(&item.id) {
            let id = new_id();
            ids.entry(item.id.clone()).or_insert_with(|| id.clone());
            item.id.clone_from(&id);
        }
        ids.entry(item.id.clone())
            .or_insert_with(|| item.id.clone());
        item.name = match item.name.trim() {
            "" => "Untitled".to_owned(),
            name => name.to_owned(),
        };
        item.folder = folder_of(&item.folder);
        item.tags = tags_of(std::mem::take(&mut item.tags));
        item.updated_at = item.updated_at.min(now);
        item.created_at = item.created_at.min(item.updated_at);
        item.last_used_at = item.last_used_at.map(|at| at.min(now));
        if let ItemData::Token(token) = &mut item.data {
            if !is_day(&token.expires_on) {
                token.expires_on.clear();
            }
        }
    }
    for item in &mut data.items {
        point_to(&mut item.data, &ids);
    }
    for query in &mut data.queries {
        query.id = if good(&query.id) {
            std::mem::take(&mut query.id)
        } else {
            new_id()
        };
        redirect(&mut query.connection_id, &ids);
    }
    for snippet in &mut data.snippets {
        snippet.id = if good(&snippet.id) {
            std::mem::take(&mut snippet.id)
        } else {
            new_id()
        };
        redirect(&mut snippet.connection_id, &ids);
    }
    tidy_projects(data, now);
    data.mend_references();
}

/// One project per name, and none without.
fn tidy_projects(data: &mut VaultData, now: u64) {
    let found = std::mem::take(&mut data.projects);
    let mut ids: HashMap<Id, Id> = HashMap::new();
    for project in found {
        let name = match project.name.trim() {
            "" => "Untitled project",
            name => name,
        };
        let before = data.projects.len();
        let Some(mut id) = project_named(data, name, now) else {
            continue;
        };
        if let Some(added) = data.projects.get_mut(before) {
            if project.id.len() == 32 && project.id.bytes().all(|b| b.is_ascii_hexdigit()) {
                added.id.clone_from(&project.id);
                id.clone_from(&project.id);
            }
            added.notes = project.notes;
            added.updated_at = project.updated_at.min(now);
            added.created_at = project.created_at.min(added.updated_at);
        }
        ids.insert(project.id, id);
    }
    for item in &mut data.items {
        redirect(&mut item.project_id, &ids);
    }
}

fn redirect(id: &mut Option<Id>, ids: &HashMap<Id, Id>) {
    if let Some(other) = id.as_ref().and_then(|id| ids.get(id)) {
        *id = Some(other.clone());
    }
}

fn point_to(data: &mut ItemData, ids: &HashMap<Id, Id>) {
    match data {
        ItemData::Ssh(ssh) => {
            redirect(&mut ssh.jump_id, ids);
            if let SshAuth::Key { key_id } = &mut ssh.auth {
                if let Some(other) = ids.get(key_id) {
                    key_id.clone_from(other);
                }
            }
        }
        ItemData::Database(db) => redirect(&mut db.ssh_id, ids),
        _ => {}
    }
}

/// Puts the items of a file where the user said. Going into one project, an
/// item that had another keeps its name as a folder.
pub(super) fn arrange(
    mut data: VaultData,
    placement: &Placement,
    current: &VaultData,
    now: u64,
) -> VaultData {
    let target = match &placement.project {
        Destination::Keep => None,
        Destination::Project { id } => current.projects.iter().find(|p| p.id == *id).cloned(),
        Destination::New { name } => {
            let mut fresh = VaultData {
                projects: current.projects.clone(),
                ..VaultData::default()
            };
            let id = project_named(&mut fresh, name, now);
            fresh
                .projects
                .into_iter()
                .find(|p| Some(&p.id) == id.as_ref())
        }
    };
    if let Some(target) = target {
        let names: HashMap<Id, String> = data
            .projects
            .iter()
            .filter(|p| p.id != target.id && p.name.to_lowercase() != target.name.to_lowercase())
            .map(|p| (p.id.clone(), p.name.replace('/', "-")))
            .collect();
        for item in &mut data.items {
            if let Some(name) = item.project_id.as_ref().and_then(|id| names.get(id)) {
                item.folder = folder_of(&format!("{name}/{}", item.folder));
            }
            item.project_id = Some(target.id.clone());
        }
        data.projects = vec![target];
    } else if placement.groups == Groups::Projects {
        let mut items = std::mem::take(&mut data.items);
        for item in items.iter_mut().filter(|item| item.project_id.is_none()) {
            let (first, rest) = match item.folder.split_once('/') {
                Some((first, rest)) => (first.to_owned(), rest.to_owned()),
                None => (std::mem::take(&mut item.folder), String::new()),
            };
            item.project_id = project_named(&mut data, &first, now);
            item.folder = rest;
        }
        data.items = items;
    }
    data
}

fn digest(secret: &str) -> String {
    hex::encode(Sha256::digest(secret.trim().as_bytes()))
}

/// What an item is for, whatever it is called: two items that share a mark are
/// for the same thing. Secrets go in as digests.
fn marks(item: &Item) -> Vec<String> {
    let name = item.name.to_lowercase();
    match &item.data {
        ItemData::Login(login) => {
            let user = login.username.trim().to_lowercase();
            let hosts: Vec<String> = login
                .urls
                .iter()
                .filter_map(|url| host_of(url))
                .map(|host| format!("login\n{user}\n{}", host.to_lowercase()))
                .collect();
            if hosts.is_empty() {
                vec![format!("login\n{user}\n\n{name}")]
            } else {
                hosts
            }
        }
        ItemData::Token(token) if token.secret.is_empty() => vec![format!("token\n\n{name}")],
        ItemData::Token(token) => vec![format!("token\n{}", digest(token.secret.expose()))],
        ItemData::Note => vec![format!("note\n{}\n{name}", digest(item.notes.expose()))],
        ItemData::Ssh(ssh) => vec![format!(
            "ssh\n{}\n{}\n{}",
            ssh.host.to_lowercase(),
            ssh.port,
            ssh.username
        )],
        ItemData::SshKey(key) => {
            let mut marks = vec![format!("key\n{}", digest(key.private_key.expose()))];
            if !key.fingerprint.is_empty() {
                marks.push(format!("key\n{}", key.fingerprint));
            }
            marks
        }
        ItemData::Database(db) => vec![format!(
            "database\n{:?}\n{}\n{}\n{}\n{}\n{}",
            db.engine,
            db.host.to_lowercase(),
            db.port,
            db.username,
            db.database,
            db.path
        )],
    }
}

/// Whether `item` holds nothing that `twin`, which is for the same thing, does
/// not.
fn adds_nothing(item: &Item, twin: &Item) -> bool {
    let known = |new: &crate::model::Secret, old: &crate::model::Secret| {
        new.is_empty() || new.expose().trim() == old.expose().trim()
    };
    match (&item.data, &twin.data) {
        (ItemData::Login(new), ItemData::Login(old)) => {
            known(&new.password, &old.password)
                && new
                    .codes
                    .iter()
                    .all(|code| old.codes.iter().any(|c| known(&code.secret, &c.secret)))
                && known(&item.notes, &twin.notes)
                && new
                    .fields
                    .iter()
                    .all(|field| old.fields.iter().any(|f| f.value == field.value))
        }
        (ItemData::Database(new), ItemData::Database(old)) => known(&new.password, &old.password),
        (ItemData::Ssh(new), ItemData::Ssh(old)) => match &new.auth {
            SshAuth::Password { .. } => new.auth == old.auth,
            _ => true,
        },
        _ => true,
    }
}

/// The items a new one can be a duplicate of.
#[derive(Default)]
struct Known {
    items: Vec<Item>,
    marks: HashMap<String, usize>,
}

impl Known {
    fn add(&mut self, item: Item) {
        for mark in marks(&item) {
            self.marks.entry(mark).or_insert(self.items.len());
        }
        self.items.push(item);
    }

    fn twin(&self, item: &Item) -> Option<&Item> {
        let at = marks(item).iter().find_map(|mark| self.marks.get(mark))?;
        self.items.get(*at)
    }
}

/// The same but for when it was used or changed.
fn same(one: &Item, other: &Item) -> bool {
    one.name == other.name
        && one.project_id == other.project_id
        && one.folder == other.folder
        && one.favorite == other.favorite
        && one.tags == other.tags
        && one.notes == other.notes
        && one.data == other.data
}

/// The file's version of an item over the vault's, with the passwords of both
/// in its history.
fn replaced(old: &Item, mut new: Item, now: u64) -> Item {
    if let (ItemData::Login(before), ItemData::Login(after)) = (&old.data, &mut new.data) {
        after.history = history(before, after, now);
    }
    new.created_at = new.created_at.min(old.created_at);
    new.last_used_at = new.last_used_at.max(old.last_used_at);
    new.trashed_at = None;
    new
}

fn history(before: &Login, after: &Login, now: u64) -> Vec<OldPassword> {
    let mut known = before.history.clone();
    if !before.password.is_empty() && before.password != after.password {
        known.push(OldPassword {
            password: before.password.clone(),
            replaced_at: now,
        });
    }
    let mut all = merge_history(&after.history, &known);
    all.retain(|old| old.password != after.password);
    all
}

/// A vault being put together from the current one and a file.
struct Work<'a> {
    data: VaultData,
    plan: Plan,
    now: u64,
    /// Where each item of the vault is.
    places: HashMap<&'a str, usize>,
    /// The vault's id for each id of the file.
    ids: HashMap<Id, Id>,
    /// The items that came in.
    taken: Vec<Id>,
}

impl<'a> Work<'a> {
    fn new(current: &'a VaultData, now: u64) -> Self {
        Self {
            data: current.clone(),
            plan: Plan::default(),
            now,
            places: current
                .items
                .iter()
                .enumerate()
                .map(|(at, item)| (item.id.as_str(), at))
                .collect(),
            ids: HashMap::new(),
            taken: Vec::new(),
        }
    }

    /// Finds or adds the file's projects, by id and then by name.
    fn projects(&mut self, incoming: &VaultData) -> HashMap<Id, Id> {
        let mut ids = HashMap::new();
        for project in &incoming.projects {
            let same_name = |name: &str| name.to_lowercase() == project.name.to_lowercase();
            let by_id = self.data.projects.iter().position(|p| p.id == project.id);
            let by_name = self.data.projects.iter().position(|p| same_name(&p.name));
            let at = by_id.or(by_name);
            let new = at.is_none();
            let id = if let Some(known) = at.and_then(|at| self.data.projects.get_mut(at)) {
                if by_id.is_some() && project.updated_at > known.updated_at {
                    if by_name.is_none() {
                        known.name.clone_from(&project.name);
                    }
                    known.notes.clone_from(&project.notes);
                    known.updated_at = project.updated_at;
                }
                known.id.clone()
            } else {
                self.data.projects.push(project.clone());
                project.id.clone()
            };
            ids.insert(project.id.clone(), id);
            self.plan.projects.push(PlannedProject {
                name: project.name.clone(),
                new,
                items: 0,
            });
        }
        ids
    }

    /// Notes what becomes of an item, and makes it so.
    fn put(&mut self, item: Item, project: Option<usize>, verdict: Verdict) {
        let Verdict {
            action,
            because,
            twin,
            taken,
        } = verdict;
        let row = PlannedItem {
            id: item.id.clone(),
            kind: item.data.kind(),
            name: item.name.clone(),
            detail: item.data.detail(),
            project: item
                .project_id
                .as_ref()
                .and_then(|id| self.data.projects.iter().find(|p| p.id == *id))
                .map(|p| p.name.clone()),
            folder: item.folder.clone(),
            action,
            because,
            twin: twin.as_ref().map(|twin| twin.name.clone()),
            taken,
        };
        self.plan.items.push(row);
        let outcome = &mut self.plan.outcome;
        if !taken {
            outcome.skipped += 1;
            if let Some(twin) = twin {
                self.ids.insert(item.id, twin.id);
            }
            return;
        }
        if let Some(project) = project.and_then(|at| self.plan.projects.get_mut(at)) {
            project.items += 1;
        }
        self.taken.push(item.id.clone());
        let place = self.places.get(item.id.as_str());
        if let Some(old) = place.and_then(|at| self.data.items.get_mut(*at)) {
            outcome.updated += 1;
            *old = replaced(old, item, self.now);
        } else {
            outcome.added += 1;
            self.data.items.push(item);
        }
    }

    /// Brings in what is not an item. Host keys the user accepted are never
    /// replaced by a file's.
    fn extras(&mut self, incoming: &VaultData) {
        let outcome = &mut self.plan.outcome;
        let lost: Vec<&Id> = incoming
            .items
            .iter()
            .map(|item| &item.id)
            .filter(|id| {
                !self.taken.contains(id)
                    && !self.ids.contains_key(*id)
                    && !self.places.contains_key(id.as_str())
            })
            .collect();
        for query in &incoming.queries {
            if query
                .connection_id
                .as_ref()
                .is_some_and(|id| lost.contains(&id))
            {
                continue;
            }
            let mut query = query.clone();
            redirect(&mut query.connection_id, &self.ids);
            let same = |q: &crate::model::SavedQuery| {
                q.name == query.name
                    && q.text == query.text
                    && q.connection_id == query.connection_id
            };
            let there = self.data.queries.iter().any(same);
            let place = self.data.queries.iter().position(|q| q.id == query.id);
            match place.and_then(|at| self.data.queries.get_mut(at)) {
                Some(known) if known.updated_at < query.updated_at && !same(known) => {
                    *known = query;
                }
                Some(_) => continue,
                None if there => continue,
                None => self.data.queries.push(query),
            }
            outcome.queries += 1;
        }
        for snippet in &incoming.snippets {
            if snippet
                .connection_id
                .as_ref()
                .is_some_and(|id| lost.contains(&id))
            {
                continue;
            }
            let mut snippet = snippet.clone();
            redirect(&mut snippet.connection_id, &self.ids);
            let same = |s: &crate::model::Snippet| {
                s.name == snippet.name
                    && s.command == snippet.command
                    && s.connection_id == snippet.connection_id
            };
            let there = self.data.snippets.iter().any(same);
            let place = self.data.snippets.iter().position(|s| s.id == snippet.id);
            match place.and_then(|at| self.data.snippets.get_mut(at)) {
                Some(known) if known.updated_at < snippet.updated_at && !same(known) => {
                    *known = snippet;
                }
                Some(_) => continue,
                None if there => continue,
                None => self.data.snippets.push(snippet),
            }
            outcome.snippets += 1;
        }
        for host in &incoming.known_hosts {
            if self.data.known_host(&host.host, host.port).is_none() {
                self.data.known_hosts.push(host.clone());
                outcome.hosts += 1;
            }
        }
    }

    fn finish(mut self) -> (VaultData, Plan) {
        for item in &mut self.data.items {
            if self.taken.contains(&item.id) {
                point_to(&mut item.data, &self.ids);
            }
        }
        self.data.mend_references();
        self.plan.outcome.projects = self.plan.projects.iter().filter(|p| p.new).count();
        (self.data, self.plan)
    }
}

struct Verdict {
    action: Action,
    because: Because,
    twin: Option<Reference>,
    taken: bool,
}

/// What the vault's own version of an item, `old`, makes of the file's.
fn against_itself(item: &Item, old: &Item) -> (Action, Because) {
    if old.trashed_at.is_some() {
        (Action::Update, Because::Trashed)
    } else if same(item, old) || item.updated_at == old.updated_at {
        (Action::Nothing, Because::Same)
    } else if item.updated_at > old.updated_at {
        (Action::Update, Because::Newer)
    } else {
        (Action::Update, Because::Older)
    }
}

/// The vault with a file merged in, and what that did. `choices` says yes or
/// no to single items, by their id in the file.
pub(super) fn merge(
    current: &VaultData,
    incoming: &VaultData,
    choices: &HashMap<Id, bool>,
    now: u64,
) -> (VaultData, Plan) {
    let mut work = Work::new(current, now);
    let had = work.data.projects.len();
    let projects = work.projects(incoming);
    let mut known = Known::default();
    for item in current.items.iter().filter(|i| i.trashed_at.is_none()) {
        known.add(item.clone());
    }
    for item in &incoming.items {
        let mut item = item.clone();
        let project = incoming
            .projects
            .iter()
            .position(|p| Some(&p.id) == item.project_id.as_ref());
        redirect(&mut item.project_id, &projects);
        let old = work.places.get(item.id.as_str()).copied();
        let old = old.and_then(|at| current.items.get(at));
        let (action, because, twin) = if let Some(old) = old {
            let (action, because) = against_itself(&item, old);
            (action, because, None)
        } else {
            match known.twin(&item) {
                Some(twin) if adds_nothing(&item, twin) => {
                    (Action::Add, Because::Duplicate, Some(twin.into()))
                }
                Some(twin) => (Action::Add, Because::Similar, Some(twin.into())),
                None => (Action::Add, Because::New, None),
            }
        };
        let usual = !matches!(because, Because::Same | Because::Older | Because::Duplicate);
        let taken = action != Action::Nothing && choices.get(&item.id).copied().unwrap_or(usual);
        if taken && old.is_none() {
            known.add(item.clone());
        }
        work.put(
            item,
            project,
            Verdict {
                action,
                because,
                twin,
                taken,
            },
        );
    }
    work.extras(incoming);
    let had_items = |id: &Id| {
        incoming
            .items
            .iter()
            .any(|i| i.project_id.as_ref() == Some(id))
    };
    let unused: Vec<Id> = work
        .data
        .projects
        .iter()
        .skip(had)
        .filter(|p| had_items(&p.id))
        .filter(|p| {
            !work
                .data
                .items
                .iter()
                .any(|i| i.project_id.as_ref() == Some(&p.id))
        })
        .map(|p| p.id.clone())
        .collect();
    work.data.projects.retain(|p| !unused.contains(&p.id));
    let kept = &work.data.projects;
    work.plan.projects.retain(|row| {
        kept.iter()
            .any(|p| p.name.to_lowercase() == row.name.to_lowercase())
    });
    work.finish()
}

/// The vault as the file has it. What the file does not have goes to the
/// trash, so a replacement by mistake can be taken back.
pub(super) fn replace(current: &VaultData, incoming: &VaultData, now: u64) -> (VaultData, Plan) {
    let mut work = Work::new(current, now);
    work.data.projects.clone_from(&incoming.projects);
    work.data.queries.clear();
    work.data.snippets.clear();
    work.data.known_hosts.clear();
    for project in &incoming.projects {
        work.plan.projects.push(PlannedProject {
            name: project.name.clone(),
            new: !current.projects.iter().any(|p| p.id == project.id),
            items: 0,
        });
    }
    for item in &incoming.items {
        let project = incoming
            .projects
            .iter()
            .position(|p| Some(&p.id) == item.project_id.as_ref());
        let old = work.places.get(item.id.as_str()).copied();
        let (action, because) = match old.and_then(|at| current.items.get(at)) {
            Some(old) if old.trashed_at.is_none() && same(item, old) => {
                (Action::Nothing, Because::Same)
            }
            Some(old) => match against_itself(item, old) {
                (_, Because::Same) => (Action::Update, Because::Newer),
                verdict => verdict,
            },
            None => (Action::Add, Because::New),
        };
        work.put(
            item.clone(),
            project,
            Verdict {
                action,
                because,
                twin: None,
                taken: action != Action::Nothing,
            },
        );
    }
    work.extras(incoming);
    let stays: std::collections::HashSet<&Id> = incoming.items.iter().map(|i| &i.id).collect();
    for item in &mut work.data.items {
        if !stays.contains(&item.id) && item.trashed_at.is_none() {
            work.plan.removed.push((&*item).into());
            item.trashed_at = Some(now);
        }
    }
    work.plan.outcome.removed = work.plan.removed.len();
    work.finish()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::model::{
        CodeKey, CustomField, KnownHost, Project, SavedQuery, Secret, Settings, Snippet,
        SshConnection, SshKey,
    };

    /// A good id that says who it is.
    fn id(name: &str) -> Id {
        format!("{:0<32}", hex::encode(name))
    }

    fn item(name: &str, project: Option<&str>, at: u64, data: ItemData) -> Item {
        Item {
            id: id(name),
            project_id: project.map(id),
            folder: String::new(),
            name: name.into(),
            favorite: false,
            tags: Vec::new(),
            notes: Secret::default(),
            created_at: at,
            updated_at: at,
            last_used_at: None,
            trashed_at: None,
            data,
        }
    }

    fn login(user: &str, password: &str, url: &str) -> ItemData {
        ItemData::Login(Login {
            username: user.into(),
            password: password.into(),
            urls: vec![url.into()],
            ..Login::default()
        })
    }

    fn ssh(host: &str, jump: Option<Id>, key: Option<Id>) -> ItemData {
        ItemData::Ssh(SshConnection {
            host: host.into(),
            port: 22,
            jump_id: jump,
            auth: key.map_or(SshAuth::Agent, |key_id| SshAuth::Key { key_id }),
            ..SshConnection::default()
        })
    }

    fn project(name: &str, at: u64) -> Project {
        Project {
            id: id(name),
            name: name.into(),
            notes: String::new(),
            created_at: at,
            updated_at: at,
        }
    }

    fn vault(projects: Vec<Project>, items: Vec<Item>) -> VaultData {
        VaultData {
            projects,
            items,
            ..VaultData::default()
        }
    }

    fn reasons(plan: &Plan) -> Vec<(&str, Because, bool)> {
        plan.items
            .iter()
            .map(|row| (row.name.as_str(), row.because, row.taken))
            .collect()
    }

    #[test]
    fn merging_a_backup_takes_what_is_newer_and_says_why() {
        let mail = |at, password: &str| {
            item(
                "mail",
                Some("Acme"),
                at,
                login("jo", password, "a.example.com"),
            )
        };
        let note = |name: &str, at, text: &str| Item {
            notes: text.into(),
            ..item(name, None, at, ItemData::Note)
        };
        let mut binned = note("binned", 5, "x");
        binned.trashed_at = Some(6);
        let current = vault(
            vec![project("Acme", 1)],
            vec![
                mail(10, "old"),
                note("same", 5, "x"),
                note("ahead", 9, "new"),
                binned,
            ],
        );
        let incoming = vault(
            vec![project("Acme", 2), project("Fresh", 1), project("Empty", 1)],
            vec![
                mail(20, "new"),
                note("same", 5, "x"),
                note("ahead", 3, "old"),
                note("binned", 5, "x"),
                item("extra", Some("Fresh"), 1, ItemData::Note),
            ],
        );
        let (data, plan) = merge(&current, &incoming, &HashMap::new(), 100);
        assert_eq!(
            reasons(&plan),
            [
                ("mail", Because::Newer, true),
                ("same", Because::Same, false),
                ("ahead", Because::Older, false),
                ("binned", Because::Trashed, true),
                ("extra", Because::New, true),
            ]
        );
        assert_eq!(
            plan.outcome,
            Outcome {
                added: 1,
                updated: 2,
                skipped: 2,
                projects: 2,
                ..Outcome::default()
            }
        );
        let names: Vec<_> = data.projects.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["Acme", "Fresh", "Empty"]);
        let ItemData::Login(login) = &data.item(&id("mail")).unwrap().data else {
            unreachable!()
        };
        assert_eq!(login.password.expose(), "new");
        assert_eq!(login.history[0].password.expose(), "old");
        assert_eq!(data.item(&id("ahead")).unwrap().notes.expose(), "new");
        assert_eq!(data.item(&id("binned")).unwrap().trashed_at, None);

        let (again, plan) = merge(&data, &incoming, &HashMap::new(), 101);
        assert_eq!((plan.outcome.added, plan.outcome.updated), (0, 0));
        assert_eq!(again, data);
    }

    #[test]
    fn another_file_with_the_same_accounts_adds_only_what_is_new() {
        let current = vault(
            Vec::new(),
            vec![item(
                "Panel",
                None,
                1,
                login("jo@x.example", "pw", "https://www.panel.example.com/login"),
            )],
        );
        let incoming = vault(
            vec![project("Work", 1)],
            vec![
                item(
                    "panel.example.com",
                    Some("Work"),
                    1,
                    login("JO@x.example", "pw", "panel.example.com"),
                ),
                item(
                    "Other password",
                    None,
                    1,
                    login("jo@x.example", "other", "panel.example.com"),
                ),
                item(
                    "Other user",
                    None,
                    1,
                    login("al", "pw", "panel.example.com"),
                ),
                item("Twice", None, 1, login("al", "pw", "panel.example.com")),
            ],
        );
        let (data, plan) = merge(&current, &incoming, &HashMap::new(), 9);
        assert_eq!(
            reasons(&plan),
            [
                ("panel.example.com", Because::Duplicate, false),
                ("Other password", Because::Similar, true),
                ("Other user", Because::New, true),
                ("Twice", Because::Duplicate, false),
            ]
        );
        assert_eq!(plan.items[0].twin.as_deref(), Some("Panel"));
        assert_eq!(plan.items[3].twin.as_deref(), Some("Other user"));
        assert_eq!(data.items.len(), 3);
        assert_eq!(
            (data.projects.len(), plan.outcome.projects),
            (0, 0),
            "nothing went in it"
        );

        let choices = HashMap::from([(id("panel.example.com"), true), (id("Other user"), false)]);
        let (data, plan) = merge(&current, &incoming, &choices, 9);
        let taken: Vec<_> = plan.items.iter().map(|row| row.taken).collect();
        assert_eq!(taken, [true, true, false, true]);
        assert_eq!(data.projects.len(), 1);
    }

    #[test]
    fn a_duplicate_with_more_in_it_is_not_a_duplicate() {
        let plain = item("a", None, 1, login("jo", "pw", "x.example"));
        let with = |change: fn(&mut Login)| {
            let mut item = Item {
                id: id("b"),
                ..plain.clone()
            };
            if let ItemData::Login(login) = &mut item.data {
                change(login);
            }
            merge(
                &vault(Vec::new(), vec![plain.clone()]),
                &vault(Vec::new(), vec![item]),
                &HashMap::new(),
                2,
            )
            .1
            .items[0]
                .because
        };
        assert_eq!(with(|_| {}), Because::Duplicate);
        assert_eq!(with(|l| l.password = Secret::default()), Because::Duplicate);
        assert_eq!(
            with(|l| l.codes.push(CodeKey {
                label: String::new(),
                secret: "GEZDGNBVGY3TQOJQ".into()
            })),
            Because::Similar
        );
        assert_eq!(
            with(|l| l.fields.push(CustomField {
                label: "PIN".into(),
                value: "1".into(),
                hidden: true
            })),
            Because::Similar
        );
    }

    #[test]
    fn connections_find_the_keys_and_hosts_the_vault_already_has() {
        let key = |name: &str| {
            item(
                name,
                None,
                1,
                ItemData::SshKey(SshKey {
                    private_key: "k".into(),
                    fingerprint: "SHA256:x".into(),
                    ..SshKey::default()
                }),
            )
        };
        let current = vault(
            Vec::new(),
            vec![
                key("my key"),
                item("gate", None, 1, ssh("gate.example.com", None, None)),
            ],
        );
        let mut incoming = vault(
            Vec::new(),
            vec![
                item(
                    "web",
                    None,
                    1,
                    ssh("web.example.com", Some(id("bastion")), Some(id("deploy"))),
                ),
                item("bastion", None, 1, ssh("GATE.example.com", None, None)),
                key("deploy"),
            ],
        );
        for (name, connection) in [("q1", "bastion"), ("q2", "web")] {
            incoming.snippets.push(Snippet {
                id: id(name),
                connection_id: Some(id(connection)),
                name: name.into(),
                command: "ls".into(),
                updated_at: 1,
            });
        }
        let (data, plan) = merge(&current, &incoming, &HashMap::new(), 2);
        assert_eq!(plan.outcome.added, 1);
        let ItemData::Ssh(web) = &data.item(&id("web")).unwrap().data else {
            unreachable!()
        };
        assert_eq!(web.jump_id, Some(id("gate")));
        assert_eq!(
            web.auth,
            SshAuth::Key {
                key_id: id("my key")
            }
        );
        assert_eq!(data.snippets[0].connection_id, Some(id("gate")));

        let without = HashMap::from([(id("web"), false)]);
        let (data, plan) = merge(&current, &incoming, &without, 2);
        assert_eq!((data.snippets.len(), plan.outcome.snippets), (1, 1));
    }

    #[test]
    fn an_accepted_host_key_is_not_replaced_by_a_files() {
        let host = |host: &str, fingerprint: &str| KnownHost {
            host: host.into(),
            port: 22,
            algorithm: "ssh-ed25519".into(),
            fingerprint: fingerprint.into(),
            added_at: 1,
        };
        let mut current = VaultData::default();
        current.known_hosts.push(host("a", "mine"));
        let incoming = VaultData {
            known_hosts: vec![host("A", "theirs"), host("b", "new")],
            ..VaultData::default()
        };
        let (data, plan) = merge(&current, &incoming, &HashMap::new(), 2);
        assert_eq!(data.known_host("a", 22).unwrap().fingerprint, "mine");
        assert_eq!((data.known_hosts.len(), plan.outcome.hosts), (2, 1));
    }

    #[test]
    fn replacing_keeps_the_rest_in_the_trash_and_the_settings() {
        let query = |name: &str| SavedQuery {
            id: id(name),
            connection_id: None,
            name: name.into(),
            text: "select 1".into(),
            updated_at: 1,
        };
        let mut current = vault(
            vec![project("Old", 1)],
            vec![
                item("mine", Some("Old"), 1, ItemData::Note),
                item("both", None, 9, ItemData::Note),
            ],
        );
        current.settings = Settings {
            lock_after_minutes: 3,
            ..Settings::default()
        };
        current.queries.push(query("mine"));
        let mut incoming = vault(
            vec![project("New", 1)],
            vec![
                Item {
                    notes: "older".into(),
                    ..item("both", Some("New"), 2, ItemData::Note)
                },
                item("theirs", None, 2, ItemData::Note),
            ],
        );
        incoming.queries.push(query("theirs"));
        let (data, plan) = replace(&current, &incoming, 50);
        assert_eq!(
            plan.outcome,
            Outcome {
                added: 1,
                updated: 1,
                removed: 1,
                projects: 1,
                queries: 1,
                ..Outcome::default()
            }
        );
        assert_eq!(plan.removed[0].name, "mine");
        let mine = data.item(&id("mine")).unwrap();
        assert_eq!((mine.trashed_at, &mine.project_id), (Some(50), &None));
        assert_eq!(data.item(&id("both")).unwrap().notes.expose(), "older");
        assert_eq!(data.settings.lock_after_minutes, 3);
        assert_eq!((data.projects.len(), data.queries.len()), (1, 1));
        assert_eq!(data.queries[0].name, "theirs");
    }

    #[test]
    fn items_go_where_the_user_says() {
        let mut dns = item("dns", Some("Other"), 1, ItemData::Note);
        dns.folder = "Zone".into();
        let mut deep = item("deep", None, 1, ItemData::Note);
        deep.folder = "Acme/Hosting/EU".into();
        let file = vault(
            vec![project("Other", 1)],
            vec![dns, deep, item("loose", None, 1, ItemData::Note)],
        );
        let current = vault(vec![project("Acme", 1)], Vec::new());
        let places = |project: Destination, groups| {
            let out = arrange(file.clone(), &Placement { project, groups }, &current, 9);
            let (_, plan) = merge(&current, &out, &HashMap::new(), 9);
            plan.items
                .iter()
                .map(|row| format!("{}|{}", row.project.clone().unwrap_or_default(), row.folder))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            places(Destination::Keep, Groups::Folders),
            ["Other|Zone", "|Acme/Hosting/EU", "|"]
        );
        assert_eq!(
            places(Destination::Keep, Groups::Projects),
            ["Other|Zone", "Acme|Hosting/EU", "|"]
        );
        assert_eq!(
            places(Destination::Project { id: id("Acme") }, Groups::Folders),
            ["Acme|Other/Zone", "Acme|Acme/Hosting/EU", "Acme|"]
        );
        assert_eq!(
            places(
                Destination::New {
                    name: " Moved ".into()
                },
                Groups::Folders
            ),
            ["Moved|Other/Zone", "Moved|Acme/Hosting/EU", "Moved|"]
        );
        assert_eq!(
            places(
                Destination::New {
                    name: "other".into()
                },
                Groups::Folders
            )[0],
            "other|Zone"
        );
    }

    #[test]
    fn contents_are_made_safe() {
        let odd = |id: &str, name: &str| Item {
            id: id.into(),
            ..item(name, None, 500, ItemData::Note)
        };
        let mut data = vault(
            vec![
                Project {
                    id: "../x".into(),
                    ..project("Acme", 900)
                },
                Project {
                    id: "y".into(),
                    ..project("ACME ", 1)
                },
            ],
            vec![
                odd("../../etc", " "),
                Item {
                    data: ssh("h", Some("../../etc".into()), None),
                    ..odd("dup", "a")
                },
                odd("dup", "b"),
                Item {
                    trashed_at: Some(1),
                    ..odd("t", "gone")
                },
            ],
        );
        data.items[1].project_id = Some("y".into());
        tidy(&mut data, 100);
        assert_eq!(data.items.len(), 3);
        assert!(data
            .items
            .iter()
            .all(|i| i.id.len() == 32 && i.updated_at == 100));
        assert_ne!(data.items[1].id, data.items[2].id);
        assert_eq!(data.items[0].name, "Untitled");
        assert_eq!(data.projects.len(), 1);
        assert_eq!(
            data.items[1].project_id.as_ref(),
            Some(&data.projects[0].id)
        );
        let ItemData::Ssh(ssh) = &data.items[1].data else {
            unreachable!()
        };
        assert_eq!(ssh.jump_id, None, "a note is no jump host");
    }
}
