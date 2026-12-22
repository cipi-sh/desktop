//! An import from the file being picked to the vault being changed. It stays
//! on this side: the app shows what it says, never what it holds.

use std::collections::HashMap;

use serde::Serialize;

use super::backup::{is_backup, read_backup, Backup};
use super::plan::{arrange, merge, replace, tidy};
use super::table::Table;
use super::{
    bitwarden, onepassword, plain, read_ssh_config, unreadable, Column, ColumnChoice, Incoming,
    LeftOut, Mode, Outcome, Placement, Plan, Source, MAX_BYTES, MAX_ITEMS,
};
use crate::error::VaultError;
use crate::model::{Id, VaultData};

/// What an import waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ImportStep {
    /// The passphrase of a backup.
    Passphrase,
    /// Someone to say what the columns are.
    Columns,
    /// A look at the plan, and a yes.
    Preview,
}

/// An import as the app shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ImportState {
    /// Where the file came from.
    pub source: Source,
    /// What to do next.
    pub step: ImportStep,
    /// When a backup was made.
    pub made_at: Option<u64>,
    /// The columns of a CSV, to check.
    pub columns: Vec<ColumnChoice>,
    /// Whether the file has folders that could be projects.
    pub has_folders: bool,
    /// Whether the file has projects of its own.
    pub has_projects: bool,
    /// Where the items go.
    pub placement: Placement,
    /// What happens to the vault's own items.
    pub mode: Mode,
    /// What would happen; empty until the preview.
    pub plan: Plan,
    /// What the file has that Cipi cannot take.
    pub left_out: Vec<LeftOut>,
}

enum Contents {
    Sealed(Box<Backup>),
    Table(Table),
    Read,
}

/// A file being imported.
pub struct ImportSession {
    source: Source,
    contents: Contents,
    /// Whether the columns still wait to be checked.
    unchecked: bool,
    incoming: Incoming,
    placement: Placement,
    mode: Mode,
    choices: HashMap<Id, bool>,
}

impl std::fmt::Debug for ImportSession {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ImportSession")
            .field("source", &self.source)
            .field("items", &self.incoming.data.items.len())
            .finish_non_exhaustive()
    }
}

/// Whether text reads like an OpenSSH configuration: its first directive is
/// one of those that start a section, or one before a `Host` line.
fn looks_like_ssh_config(text: &str) -> bool {
    text.lines().take(2000).any(|line| {
        let mut words = line.split_whitespace();
        let first = words.next().unwrap_or_default();
        ["host", "match", "include"].contains(&first.to_ascii_lowercase().as_str())
            && words.next().is_some()
            && !line.contains(',')
    })
}

/// Text in UTF-8, or in the UTF-16 that Windows programs write.
fn text_of(bytes: &[u8]) -> Option<String> {
    let units = |pair: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = bytes
            .get(2..)
            .unwrap_or_default()
            .chunks_exact(2)
            .filter_map(|two| two.try_into().ok())
            .map(pair)
            .collect();
        String::from_utf16(&units).ok()
    };
    match bytes {
        [0xFF, 0xFE, ..] => units(u16::from_le_bytes),
        [0xFE, 0xFF, ..] => units(u16::from_be_bytes),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8(rest.to_vec()).ok(),
        _ => String::from_utf8(bytes.to_vec()).ok(),
    }
}

impl ImportSession {
    /// Reads a file of any kind Cipi knows. `include` gives the contents of the
    /// files an SSH configuration includes.
    pub fn read(
        bytes: &[u8],
        include: &dyn Fn(&str) -> Vec<String>,
        now: u64,
    ) -> Result<Self, VaultError> {
        if bytes.len() > MAX_BYTES {
            return Err(unreadable("This file is too big to be a password export."));
        }
        if bytes.starts_with(b"PK\x03\x04") {
            let incoming = onepassword::read_1pux(bytes, now)?;
            return Self::ready(Source::OnePassword, incoming, now);
        }
        let text = text_of(bytes).ok_or_else(|| {
            unreadable(
                "Cipi cannot read this kind of file. Export from the other app as CSV, JSON or 1PUX.",
            )
        })?;
        if text.trim_start().starts_with(['{', '[']) {
            return Self::read_json(&text, now);
        }
        if looks_like_ssh_config(&text) {
            let incoming = read_ssh_config(&text, include, now);
            return Self::ready(Source::SshConfig, incoming, now);
        }
        let table = Table::read(&text)?;
        let mut session = Self::ready(table.source, table.items(now), now);
        if let Ok(session) = &mut session {
            session.unchecked = table.source == Source::OtherCsv;
            session.contents = Contents::Table(table);
        }
        session
    }

