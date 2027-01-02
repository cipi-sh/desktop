//! What goes in and out of the vault: Cipi's own encrypted backups, plain CSV
//! and JSON, other password managers' exports, and `~/.ssh/config`. The links
//! a Cipi server makes are read by [`CipiLink`], with a plan of its own.
//!
//! Everything read becomes [`Incoming`], a small vault of its own, so one plan
//! (what is new, changed, already there) and one preview serve them all.

mod backup;
mod bitwarden;
mod cipi_link;
mod entry;
mod link_format;
mod onepassword;
mod plain;
mod plan;
mod session;
mod ssh_config;
mod table;

use serde::{Deserialize, Serialize};

pub use backup::seal_backup;
pub use cipi_link::{
    check_link, CipiLink, LinkApiView, LinkChange, LinkChoices, LinkItem, LinkKind, LinkOutcome,
    LinkPreview,
};
pub use link_format::{LinkApi, MAX_LINK};
pub use plain::{to_csv, to_json};
pub use plan::{
    Action, Because, Destination, Groups, Mode, Outcome, Placement, Plan, PlannedItem,
    PlannedProject,
};
pub use session::{ImportSession, ImportState, ImportStep};
pub use ssh_config::read_ssh_config;
pub use table::{Column, ColumnChoice};

use crate::error::VaultError;
use crate::model::{Id, VaultData};

/// The largest file read. A vault of ten thousand items is a few megabytes.
pub const MAX_BYTES: usize = 32 * 1024 * 1024;

/// The most items one file may bring.
const MAX_ITEMS: usize = 20_000;

/// Where a file came from, as far as its shape tells.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    /// Cipi's encrypted backup.
    CipiBackup,
    /// Cipi's plain JSON export.
    CipiJson,
    /// Cipi's plain CSV export.
    CipiCsv,
    /// 1Password, CSV or 1PUX.
    OnePassword,
    /// Bitwarden or Vaultwarden, CSV or JSON.
    Bitwarden,
    /// `LastPass`.
    LastPass,
    /// Chrome, Edge, Brave and the like.
    Chrome,
    /// Safari or Apple's Passwords app.
    Safari,
    /// Firefox.
    Firefox,
    /// `KeePass` or `KeePassXC`.
    KeePass,
    /// Dashlane.
    Dashlane,
    /// Proton Pass.
    ProtonPass,
    /// `NordPass`.
    NordPass,
    /// An OpenSSH client configuration.
    SshConfig,
    /// Some other CSV: its columns are a guess to be checked.
    OtherCsv,
}

impl Source {
    /// Whether the file was made to be imported once, with its secrets in plain
    /// text. A backup is meant to be kept, and an SSH configuration is in use.
    #[must_use]
    pub fn is_leftover(self) -> bool {
        !matches!(self, Self::CipiBackup | Self::SshConfig)
    }
}

/// A thing in the file that will not come in, and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LeftOut {
    /// What it is called in the file.
    pub name: String,
    /// Why, as a sentence.
    pub reason: String,
}

/// What a file holds, ready to be compared with the vault.
#[derive(Debug, Clone, Default)]
pub struct Incoming {
    /// The contents, with their references between them.
    pub data: VaultData,
    /// What could not be read.
    pub left_out: Vec<LeftOut>,
}

/// Which items to export.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "what", rename_all = "snake_case")]
pub enum Selection {
    /// Everything.
    All,
    /// The items of some projects.
    Projects {
        /// The projects; `None` stands for the items without one.
        ids: Vec<Option<Id>>,
    },
    /// Some items.
    Items {
        /// The items.
        ids: Vec<Id>,
    },
}

impl VaultData {
    /// A copy with only what is selected, and what that needs to work: the
    /// keys and jump hosts of its connections come along. The trash and the
    /// settings stay behind.
    #[must_use]
    pub fn select(&self, selection: &Selection) -> VaultData {
        let mut ids: Vec<&Id> = self
            .items
            .iter()
            .filter(|item| item.trashed_at.is_none())
            .filter(|item| match selection {
                Selection::All => true,
                Selection::Projects { ids } => ids.contains(&item.project_id),
                Selection::Items { ids } => ids.contains(&item.id),
            })
            .map(|item| &item.id)
            .collect();
        let mut at = 0;
        while let Some(id) = ids.get(at) {
            let needs = self.item(id).map(crate::model::Item::needs);
            for need in needs.unwrap_or_default() {
                if !ids.contains(&need) {
                    ids.push(need);
                }
            }
            at += 1;
        }
        let items: Vec<_> = self
            .items
            .iter()
            .filter(|item| ids.contains(&&item.id))
            .cloned()
            .collect();
        let everything = *selection == Selection::All;
        let has = |id: &Option<Id>| match id {
            Some(id) => ids.contains(&id),
            None => everything,
        };
        let wanted = |project: &Id| {
            everything
                || matches!(selection, Selection::Projects { ids } if ids.contains(&Some(project.clone())))
                || items.iter().any(|i| i.project_id.as_ref() == Some(project))
        };
        VaultData {
            projects: self
                .projects
                .iter()
                .filter(|p| wanted(&p.id))
                .cloned()
                .collect(),
            queries: self
                .queries
                .iter()
                .filter(|q| has(&q.connection_id))
                .cloned()
                .collect(),
            snippets: self
                .snippets
                .iter()
                .filter(|s| has(&s.connection_id))
                .cloned()
                .collect(),
            known_hosts: self
                .known_hosts
                .iter()
                .filter(|known| {
                    everything
                        || items.iter().any(|item| {
                            matches!(&item.data, crate::model::ItemData::Ssh(ssh)
                                if ssh.host.eq_ignore_ascii_case(&known.host)
                                    && ssh.port == known.port)
                        })
                })
                .cloned()
                .collect(),
            items,
            settings: crate::model::Settings::default(),
        }
    }
}

