//! The changes the UI can make, as pure functions of the contents. `now` is
//! Unix seconds, read by the caller.

use serde::Deserialize;

use crate::error::VaultError;
use crate::model::{
    new_id, Id, Item, ItemData, KnownHost, Login, OldPassword, Project, SavedQuery, Secret,
    Snippet, SshAuth, VaultData,
};
use crate::totp::Totp;

/// How many old passwords a login remembers.
const HISTORY: usize = 10;

/// A new item, or the new state of the item `id`.
#[derive(Debug, Clone, Deserialize)]
pub struct ItemDraft {
    /// The item to change; `None` makes a new one.
    #[serde(default)]
    pub id: Option<Id>,
    /// Its project.
    #[serde(default)]
    pub project_id: Option<Id>,
    /// Its folder.
    #[serde(default)]
    pub folder: String,
    /// Its name.
    pub name: String,
    /// Whether it is pinned.
    #[serde(default)]
    pub favorite: bool,
    /// Its labels.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Its notes.
    #[serde(default)]
    pub notes: Secret,
    /// What it is.
    pub data: ItemData,
}

/// A new project, or the new state of the project `id`.
#[derive(Debug, Clone, Deserialize)]
pub struct ProjectDraft {
    /// The project to change; `None` makes a new one.
    #[serde(default)]
    pub id: Option<Id>,
    /// Its name.
    pub name: String,
    /// Its notes.
    #[serde(default)]
    pub notes: String,
}

/// What happens to the items of a project that goes away.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectRemoval {
    /// They stay, without a project.
    KeepItems,
    /// They go to the trash.
    TrashItems,
}

pub(crate) fn name_of(name: &str) -> Result<String, VaultError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(VaultError::Invalid("Give it a name.".to_owned()));
    }
    Ok(name.to_owned())
}

/// `a//b/ ` as `a/b`.
pub(crate) fn folder_of(folder: &str) -> String {
    folder
        .split('/')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

pub(crate) fn tags_of(tags: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for tag in tags {
        let tag = tag.trim();
        if !tag.is_empty() && !out.iter().any(|t| t.eq_ignore_ascii_case(tag)) {
            out.push(tag.to_owned());
        }
    }
    out
}

/// Whether `text` is a day that exists, as `YYYY-MM-DD`.
pub(crate) fn is_day(text: &str) -> bool {
    let parts: Vec<Option<u32>> = text.split('-').map(|part| part.parse().ok()).collect();
    let [Some(year), Some(month), Some(day)] = parts.as_slice() else {
        return false;
    };
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        2 => 28 + u32::from(leap),
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return false,
    };
    text.len() == 10 && (1..=days).contains(day)
}

/// Drops the lines left empty in the form, and the spaces around labels.
fn tidy_codes(login: &mut Login) {
    login
        .codes
        .retain(|code| !code.secret.expose().trim().is_empty());
    for code in &mut login.codes {
        code.label = code.label.trim().to_owned();
    }
}

/// Refuses what would only be found wrong later: a two-factor secret that
/// makes no codes, a day that does not exist.
fn check_values(data: &ItemData) -> Result<(), VaultError> {
    match data {
        ItemData::Login(login) => login
            .codes
            .iter()
            .try_for_each(|code| Totp::parse(code.secret.expose()).map(|_| ())),
        ItemData::Token(token) if !token.expires_on.is_empty() && !is_day(&token.expires_on) => {
            Err(VaultError::Invalid(
                "Write the day it expires as year-month-day, e.g. 2027-01-31.".to_owned(),
            ))
        }
        _ => Ok(()),
    }
}

/// Two histories as one, newest first, without what both have.
pub(crate) fn merge_history(one: &[OldPassword], other: &[OldPassword]) -> Vec<OldPassword> {
    let mut all: Vec<OldPassword> = one.to_vec();
    for old in other {
        if !all.iter().any(|known| known.password == old.password) {
            all.push(old.clone());
        }
    }
    all.sort_by_key(|old| std::cmp::Reverse(old.replaced_at));
    all.truncate(HISTORY);
    all
}