    fn read_json(text: &str, now: u64) -> Result<Self, VaultError> {
        let json: serde_json::Value = serde_json::from_str(text)
            .map_err(|_| unreadable("This JSON file is damaged. Export it again."))?;
        if is_backup(&json) {
            return Ok(Self {
                contents: Contents::Sealed(Box::new(read_backup(json)?)),
                ..Self::new(Source::CipiBackup)
            });
        }
        let format = json.get("format").and_then(serde_json::Value::as_str);
        if format == Some(plain::JSON_FORMAT) {
            let data = plain::read_json(json)?;
            let incoming = Incoming {
                data,
                left_out: Vec::new(),
            };
            return Self::ready(Source::CipiJson, incoming, now);
        }
        if format == Some("cipi-vault") {
            return Err(unreadable(
                "This is the vault file itself, and only the computer it was made on can open it. On that computer, export a Cipi backup and import that.",
            ));
        }
        if json.get("accounts").is_some() {
            return Self::ready(Source::OnePassword, onepassword::read_data(&json, now), now);
        }
        if json.get("items").is_some() || json.get("encrypted").is_some() {
            return Self::ready(Source::Bitwarden, bitwarden::read(json, now)?, now);
        }
        Err(unreadable(
            "Cipi does not know this JSON. It reads its own exports, Bitwarden's and 1Password's.",
        ))
    }

    fn new(source: Source) -> Self {
        Self {
            source,
            contents: Contents::Read,
            unchecked: false,
            incoming: Incoming::default(),
            placement: Placement::default(),
            mode: Mode::default(),
            choices: HashMap::new(),
        }
    }

    fn ready(source: Source, incoming: Incoming, now: u64) -> Result<Self, VaultError> {
        let mut session = Self::new(source);
        session.fill(incoming, now)?;
        Ok(session)
    }

    fn fill(&mut self, mut incoming: Incoming, now: u64) -> Result<(), VaultError> {
        if incoming.data.items.len() > MAX_ITEMS {
            return Err(unreadable(
                "This file has more items than Cipi can take at once.",
            ));
        }
        tidy(&mut incoming.data, now);
        self.incoming = incoming;
        self.choices.clear();
        Ok(())
    }

    /// Where the file came from.
    #[must_use]
    pub fn source(&self) -> Source {
        self.source
    }

    /// Opens a backup.
    pub fn open(&mut self, passphrase: &str, now: u64) -> Result<(), VaultError> {
        if let Contents::Sealed(backup) = &self.contents {
            let incoming = backup.open(passphrase)?;
            self.fill(incoming, now)?;
            self.contents = Contents::Read;
        }
        Ok(())
    }

    /// Takes the user's reading of a CSV's columns.
    pub fn set_columns(&mut self, columns: Vec<Column>, now: u64) -> Result<(), VaultError> {
        if let Contents::Table(table) = &mut self.contents {
            table.set_columns(columns)?;
            let incoming = table.items(now);
            self.fill(incoming, now)?;
            self.unchecked = false;
        }
        Ok(())
    }

    /// Changes where items go and what happens to the vault's.
    pub fn arrange(&mut self, placement: Placement, mode: Mode) {
        self.placement = placement;
        self.mode = mode;
    }

    /// Says yes or no to single items of the file.
    pub fn choose(&mut self, ids: &[Id], taken: bool) {
        for id in ids {
            self.choices.insert(id.clone(), taken);
        }
    }

    fn step(&self) -> ImportStep {
        match self.contents {
            Contents::Sealed(_) => ImportStep::Passphrase,
            _ if self.unchecked => ImportStep::Columns,
            _ => ImportStep::Preview,
        }
    }

    fn work(&self, current: &VaultData, now: u64) -> (VaultData, Plan) {
        let incoming = arrange(self.incoming.data.clone(), &self.placement, current, now);
        match self.mode {
            Mode::Merge => merge(current, &incoming, &self.choices, now),
            Mode::Replace => replace(current, &incoming, now),
        }
    }

    /// How the import stands against the vault as it is now.
    #[must_use]
    pub fn state(&self, current: &VaultData, now: u64) -> ImportState {
        let step = self.step();
        let data = &self.incoming.data;
        ImportState {
            source: self.source,
            step,
            made_at: match &self.contents {
                Contents::Sealed(backup) => Some(backup.created_at),
                _ => None,
            },
            columns: match &self.contents {
                Contents::Table(table) => table.choices(),
                _ => Vec::new(),
            },
            has_folders: data
                .items
                .iter()
                .any(|item| item.project_id.is_none() && !item.folder.is_empty()),
            has_projects: !data.projects.is_empty(),
            placement: self.placement.clone(),
            mode: self.mode,
            plan: if step == ImportStep::Preview {
                self.work(current, now).1
            } else {
                Plan::default()
            },
            left_out: self.incoming.left_out.clone(),
        }
    }