fn unreadable(why: &str) -> VaultError {
    VaultError::Invalid(why.to_owned())
}

/// Unix seconds of `2024-05-31T10:20:30…`, taken as UTC, or of a number of
/// seconds or milliseconds. Dates only sort items here, so a zone is ignored.
fn seconds(text: &str) -> Option<u64> {
    let text = text.trim();
    if let Ok(number) = text.parse::<u64>() {
        return Some(if number > 100_000_000_000 {
            number / 1000
        } else {
            number
        });
    }
    let number = |range: std::ops::Range<usize>| text.get(range)?.parse::<i64>().ok();
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    if !(1970..=9999).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let shifted = if month > 2 { year } else { year - 1 };
    let era = shifted / 400;
    let of_era = shifted - era * 400;
    let of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days = era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468;
    let clock = number(11..13).unwrap_or(0) * 3600
        + number(14..16).unwrap_or(0) * 60
        + number(17..19).unwrap_or(0);
    u64::try_from(days * 86_400 + clock).ok()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::model::{
        Item, ItemData, KnownHost, SavedQuery, Secret, SshAuth, SshConnection, SshKey,
    };

    fn item(id: &str, project: Option<&str>, data: ItemData) -> Item {
        Item {
            id: id.into(),
            project_id: project.map(Into::into),
            folder: String::new(),
            name: id.into(),
            favorite: false,
            tags: Vec::new(),
            notes: Secret::default(),
            created_at: 1,
            updated_at: 1,
            last_used_at: None,
            trashed_at: None,
            data,
        }
    }

    #[test]
    fn a_selection_brings_what_its_connections_need() {
        let ssh = |host: &str, jump: Option<&str>, key: Option<&str>| {
            ItemData::Ssh(SshConnection {
                host: host.into(),
                port: 22,
                jump_id: jump.map(Into::into),
                auth: key.map_or(SshAuth::Agent, |k| SshAuth::Key { key_id: k.into() }),
                ..SshConnection::default()
            })
        };
        let mut data = VaultData::default();
        for (id, name) in [("p1", "One"), ("p2", "Two"), ("p3", "Three")] {
            data.projects.push(crate::model::Project {
                id: id.into(),
                name: name.into(),
                notes: String::new(),
                created_at: 1,
                updated_at: 1,
            });
        }
        data.items = vec![
            item("web", Some("p1"), ssh("web", Some("bastion"), None)),
            item("bastion", Some("p2"), ssh("bastion", None, Some("key"))),
            item("key", None, ItemData::SshKey(SshKey::default())),
            item("other", Some("p2"), ItemData::Note),
            item("gone", Some("p1"), ItemData::Note),
        ];
        data.trash_items(&["gone".to_owned()], 2).unwrap();
        data.queries.push(SavedQuery {
            id: "q".into(),
            connection_id: None,
            name: "q".into(),
            text: String::new(),
            updated_at: 1,
        });
        for host in ["web", "elsewhere"] {
            data.known_hosts.push(KnownHost {
                host: host.into(),
                port: 22,
                algorithm: String::new(),
                fingerprint: String::new(),
                added_at: 1,
            });
        }
        let ids = |data: &VaultData| data.items.iter().map(|i| i.id.clone()).collect::<Vec<_>>();
        let one = data.select(&Selection::Projects {
            ids: vec![Some("p1".into())],
        });
        assert_eq!(ids(&one), ["web", "bastion", "key"]);
        let names: Vec<_> = one.projects.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["One", "Two"]);
        assert_eq!((one.known_hosts.len(), one.queries.len()), (1, 0));

        let all = data.select(&Selection::All);
        assert_eq!(all.items.len(), 4);
        assert_eq!(
            (all.projects.len(), all.known_hosts.len(), all.queries.len()),
            (3, 2, 1)
        );

        let loose = data.select(&Selection::Projects { ids: vec![None] });
        assert_eq!(ids(&loose), ["key"]);
        let some = data.select(&Selection::Items {
            ids: vec!["other".into()],
        });
        assert_eq!(ids(&some), ["other"]);
    }

    #[test]
    fn dates_in_the_ways_files_write_them() {
        for (text, expected) in [
            ("1970-01-01T00:00:00Z", Some(0)),
            ("2000-03-01", Some(951_868_800)),
            ("2024-02-29T12:30:45.123Z", Some(1_709_209_845)),
            ("1709209845", Some(1_709_209_845)),
            ("1709209845123", Some(1_709_209_845)),
            ("yesterday", None),
            ("2024-13-01", None),
            ("", None),
        ] {
            assert_eq!(seconds(text), expected, "{text}");
        }
    }
}