/// Keeps the history on the vault's side: a draft's is ignored, and a replaced
/// password is added to it.
fn remember_password(old: Option<&ItemData>, new: &mut Login, now: u64) {
    let Some(ItemData::Login(old)) = old else {
        return;
    };
    new.history.clone_from(&old.history);
    if !old.password.is_empty() && old.password != new.password {
        new.history.insert(
            0,
            OldPassword {
                password: old.password.clone(),
                replaced_at: now,
            },
        );
        new.history.truncate(HISTORY);
    }
}

impl VaultData {
    /// The item `id`, trashed or not.
    pub fn item(&self, id: &str) -> Result<&Item, VaultError> {
        self.items
            .iter()
            .find(|i| i.id == id)
            .ok_or_else(|| VaultError::NotFound("item".to_owned()))
    }

    fn item_mut(&mut self, id: &str) -> Result<&mut Item, VaultError> {
        self.items
            .iter_mut()
            .find(|i| i.id == id)
            .ok_or_else(|| VaultError::NotFound("item".to_owned()))
    }

    fn has_project(&self, id: Option<&Id>) -> Result<(), VaultError> {
        match id {
            Some(id) if !self.projects.iter().any(|p| p.id == *id) => {
                Err(VaultError::NotFound("project".to_owned()))
            }
            _ => Ok(()),
        }
    }

    /// Creates or changes an item and returns its id. References must hold: an
    /// SSH item cannot be reached through itself, directly or in a circle.
    pub fn save_item(&mut self, draft: ItemDraft, now: u64) -> Result<Id, VaultError> {
        self.has_project(draft.project_id.as_ref())?;
        let id = draft.id.clone().unwrap_or_else(new_id);
        let current = draft
            .id
            .as_deref()
            .map(|id| self.item(id))
            .transpose()?
            .cloned();
        let mut data = draft.data;
        if let ItemData::Login(login) = &mut data {
            tidy_codes(login);
        }
        check_values(&data)?;
        self.check_references(&id, &data)?;
        if let ItemData::Login(login) = &mut data {
            remember_password(current.as_ref().map(|i| &i.data), login, now);
        }
        let item = Item {
            id: id.clone(),
            project_id: draft.project_id,
            folder: folder_of(&draft.folder),
            name: name_of(&draft.name)?,
            favorite: draft.favorite,
            tags: tags_of(draft.tags),
            notes: draft.notes,
            created_at: current.as_ref().map_or(now, |i| i.created_at),
            updated_at: now,
            last_used_at: current.as_ref().and_then(|i| i.last_used_at),
            trashed_at: current.as_ref().and_then(|i| i.trashed_at),
            data,
        };
        if current.is_some() {
            *self.item_mut(&id)? = item;
        } else {
            self.items.push(item);
        }
        Ok(id)
    }

    fn check_references(&self, id: &str, data: &ItemData) -> Result<(), VaultError> {
        let ssh = |target: &str| match self.items.iter().find(|i| i.id == target).map(|i| &i.data) {
            Some(ItemData::Ssh(ssh)) => Ok(ssh),
            _ => Err(VaultError::Invalid(
                "The SSH connection to go through is not in the vault any more.".to_owned(),
            )),
        };
        match data {
            ItemData::Database(db) => {
                if let Some(target) = &db.ssh_id {
                    ssh(target)?;
                }
            }
            ItemData::Ssh(conn) => {
                if let SshAuth::Key { key_id } = &conn.auth {
                    let is_key = self
                        .items
                        .iter()
                        .any(|i| i.id == *key_id && matches!(i.data, ItemData::SshKey(_)));
                    if !is_key {
                        return Err(VaultError::Invalid(
                            "The SSH key is not in the vault any more.".to_owned(),
                        ));
                    }
                }
                let mut next = conn.jump_id.clone();
                let mut hops = 0;
                while let Some(target) = next.take() {
                    hops += 1;
                    if target == id || hops > 8 {
                        return Err(VaultError::Invalid(
                            "A connection cannot go through itself: choose another jump host."
                                .to_owned(),
                        ));
                    }
                    next.clone_from(&ssh(&target)?.jump_id);
                }
            }
            _ => {}
        }
        Ok(())
    }

    /// The items that need `id` to work: connections signing in with a key or
    /// going through a host.
    #[must_use]
    pub fn used_by(&self, id: &str) -> Vec<&Item> {
        self.items
            .iter()
            .filter(|item| match &item.data {
                ItemData::Ssh(ssh) => {
                    ssh.jump_id.as_deref() == Some(id)
                        || matches!(&ssh.auth, SshAuth::Key { key_id } if key_id == id)
                }
                ItemData::Database(db) => db.ssh_id.as_deref() == Some(id),
                _ => false,
            })
            .collect()
    }