    /// Changes the vault as the preview said.
    pub fn apply(&self, current: &mut VaultData, now: u64) -> Result<Outcome, VaultError> {
        if self.step() != ImportStep::Preview {
            return Err(unreadable("This import is not ready yet."));
        }
        let (data, plan) = self.work(current, now);
        *current = data;
        Ok(plan.outcome)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::super::backup::tests::{sample, CHEAP};
    use super::super::{seal_backup, to_csv, to_json};
    use super::*;

    fn read(bytes: &[u8]) -> Result<ImportSession, VaultError> {
        ImportSession::read(bytes, &|_| Vec::new(), 100)
    }

    #[test]
    fn a_backup_asks_for_its_passphrase_and_goes_in() {
        let bytes = seal_backup(&sample(), "correct horse", CHEAP, 7).unwrap();
        let mut import = read(&bytes).unwrap();
        let mut vault = VaultData::default();
        let state = import.state(&vault, 100);
        assert_eq!(
            (state.step, state.made_at),
            (ImportStep::Passphrase, Some(7))
        );
        assert!(import.apply(&mut vault, 100).is_err());
        assert!(import.open("wrong horse", 100).is_err());
        import.open("correct horse", 100).unwrap();
        let state = import.state(&vault, 100);
        assert_eq!(
            (state.step, state.plan.outcome.added),
            (ImportStep::Preview, 1)
        );
        let outcome = import.apply(&mut vault, 100).unwrap();
        assert_eq!(outcome, state.plan.outcome);
        assert_eq!(vault.items[0].name, "Mail");
    }

    #[test]
    fn files_are_told_apart_by_what_is_in_them() {
        let data = sample();
        let utf16: Vec<u8> = [0xFF, 0xFE]
            .into_iter()
            .chain(
                "name,url,username,password\nMail,,jo,pw\n"
                    .encode_utf16()
                    .flat_map(u16::to_le_bytes),
            )
            .collect();
        for (bytes, source) in [
            (to_json(&data, 1).unwrap(), Source::CipiJson),
            (to_csv(&data, false).unwrap(), Source::CipiCsv),
            (to_csv(&data, true).unwrap(), Source::CipiCsv),
            (
                br#"{"encrypted":false,"folders":[],"items":[{"type":1,"name":"Mail","login":{"username":"jo"}}]}"#.to_vec(),
                Source::Bitwarden,
            ),
            (b"# mine\nHost web\n  HostName web.example.com\n".to_vec(), Source::SshConfig),
            (b"\xEF\xBB\xBFname,url,username,password\nMail,,jo,pw\n".to_vec(), Source::Chrome),
            (utf16, Source::Chrome),
        ] {
            let state = read(&bytes).unwrap().state(&VaultData::default(), 100);
            assert_eq!((state.source, state.step), (source, ImportStep::Preview));
            assert_eq!(source.is_leftover(), source != Source::SshConfig);
            assert_eq!(state.plan.outcome.added, 1, "{source:?}");
        }
    }

    #[test]
    fn an_unknown_csv_waits_for_its_columns() {
        let mut import = read(b"Service,Login,Pwd,Team\nMail,jo,pw,Ops\n").unwrap();
        let vault = VaultData::default();
        let state = import.state(&vault, 100);
        assert_eq!(
            (state.source, state.step),
            (Source::OtherCsv, ImportStep::Columns)
        );
        assert!(state.plan.items.is_empty());
        let mut columns: Vec<Column> = state.columns.iter().map(|c| c.column).collect();
        columns[3] = Column::Folder;
        import.set_columns(columns, 100).unwrap();
        let state = import.state(&vault, 100);
        assert_eq!(state.step, ImportStep::Preview);
        assert!(state.has_folders);
        assert_eq!(state.plan.items[0].folder, "Ops");
        assert_eq!(state.columns.len(), 4, "they can still be changed");
    }

    #[test]
    fn what_cannot_be_read_says_what_to_do_and_no_more() {
        for (bytes, says) in [
            (&b"\x00\xFF\xFE\x01"[..], "CSV, JSON or 1PUX"),
            (b"{\"a\": \"hunter2", "damaged"),
            (b"{\"a\": \"hunter2\"}", "does not know"),
            (b"{\"format\": \"cipi-vault\"}", "vault file itself"),
            (
                b"{\"format\": \"cipi-export\", \"items\": \"hunter2\"}",
                "damaged",
            ),
            (b"{\"items\": \"hunter2\"}", "could not be read"),
            (b"", "empty"),
        ] {
            let error = read(bytes).unwrap_err().to_string();
            assert!(error.contains(says), "{error}");
            assert!(!error.contains("hunter2"), "{error}");
        }
        assert!(read(&vec![b' '; MAX_BYTES + 1]).is_err());
    }

    #[test]
    fn single_items_can_be_left_out() {
        let mut import = read(&to_json(&sample(), 1).unwrap()).unwrap();
        let vault = VaultData::default();
        let id = import.state(&vault, 100).plan.items[0].id.clone();
        import.choose(&[id], false);
        assert_eq!(import.state(&vault, 100).plan.outcome.added, 0);
        assert!(!format!("{import:?}").contains("Mail"));
    }
}