    /// Notes that an item was used, for "recent".
    pub fn touch_item(&mut self, id: &str, now: u64) -> Result<(), VaultError> {
        self.item_mut(id)?.last_used_at = Some(now);
        Ok(())
    }

    /// Pins or unpins an item.
    pub fn set_favorite(&mut self, id: &str, favorite: bool) -> Result<(), VaultError> {
        self.item_mut(id)?.favorite = favorite;
        Ok(())
    }

    /// Moves items to a project and folder.
    pub fn move_items(
        &mut self,
        ids: &[Id],
        project_id: Option<&Id>,
        folder: &str,
    ) -> Result<(), VaultError> {
        self.has_project(project_id)?;
        for id in ids {
            let item = self.item_mut(id)?;
            item.project_id = project_id.cloned();
            item.folder = folder_of(folder);
        }
        Ok(())
    }

    /// Adds a label to items; the ones that have it stay as they are.
    pub fn tag_items(&mut self, ids: &[Id], tag: &str) -> Result<(), VaultError> {
        for id in ids {
            let item = self.item_mut(id)?;
            let mut tags = std::mem::take(&mut item.tags);
            tags.push(tag.to_owned());
            item.tags = tags_of(tags);
        }
        Ok(())
    }

    /// Renames a folder of a project (or of the items without one), with the
    /// folders in it. An empty new name puts the items outside any folder.
    pub fn rename_folder(&mut self, project_id: Option<&Id>, from: &str, to: &str) -> usize {
        let (from, to) = (folder_of(from), folder_of(to));
        if from.is_empty() {
            return 0;
        }
        let mut moved = 0;
        for item in self
            .items
            .iter_mut()
            .filter(|i| i.project_id.as_ref() == project_id)
        {
            let rest = match item.folder.strip_prefix(&from) {
                Some(rest) if rest.is_empty() || rest.starts_with('/') => rest,
                _ => continue,
            };
            item.folder = folder_of(&format!("{to}{rest}"));
            moved += 1;
        }
        moved
    }

    /// Lets go of references that lead nowhere, for contents that come from a
    /// file: a connection through a host that was left out connects directly.
    pub(crate) fn mend_references(&mut self) {
        let projects: Vec<Id> = self.projects.iter().map(|p| p.id.clone()).collect();
        for item in &mut self.items {
            if item
                .project_id
                .as_ref()
                .is_some_and(|id| !projects.contains(id))
            {
                item.project_id = None;
            }
        }
        for at in 0..self.items.len() {
            let Some(item) = self.items.get(at) else {
                continue;
            };
            let mut data = item.data.clone();
            if let ItemData::Ssh(ssh) = &mut data {
                if let SshAuth::Key { key_id } = &ssh.auth {
                    let known = self
                        .items
                        .iter()
                        .any(|i| i.id == *key_id && matches!(i.data, ItemData::SshKey(_)));
                    if !known {
                        ssh.auth = SshAuth::Agent;
                    }
                }
            }
            if self.check_references(&item.id, &data).is_err() {
                match &mut data {
                    ItemData::Ssh(ssh) => ssh.jump_id = None,
                    ItemData::Database(db) => db.ssh_id = None,
                    _ => {}
                }
            }
            if let Some(item) = self.items.get_mut(at) {
                item.data = data;
            }
        }
        let known: Vec<&Id> = self.items.iter().map(|i| &i.id).collect();
        let alive = |id: &Option<Id>| id.as_ref().is_none_or(|id| known.contains(&id));
        self.queries.retain(|q| alive(&q.connection_id));
        self.snippets.retain(|s| alive(&s.connection_id));
    }

    /// Copies an item under a new id and name, and returns the id.
    pub fn duplicate_item(&mut self, id: &str, now: u64) -> Result<Id, VaultError> {
        let mut copy = self.item(id)?.clone();
        copy.id = new_id();
        copy.name = format!("{} copy", copy.name);
        copy.created_at = now;
        copy.updated_at = now;
        copy.last_used_at = None;
        copy.trashed_at = None;
        if let ItemData::Login(login) = &mut copy.data {
            login.history.clear();
        }
        let id = copy.id.clone();
        self.items.push(copy);
        Ok(id)
    }

    /// Moves items to the trash.
    pub fn trash_items(&mut self, ids: &[Id], now: u64) -> Result<(), VaultError> {
        for id in ids {
            self.item_mut(id)?.trashed_at = Some(now);
        }
        Ok(())
    }

    /// Takes items out of the trash.
    pub fn restore_items(&mut self, ids: &[Id]) -> Result<(), VaultError> {
        for id in ids {
            self.item_mut(id)?.trashed_at = None;
        }
        Ok(())
    }

    /// Deletes trashed items for good, or with `None` everything in the trash.
    /// An item that is not in the trash is left alone.
    pub fn purge_items(&mut self, ids: Option<&[Id]>) -> usize {
        let before = self.items.len();
        self.items
            .retain(|i| i.trashed_at.is_none() || ids.is_some_and(|ids| !ids.contains(&i.id)));
        let kept: Vec<Id> = self.items.iter().map(|i| i.id.clone()).collect();
        let alive = |id: &Option<Id>| id.as_ref().is_none_or(|id| kept.contains(id));
        self.queries.retain(|q| alive(&q.connection_id));
        self.snippets.retain(|s| alive(&s.connection_id));
        before - self.items.len()
    }

    /// Creates or changes a project and returns its id.
    pub fn save_project(&mut self, draft: ProjectDraft, now: u64) -> Result<Id, VaultError> {
        let name = name_of(&draft.name)?;
        if self
            .projects
            .iter()
            .any(|p| Some(&p.id) != draft.id.as_ref() && p.name.eq_ignore_ascii_case(&name))
        {
            return Err(VaultError::Invalid(format!(
                "There is already a project named {name}."
            )));
        }
        let Some(id) = draft.id else {
            let id = new_id();
            self.projects.push(Project {
                id: id.clone(),
                name,
                notes: draft.notes,
                created_at: now,
                updated_at: now,
            });
            return Ok(id);
        };
        let project = self
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| VaultError::NotFound("project".to_owned()))?;
        project.name = name;
        project.notes = draft.notes;
        project.updated_at = now;
        Ok(id)
    }

    /// Puts the projects in the order of `ids`; ones not named keep their
    /// place after them.
    pub fn order_projects(&mut self, ids: &[Id]) {
        self.projects
            .sort_by_key(|p| ids.iter().position(|id| *id == p.id).unwrap_or(usize::MAX));
    }

    /// Removes a project.
    pub fn remove_project(
        &mut self,
        id: &str,
        items: ProjectRemoval,
        now: u64,
    ) -> Result<(), VaultError> {
        if !self.projects.iter().any(|p| p.id == id) {
            return Err(VaultError::NotFound("project".to_owned()));
        }
        self.projects.retain(|p| p.id != id);
        for item in self
            .items
            .iter_mut()
            .filter(|i| i.project_id.as_deref() == Some(id))
        {
            item.project_id = None;
            if items == ProjectRemoval::TrashItems && item.trashed_at.is_none() {
                item.trashed_at = Some(now);
            }
        }
        Ok(())
    }

    /// Creates or replaces a saved query by its id.
    pub fn save_query(&mut self, mut query: SavedQuery, now: u64) -> Result<Id, VaultError> {
        query.name = name_of(&query.name)?;
        query.updated_at = now;
        if query.id.is_empty() {
            query.id = new_id();
        }
        let id = query.id.clone();
        match self.queries.iter_mut().find(|q| q.id == id) {
            Some(current) => *current = query,
            None => self.queries.push(query),
        }
        Ok(id)
    }

    /// Creates or replaces a snippet by its id.
    pub fn save_snippet(&mut self, mut snippet: Snippet, now: u64) -> Result<Id, VaultError> {
        snippet.name = name_of(&snippet.name)?;
        snippet.updated_at = now;
        if snippet.id.is_empty() {
            snippet.id = new_id();
        }
        let id = snippet.id.clone();
        match self.snippets.iter_mut().find(|s| s.id == id) {
            Some(current) => *current = snippet,
            None => self.snippets.push(snippet),
        }
        Ok(id)
    }

    /// The accepted key of a host, if any.
    #[must_use]
    pub fn known_host(&self, host: &str, port: u16) -> Option<&KnownHost> {
        self.known_hosts
            .iter()
            .find(|k| k.port == port && k.host.eq_ignore_ascii_case(host))
    }

    /// Accepts a host key, replacing the one accepted before.
    pub fn trust_host(&mut self, host: KnownHost) {
        self.forget_host(&host.host, host.port);
        self.known_hosts.push(host);
    }

    /// Forgets the key of a host.
    pub fn forget_host(&mut self, host: &str, port: u16) {
        self.known_hosts
            .retain(|k| !(k.port == port && k.host.eq_ignore_ascii_case(host)));
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::model::{CodeKey, DatabaseConnection, SshConnection, SshKey};

    fn draft(id: Option<Id>, name: &str, data: ItemData) -> ItemDraft {
        ItemDraft {
            id,
            project_id: None,
            folder: String::new(),
            name: name.to_owned(),
            favorite: false,
            tags: Vec::new(),
            notes: Secret::default(),
            data,
        }
    }

    fn login(password: &str) -> ItemData {
        ItemData::Login(Login {
            password: password.into(),
            ..Login::default()
        })
    }

    fn ssh(jump: Option<&Id>) -> ItemData {
        ItemData::Ssh(SshConnection {
            host: "h".into(),
            jump_id: jump.cloned(),
            ..SshConnection::default()
        })
    }

    #[test]
    fn a_login_remembers_ten_old_passwords_whatever_the_draft_says() {
        let mut data = VaultData::default();
        let id = data
            .save_item(draft(None, " Mail ", login("p0")), 1)
            .unwrap();
        assert_eq!(data.item(&id).unwrap().name, "Mail");
        for n in 1..=12 {
            data.save_item(draft(Some(id.clone()), "Mail", login(&format!("p{n}"))), n)
                .unwrap();
        }
        data.save_item(draft(Some(id.clone()), "Renamed", login("p12")), 20)
            .unwrap();
        let item = data.item(&id).unwrap();
        let ItemData::Login(login) = &item.data else {
            unreachable!()
        };
        assert_eq!(login.history.len(), 10);
        assert_eq!(login.history[0].password.expose(), "p11");
        assert_eq!(login.history[0].replaced_at, 12);
        assert_eq!((item.created_at, item.updated_at), (1, 20));
    }

    #[test]
    fn names_folders_and_tags_are_tidied() {
        let mut data = VaultData::default();
        assert!(matches!(
            data.save_item(draft(None, "  ", ItemData::Note), 1),
            Err(VaultError::Invalid(_))
        ));
        let mut d = draft(None, "n", ItemData::Note);
        d.folder = "/ a //b/ ".into();
        d.tags = vec!["Prod".into(), " prod ".into(), String::new(), "eu".into()];
        let id = data.save_item(d, 1).unwrap();
        let item = data.item(&id).unwrap();
        assert_eq!(item.folder, "a/b");
        assert_eq!(item.tags, ["Prod", "eu"]);
    }

    #[test]
    fn connections_need_what_they_go_through() {
        let mut data = VaultData::default();
        let gone = "gone".to_owned();
        assert!(data
            .save_item(draft(None, "web", ssh(Some(&gone))), 1)
            .is_err());
        let bastion = data
            .save_item(draft(None, "bastion", ssh(None)), 1)
            .unwrap();
        let web = data
            .save_item(draft(None, "web", ssh(Some(&bastion))), 1)
            .unwrap();
        assert!(data
            .save_item(draft(Some(bastion.clone()), "bastion", ssh(Some(&web))), 1)
            .is_err());
        assert!(data
            .save_item(draft(Some(web.clone()), "web", ssh(Some(&web))), 1)
            .is_err());

        let key = data
            .save_item(draft(None, "key", ItemData::SshKey(SshKey::default())), 1)
            .unwrap();
        let with_key = |key_id: &Id| {
            ItemData::Ssh(SshConnection {
                auth: SshAuth::Key {
                    key_id: key_id.clone(),
                },
                ..SshConnection::default()
            })
        };
        data.save_item(draft(None, "db host", with_key(&key)), 1)
            .unwrap();
        assert!(data
            .save_item(draft(None, "db host", with_key(&web)), 1)
            .is_err());

        let db = |ssh_id: &Id| {
            ItemData::Database(DatabaseConnection {
                ssh_id: Some(ssh_id.clone()),
                ..DatabaseConnection::default()
            })
        };
        data.save_item(draft(None, "db", db(&bastion)), 1).unwrap();
        assert!(data.save_item(draft(None, "db", db(&key)), 1).is_err());
        let names = |id: &str| {
            data.used_by(id)
                .iter()
                .map(|i| i.name.clone())
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&bastion), ["web", "db"]);
        assert_eq!(names(&key), ["db host"]);
    }

    #[test]
    fn purge_empties_only_the_trash_and_what_hung_on_it() {
        let mut data = VaultData::default();
        let a = data.save_item(draft(None, "a", ItemData::Note), 1).unwrap();
        let b = data.save_item(draft(None, "b", ItemData::Note), 1).unwrap();
        let c = data.save_item(draft(None, "c", ItemData::Note), 1).unwrap();
        for id in [&a, &b] {
            data.save_query(
                SavedQuery {
                    id: String::new(),
                    connection_id: Some(id.clone()),
                    name: "q".into(),
                    text: String::new(),
                    updated_at: 0,
                },
                1,
            )
            .unwrap();
        }
        data.trash_items(&[a.clone(), c.clone()], 2).unwrap();
        assert_eq!(data.purge_items(Some(&[a.clone(), b.clone()])), 1);
        assert_eq!(data.queries.len(), 1);
        data.restore_items(std::slice::from_ref(&c)).unwrap();
        assert_eq!(data.purge_items(None), 0);
        data.trash_items(&[c], 3).unwrap();
        assert_eq!(data.purge_items(None), 1);
        assert_eq!(data.items.len(), 1);
    }

    #[test]
    fn projects_are_unique_ordered_and_leave_their_items_behind() {
        let mut data = VaultData::default();
        let make = |data: &mut VaultData, name: &str| {
            data.save_project(
                ProjectDraft {
                    id: None,
                    name: name.into(),
                    notes: String::new(),
                },
                1,
            )
        };
        let acme = make(&mut data, "Acme").unwrap();
        let beta = make(&mut data, "Beta").unwrap();
        assert!(make(&mut data, "acme").is_err());
        data.save_project(
            ProjectDraft {
                id: Some(acme.clone()),
                name: "ACME".into(),
                notes: String::new(),
            },
            2,
        )
        .unwrap();
        data.order_projects(std::slice::from_ref(&beta));
        assert_eq!(data.projects[0].id, beta);

        let mut d = draft(None, "a", ItemData::Note);
        d.project_id = Some(acme.clone());
        let a = data.save_item(d, 1).unwrap();
        let b = data.duplicate_item(&a, 2).unwrap();
        assert_eq!(data.item(&b).unwrap().name, "a copy");
        data.move_items(std::slice::from_ref(&b), Some(&beta), "x")
            .unwrap();
        data.remove_project(&acme, ProjectRemoval::KeepItems, 3)
            .unwrap();
        assert_eq!(data.item(&a).unwrap().project_id, None);
        assert_eq!(data.item(&a).unwrap().trashed_at, None);
        data.remove_project(&beta, ProjectRemoval::TrashItems, 3)
            .unwrap();
        assert_eq!(data.item(&b).unwrap().trashed_at, Some(3));
        assert!(data
            .remove_project(&beta, ProjectRemoval::KeepItems, 3)
            .is_err());
    }

    #[test]
    fn values_that_would_fail_later_are_refused_now() {
        let mut data = VaultData::default();
        let with_codes = |secrets: &[&str]| {
            ItemData::Login(Login {
                codes: secrets
                    .iter()
                    .map(|secret| CodeKey {
                        label: " Work ".into(),
                        secret: (*secret).into(),
                    })
                    .collect(),
                ..Login::default()
            })
        };
        let key = "GEZDGNBVGY3TQOJQ";
        assert!(data
            .save_item(draft(None, "a", with_codes(&["no"])), 1)
            .is_err());
        assert!(data
            .save_item(draft(None, "a", with_codes(&[key, "no"])), 1)
            .is_err());
        let id = data
            .save_item(draft(None, "a", with_codes(&[key, " ", key])), 1)
            .unwrap();
        let ItemData::Login(saved) = &data.item(&id).unwrap().data else {
            unreachable!()
        };
        assert_eq!(saved.codes.len(), 2, "an empty line is no code");
        assert_eq!(saved.codes[0].label, "Work");
        for (day, fine) in [
            ("2027-01-31", true),
            ("2028-02-29", true),
            ("2027-02-29", false),
            ("2027-13-01", false),
            ("31/01/2027", false),
            ("", true),
        ] {
            let token = ItemData::Token(crate::model::Token {
                expires_on: day.into(),
                ..crate::model::Token::default()
            });
            assert_eq!(
                data.save_item(draft(None, "t", token), 1).is_ok(),
                fine,
                "{day}"
            );
        }
    }

    #[test]
    fn folders_are_renamed_with_what_is_in_them() {
        let mut data = VaultData::default();
        let mut make = |folder: &str| {
            let mut d = draft(None, folder, ItemData::Note);
            d.folder = folder.into();
            data.save_item(d, 1).unwrap()
        };
        let ids = [make("Hosting"), make("Hosting/DNS"), make("Hosting2")];
        assert_eq!(data.rename_folder(None, "Hosting", "Infra/Hosting"), 2);
        let folders = |data: &VaultData| {
            ids.iter()
                .map(|id| data.item(id).unwrap().folder.clone())
                .collect::<Vec<_>>()
        };
        assert_eq!(
            folders(&data),
            ["Infra/Hosting", "Infra/Hosting/DNS", "Hosting2"]
        );
        assert_eq!(data.rename_folder(None, "Infra/Hosting", ""), 2);
        assert_eq!(folders(&data), ["", "DNS", "Hosting2"]);
        assert_eq!(data.rename_folder(None, "", "x"), 0);
        assert_eq!(data.rename_folder(Some(&"p".to_owned()), "DNS", "x"), 0);
    }

    #[test]
    fn a_label_is_added_once() {
        let mut data = VaultData::default();
        let a = data.save_item(draft(None, "a", ItemData::Note), 1).unwrap();
        let ids = std::slice::from_ref(&a);
        data.tag_items(ids, " Client ").unwrap();
        data.tag_items(ids, "client").unwrap();
        assert_eq!(data.item(&a).unwrap().tags, ["Client"]);
    }

    #[test]
    fn references_from_a_file_are_mended() {
        let mut data = VaultData::default();
        let a = data.save_item(draft(None, "a", ssh(None)), 1).unwrap();
        let b = data.save_item(draft(None, "b", ssh(Some(&a))), 1).unwrap();
        for item in &mut data.items {
            item.project_id = Some("gone".into());
            if let (ItemData::Ssh(ssh), true) = (&mut item.data, item.id == a) {
                ssh.jump_id = Some(b.clone());
                ssh.auth = SshAuth::Key {
                    key_id: "gone".into(),
                };
            }
        }
        data.mend_references();
        let jump = |id: &str| match &data.item(id).unwrap().data {
            ItemData::Ssh(ssh) => (ssh.jump_id.clone(), ssh.auth.clone()),
            _ => unreachable!(),
        };
        assert_eq!(jump(&a), (None, SshAuth::Agent));
        assert_eq!(jump(&b).0, Some(a.clone()));
        assert_eq!(data.item(&a).unwrap().project_id, None);
    }

    #[test]
    fn histories_merge_without_repeating() {
        let old = |password: &str, replaced_at| OldPassword {
            password: password.into(),
            replaced_at,
        };
        let merged = merge_history(&[old("a", 5), old("b", 3)], &[old("b", 9), old("c", 4)]);
        let order: Vec<_> = merged.iter().map(|o| o.password.expose()).collect();
        assert_eq!(order, ["a", "c", "b"]);
    }

    #[test]
    fn a_host_has_one_accepted_key() {
        let mut data = VaultData::default();
        let host = |fingerprint: &str| KnownHost {
            host: "Web.example.com".into(),
            port: 22,
            algorithm: "ssh-ed25519".into(),
            fingerprint: fingerprint.into(),
            added_at: 1,
        };
        data.trust_host(host("SHA256:a"));
        data.trust_host(host("SHA256:b"));
        assert_eq!(
            data.known_host("web.example.com", 22).unwrap().fingerprint,
            "SHA256:b"
        );
        assert!(data.known_host("web.example.com", 2222).is_none());
        data.forget_host("WEB.example.com", 22);
        assert!(data.known_hosts.is_empty());
    }
}
