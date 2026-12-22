//! CSV: the known exports by their headers, any other by a guess the user can
//! correct.

use serde::{Deserialize, Serialize};

use super::entry::{collect, Entry, Shape};
use super::plain::GUARDED;
use super::{seconds, unreadable, Incoming, LeftOut, Source, MAX_ITEMS};
use crate::error::VaultError;
use crate::model::{DatabaseConnection, Engine, Secret, SshAuth, SshConnection};

/// What a column holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Column {
    /// Nothing to keep.
    Ignore,
    /// The item's name.
    Name,
    /// An address; there can be several.
    Url,
    /// The username or email.
    Username,
    /// The password.
    Password,
    /// The two-factor secret.
    Totp,
    /// The notes.
    Notes,
    /// The project, by name.
    Project,
    /// The folder, `/`-separated.
    Folder,
    /// Labels, separated by commas or semicolons.
    Tags,
    /// Whether it is a favourite.
    Favorite,
    /// An extra field, shown.
    Field,
    /// An extra field, hidden.
    HiddenField,
    /// The kind of item, as the known exports write it.
    Kind,
    /// Extra fields as `label: value` lines.
    FieldLines,
    /// When it was created.
    Created,
    /// When it last changed.
    Updated,
}

/// A column for the user to check: its header, a peek at a value and what it
/// is taken for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ColumnChoice {
    /// The header.
    pub header: String,
    /// The first value, masked when it may be secret.
    pub sample: String,
    /// What it is taken for.
    pub column: Column,
}

/// A CSV file, read but not yet understood.
pub(super) struct Table {
    pub(super) source: Source,
    headers: Vec<String>,
    rows: Vec<Vec<Secret>>,
    pub(super) columns: Vec<Column>,
    /// Cipi's CSV for a spreadsheet, whose cells may have a guard.
    guarded: bool,
}

/// A header with only its letters and digits, in lower case.
fn plain(header: &str) -> String {
    header
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// The known exports and the headers only they have. First match wins.
const KNOWN: &[(Source, &[&str])] = &[
    (
        Source::CipiCsv,
        &["project", "folder", "type", "url", "totp", "fields"],
    ),
    (
        Source::Bitwarden,
        &["loginuri", "loginusername", "loginpassword"],
    ),
    (Source::Firefox, &["url", "httprealm", "formactionorigin"]),
    (Source::LastPass, &["url", "extra", "grouping", "fav"]),
    (
        Source::OnePassword,
        &["title", "otpauth", "favorite", "archived"],
    ),
    (
        Source::OnePassword,
        &["title", "url", "username", "password", "notes", "type"],
    ),
    (
        Source::KeePass,
        &["group", "title", "username", "password", "url"],
    ),
    (
        Source::KeePass,
        &["account", "loginname", "password", "website"],
    ),
    (
        Source::Dashlane,
        &["username2", "username3", "title", "password"],
    ),
    (
        Source::ProtonPass,
        &["createtime", "modifytime", "email", "password"],
    ),
    (
        Source::NordPass,
        &["cardholdername", "url", "username", "password"],
    ),
    (
        Source::Safari,
        &["title", "url", "username", "password", "otpauth"],
    ),
    (Source::Chrome, &["name", "url", "username", "password"]),
];

/// Chrome's four headers are common words: with columns of its own, a file is
/// somebody else's.
const CHROME_ONLY: &[&str] = &["name", "url", "username", "password", "note"];

fn recognise(headers: &[String]) -> Source {
    let headers: Vec<String> = headers.iter().map(|h| plain(h)).collect();
    KNOWN
        .iter()
        .filter(|(source, _)| {
            *source != Source::Chrome || headers.iter().all(|h| CHROME_ONLY.contains(&h.as_str()))
        })
        .find(|(_, signs)| signs.iter().all(|sign| headers.iter().any(|h| h == sign)))
        .map_or(Source::OtherCsv, |(source, _)| *source)
}

/// What a header most likely stands for.
fn guess(header: &str) -> Column {
    match plain(header).as_str() {
        "name" | "title" | "account" | "accountname" | "item" | "itemname" | "label"
        | "service" => Column::Name,
        "url" | "urls" | "uri" | "loginuri" | "website" | "websiteurl" | "weburl" | "link"
        | "site" | "web" | "address" | "hostname" => Column::Url,
        "username" | "user" | "login" | "loginname" | "loginusername" | "userid" | "email"
        | "mail" | "emailaddress" | "utente" => Column::Username,
        "password" | "pass" | "pwd" | "passphrase" | "passcode" | "loginpassword" => {
            Column::Password
        }
        "totp" | "otp" | "otpauth" | "otpsecret" | "otpurl" | "logintotp" | "2fa" | "twofactor"
        | "authenticator" => Column::Totp,
        "notes" | "note" | "comments" | "comment" | "extra" | "memo" | "remarks" => Column::Notes,
        "project" | "client" | "customer" => Column::Project,
        "folder" | "group" | "grouping" | "category" | "collections" | "collection" | "vault" => {
            Column::Folder
        }
        "tags" | "labels" => Column::Tags,
        "favorite" | "favourite" | "fav" | "starred" => Column::Favorite,
        "createtime" | "timecreated" | "created" => Column::Created,
        "modifytime" | "lastmodified" | "timepasswordchanged" | "updated" => Column::Updated,
        "pin" | "cvv" | "cvc" | "secret" | "securitycode" | "answer" | "key" | "privatekey"
        | "cardnumber" | "recoverycode" | "recoverycodes" => Column::HiddenField,
        other
            if ["pass", "secret", "token", "apikey"]
                .iter()
                .any(|word| other.contains(word)) =>
        {
            Column::HiddenField
        }
        _ => Column::Field,
    }
}

/// A guess for every column. Two columns are not both the password: the second
/// one stays as a field.
fn guess_all(source: Source, headers: &[String]) -> Vec<Column> {
    let mut columns: Vec<Column> = Vec::with_capacity(headers.len());
    for header in headers {
        let name = plain(header);
        let own = match (source, name.as_str()) {
            (Source::OtherCsv, _) => None,
            (Source::ProtonPass, "email" | "username") => {
                columns.push(Column::Username);
                continue;
            }
            (Source::CipiCsv | Source::Bitwarden, "fields") => Some(Column::FieldLines),
            (_, "type") => Some(Column::Kind),
            (Source::Bitwarden, "reprompt")
            | (Source::OnePassword, "archived")
            | (Source::KeePass, "icon")
            | (Source::Firefox, "httprealm" | "formactionorigin" | "guid" | "timelastused") => {
                Some(Column::Ignore)
            }
            _ => None,
        };
        let column = own.unwrap_or_else(|| guess(header));
        let once = matches!(
            column,
            Column::Name
                | Column::Username
                | Column::Project
                | Column::Folder
                | Column::Created
                | Column::Updated
        );
        columns.push(match column {
            Column::Password | Column::Totp if columns.contains(&column) => Column::HiddenField,
            column if once && columns.contains(&column) => Column::Field,
            column => column,
        });
    }
    columns
}

fn delimiter(text: &str) -> u8 {
    let first = text.lines().next().unwrap_or_default();
    let count = |c: char| first.matches(c).count();
    if count(';') > count(',') && count(';') >= count('\t') {
        b';'
    } else if count('\t') > count(',') {
        b'\t'
    } else {
        b','
    }
}

/// A value with only its first letter, for a column that may be secret.
fn masked(value: &str) -> String {
    value
        .chars()
        .next()
        .map(|first| format!("{first}•••••"))
        .unwrap_or_default()
}

/// Whether a value says yes.
fn yes(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "yes" | "y"
    )
}

/// A cell without the apostrophe that keeps a spreadsheet from running it.
fn without_guard(value: &str) -> &str {
    match value.strip_prefix('\'') {
        Some(rest) if rest.starts_with(GUARDED) => rest,
        _ => value,
    }
}

/// Scheme, host, port and rest of an address.
fn split_address(url: &str) -> Option<(&str, &str, u16, &str)> {
    let (scheme, rest) = url.split_once("://")?;
    let (authority, path) = rest.split_once('/').unwrap_or((rest, ""));
    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) => (host, port.parse().ok()?),
        None => (authority, 0),
    };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    Some((scheme, host, port, path))
}

impl Table {
    /// Reads CSV text, separated by commas, semicolons or tabs.
    pub(super) fn read(text: &str) -> Result<Self, VaultError> {
        let mut reader = csv::ReaderBuilder::new()
            .has_headers(false)
            .flexible(true)
            .delimiter(delimiter(text))
            .from_reader(text.as_bytes());
        let mut rows: Vec<Vec<Secret>> = Vec::new();
        for record in reader.records() {
            let record = record.map_err(|_| unreadable("This CSV file is damaged."))?;
            if record.iter().all(|cell| cell.trim().is_empty()) {
                continue;
            }
            if rows.len() > MAX_ITEMS {
                return Err(unreadable(
                    "This file has more rows than Cipi can take at once.",
                ));
            }
            rows.push(record.iter().map(Secret::from).collect());
        }
        let Some(first) = rows.first() else {
            return Err(unreadable("This file is empty."));
        };
        let width = rows.iter().map(Vec::len).max().unwrap_or_default();
        if !(2..=200).contains(&width) {
            return Err(unreadable(
                "This does not look like a CSV file: it needs columns separated by commas.",
            ));
        }
        let is_data = first
            .iter()
            .any(|cell| cell.expose().contains("://") || cell.expose().contains('@'));
        let headers: Vec<String> = if is_data {
            (1..=width).map(|n| format!("Column {n}")).collect()
        } else {
            let first = rows.remove(0);
            (0..width)
                .map(|at| {
                    first
                        .get(at)
                        .map(|cell| cell.expose().trim().to_owned())
                        .filter(|header| !header.is_empty())
                        .unwrap_or_else(|| format!("Column {}", at + 1))
                })
                .collect()
        };
        let source = recognise(&headers);
        Ok(Self {
            columns: guess_all(source, &headers),
            guarded: source == Source::CipiCsv
                && headers.first().is_some_and(|first| first == "Project"),
            source,
            headers,
            rows,
        })
    }

    /// The columns, for the user to check.
    pub(super) fn choices(&self) -> Vec<ColumnChoice> {
        self.headers
            .iter()
            .zip(&self.columns)
            .enumerate()
            .map(|(at, (header, column))| {
                let sample = self
                    .rows
                    .iter()
                    .filter_map(|row| row.get(at))
                    .map(Secret::expose)
                    .find(|cell| !cell.trim().is_empty())
                    .unwrap_or_default();
                let harmless = matches!(
                    column,
                    Column::Name
                        | Column::Url
                        | Column::Username
                        | Column::Project
                        | Column::Folder
                        | Column::Tags
                        | Column::Favorite
                        | Column::Kind
                );
                ColumnChoice {
                    header: header.clone(),
                    sample: if harmless {
                        sample.chars().take(80).collect()
                    } else {
                        masked(sample)
                    },
                    column: *column,
                }
            })
            .collect()
    }

    /// Takes the user's reading of the columns.
    pub(super) fn set_columns(&mut self, columns: Vec<Column>) -> Result<(), VaultError> {
        if columns.len() != self.headers.len() {
            return Err(unreadable("The columns do not match the file any more."));
        }
        for single in [Column::Name, Column::Password, Column::Totp] {
            if columns.iter().filter(|c| **c == single).count() > 1 {
                return Err(unreadable(
                    "Name, password and two-factor secret can each come from one column only.",
                ));
            }
        }
        let enough = columns.iter().any(|c| {
            matches!(
                c,
                Column::Name | Column::Url | Column::Username | Column::Password | Column::Notes
            )
        });
        if !enough {
            return Err(unreadable(
                "Say at least which column has the name, the address or the password.",
            ));
        }
        self.columns = columns;
        Ok(())
    }

    /// The items the rows become.
    pub(super) fn items(&self, now: u64) -> Incoming {
        collect(self.rows.iter().map(|row| self.entry(row)), now)
    }

    fn entry(&self, row: &[Secret]) -> Result<Entry, LeftOut> {
        let mut entry = Entry::default();
        let mut kind = String::new();
        for ((header, column), cell) in self.headers.iter().zip(&self.columns).zip(row) {
            let text = if self.guarded {
                without_guard(cell.expose())
            } else {
                cell.expose()
            };
            if !text.is_empty() {
                self.put(&mut entry, &mut kind, header, *column, text);
            }
        }
        self.adjust(entry, &kind)
    }

    fn put(&self, entry: &mut Entry, kind: &mut String, header: &str, column: Column, text: &str) {
        match column {
            Column::Ignore => {}
            Column::Name => text.clone_into(&mut entry.name),
            Column::Url => entry.urls.extend(split_urls(self.source, text)),
            Column::Username => {
                if entry.username.is_empty() || plain(header) == "username" {
                    text.clone_into(&mut entry.username);
                }
            }
            Column::Password => entry.password = text.into(),
            Column::Totp => entry.add_code("", text),
            Column::Notes if entry.notes.is_empty() => entry.notes = text.into(),
            Column::Notes => {
                entry.notes = format!("{}\n{text}", entry.notes.expose()).into();
            }
            Column::Project => text.clone_into(&mut entry.project),
            Column::Folder => entry.folder = folder(self.source, text),
            Column::Tags => entry.tags.extend(text.split([',', ';']).map(str::to_owned)),
            Column::Favorite => entry.favorite = yes(text),
            Column::Field => entry.add_field(header, text, false),
            Column::HiddenField => entry.add_field(header, text, true),
            Column::Kind => *kind = text.trim().to_ascii_lowercase(),
            Column::FieldLines => add_lines(entry, text),
            Column::Created => entry.created_at = seconds(text),
            Column::Updated => entry.updated_at = seconds(text),
        }
    }

    /// What each program writes in its own way.
    fn adjust(&self, mut entry: Entry, kind: &str) -> Result<Entry, LeftOut> {
        match self.source {
            Source::Firefox if entry.urls.iter().any(|url| url.starts_with("chrome://")) => {
                return Err(LeftOut {
                    name: "Firefox account".to_owned(),
                    reason: "It is Firefox's own entry for syncing.".to_owned(),
                });
            }
            Source::LastPass => {
                if entry.urls.iter().any(|url| url == "http://sn") {
                    entry.shape = Shape::Note;
                }
                entry
                    .urls
                    .retain(|url| url != "http://sn" && url != "http://");
            }
            Source::CipiCsv => reshape(&mut entry, kind),
            _ if matches!(kind, "note" | "securenote" | "secure note") => {
                entry.shape = Shape::Note;
            }
            _ => {}
        }
        Ok(entry)
    }
}

/// Some put every address of an item in one cell.
fn split_urls(source: Source, text: &str) -> Vec<String> {
    match source {
        Source::CipiCsv => text.lines().map(str::to_owned).collect(),
        Source::Bitwarden | Source::ProtonPass => text
            .split([',', '\n'])
            .map(|url| url.trim().to_owned())
            .filter(|url| !url.is_empty())
            .collect(),
        _ => vec![text.trim().to_owned()],
    }
}

/// `LastPass` separates folders with backslashes, and `KeePass` puts them all
/// in a `Root`.
fn folder(source: Source, text: &str) -> String {
    match source {
        Source::LastPass => text.replace('\\', "/"),
        Source::KeePass => text
            .strip_prefix("Root")
            .filter(|rest| rest.is_empty() || rest.starts_with('/'))
            .unwrap_or(text)
            .to_owned(),
        _ => text.to_owned(),
    }
}

/// `label: value` lines as fields. A line without a label goes on with the
/// value before it.
fn add_lines(entry: &mut Entry, text: &str) {
    let mut fields: Vec<(String, String)> = Vec::new();
    for line in text.lines() {
        match (line.split_once(": "), fields.last_mut()) {
            (Some((label, value)), _) => fields.push((label.to_owned(), value.to_owned())),
            (None, Some((_, value))) => {
                value.push('\n');
                value.push_str(line);
            }
            (None, None) => fields.push((String::new(), line.to_owned())),
        }
    }
    for (label, value) in fields {
        entry.add_field(&label, value, true);
    }
}

/// Turns a row of Cipi's own CSV back into its kind.
fn reshape(entry: &mut Entry, kind: &str) {
    match kind {
        "note" => entry.shape = Shape::Note,
        "token" => {
            entry.shape = Shape::Token;
            if let Some(at) = entry.fields.iter().position(|f| f.label == "Expires on") {
                entry
                    .fields
                    .remove(at)
                    .value
                    .expose()
                    .clone_into(&mut entry.expires_on);
            }
        }
        "ssh_key" => entry.shape = Shape::key(std::mem::take(&mut entry.password), "", ""),
        "ssh" | "database" => {
            let url = entry.urls.first().cloned().unwrap_or_default();
            if let Some(address) = split_address(&url) {
                entry.urls.clear();
                connect(entry, kind, address);
            }
        }
        _ => {}
    }
}

fn connect(entry: &mut Entry, kind: &str, address: (&str, &str, u16, &str)) {
    let (scheme, host, port, rest) = address;
    let username = std::mem::take(&mut entry.username);
    let password = std::mem::take(&mut entry.password);
    if kind == "ssh" {
        entry.shape = Shape::Ssh(SshConnection {
            host: host.to_owned(),
            port: if port == 0 { 22 } else { port },
            username,
            auth: if password.is_empty() {
                SshAuth::Agent
            } else {
                SshAuth::Password { password }
            },
            ..SshConnection::default()
        });
        return;
    }
    let engine = match scheme {
        "mariadb" => Engine::Mariadb,
        "postgres" => Engine::Postgres,
        "redis" => Engine::Redis,
        "sqlite" => Engine::Sqlite,
        _ => Engine::Mysql,
    };
    let mut db = DatabaseConnection {
        engine,
        host: host.to_owned(),
        port: match port {
            0 => engine.default_port().unwrap_or_default(),
            port => port,
        },
        username,
        password,
        ..DatabaseConnection::default()
    };
    if engine == Engine::Sqlite {
        rest.clone_into(&mut db.path);
    } else {
        rest.clone_into(&mut db.database);
    }
    entry.shape = Shape::Database(db);
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::model::{Item, ItemData, Login};

    fn login(item: &Item) -> &Login {
        match &item.data {
            ItemData::Login(login) => login,
            _ => unreachable!("{} is a {}", item.name, item.data.kind()),
        }
    }

    fn read(text: &str) -> (Source, Incoming) {
        let table = Table::read(text).unwrap();
        (table.source, table.items(99))
    }

    #[test]
    fn known_exports_are_recognised_and_read() {
        let link = "otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ";
        let key = "GEZDGNBVGY3TQOJQ";
        for (source, csv, folder, totp) in [
            (
                Source::Chrome,
                "name,url,username,password,note\nPanel,https://panel.example.com/,jo,pw,hi\n".to_owned(),
                "",
                "",
            ),
            (
                Source::Safari,
                format!("Title,URL,Username,Password,Notes,OTPAuth\nPanel,https://panel.example.com/,jo,pw,hi,{link}\n"),
                "",
                link,
            ),
            (
                Source::OnePassword,
                format!("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nPanel,https://panel.example.com/,jo,pw,{link},true,false,a;b,hi\n"),
                "",
                link,
            ),
            (
                Source::LastPass,
                "url,username,password,totp,extra,name,grouping,fav\nhttps://panel.example.com/,jo,pw,GEZDGNBVGY3TQOJQ,hi,Panel,Clients\\Acme,1\n".to_owned(),
                "Clients/Acme",
                key,
            ),
            (
                Source::Bitwarden,
                "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nClients,1,login,Panel,hi,\"PIN: 9\nRef: 8\",0,\"https://panel.example.com/,https://b.example.com\",jo,pw,GEZDGNBVGY3TQOJQ\n".to_owned(),
                "Clients",
                key,
            ),
            (
                Source::KeePass,
                format!("\"Group\",\"Title\",\"Username\",\"Password\",\"URL\",\"Notes\",\"TOTP\",\"Icon\",\"Last Modified\",\"Created\"\n\"Root/Acme\",\"Panel\",\"jo\",\"pw\",\"https://panel.example.com/\",\"hi\",\"{link}\",\"0\",\"2024-02-01T00:00:00Z\",\"2024-01-01T00:00:00Z\"\n"),
                "Acme",
                link,
            ),
            (
                Source::KeePass,
                "\"Account\",\"Login Name\",\"Password\",\"Web Site\",\"Comments\"\n\"Panel\",\"jo\",\"pw\",\"https://panel.example.com/\",\"hi\"\n".to_owned(),
                "",
                "",
            ),
            (
                Source::Dashlane,
                "username,username2,username3,title,password,note,url,category,otpSecret\njo,,,Panel,pw,hi,https://panel.example.com/,Work,GEZDGNBVGY3TQOJQ\n".to_owned(),
                "Work",
                key,
            ),
            (
                Source::ProtonPass,
                "type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\nlogin,Panel,https://panel.example.com/,jo@example.com,jo,pw,hi,GEZDGNBVGY3TQOJQ,1704067200,1706745600,Personal\n".to_owned(),
                "Personal",
                key,
            ),
        ] {
            let (found, incoming) = read(&csv);
            assert_eq!(found, source, "{csv}");
            assert_eq!(incoming.left_out, [], "{csv}");
            let item = &incoming.data.items[0];
            assert_eq!(item.name, "Panel", "{csv}");
            assert_eq!(item.folder, folder, "{csv}");
            assert_eq!(item.notes.expose(), "hi", "{csv}");
            let login = login(item);
            assert_eq!(login.username, "jo", "{csv}");
            assert_eq!(login.password.expose(), "pw", "{csv}");
            assert_eq!(login.urls[0], "https://panel.example.com/", "{csv}");
            let key = login.codes.first().map_or("", |code| code.secret.expose());
            assert_eq!(key, totp, "{csv}");
        }
    }

    #[test]
    fn the_quirks_of_each() {
        let (_, bitwarden) = read("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,note,Wi-Fi,guest,,0,,,,\n,1,login,Panel,,\"PIN: 9\nRef: a\nb\",0,\"https://a.example.com,https://b.example.com\",jo,pw,\n");
        assert_eq!(bitwarden.data.items[0].data.kind(), "note");
        let panel = login(&bitwarden.data.items[1]);
        assert_eq!(panel.urls.len(), 2);
        assert_eq!(panel.fields[1].value.expose(), "a\nb");
        assert!(bitwarden.data.items[1].favorite);

        let (_, lastpass) = read("url,username,password,extra,name,grouping,fav\nhttp://sn,,,\"NoteType:Server\nHost:x\",Box,,0\n");
        assert_eq!(lastpass.data.items[0].data.kind(), "note");
        assert!(lastpass.data.items[0].notes.expose().contains("Host:x"));

        let (_, firefox) = read("\"url\",\"username\",\"password\",\"httpRealm\",\"formActionOrigin\",\"guid\",\"timeCreated\",\"timeLastUsed\",\"timePasswordChanged\"\n\"https://www.example.com\",\"jo\",\"pw\",,\"https://www.example.com\",\"{x}\",\"1704067200000\",\"1\",\"1706745600000\"\n\"chrome://FirefoxAccounts\",\"a\",\"b\",,,,,,\n");
        let item = &firefox.data.items[0];
        assert_eq!(
            (item.name.as_str(), item.created_at, item.updated_at),
            ("example.com", 1_704_067_200, 1_706_745_600)
        );
        assert!(login(item).fields.is_empty());
        assert_eq!(firefox.left_out.len(), 1);

        let (_, proton) = read("type,name,url,email,username,password,note,totp,createTime,modifyTime\nlogin,A,,jo@example.com,,pw,,,1,1\n");
        assert_eq!(login(&proton.data.items[0]).username, "jo@example.com");
    }

    #[test]
    fn a_column_that_sounds_secret_is_never_shown_as_a_plain_field() {
        for (header, column) in [
            ("Pass phrase", Column::Password),
            ("Passcode", Column::Password),
            ("Old password", Column::HiddenField),
            ("Client secret", Column::HiddenField),
            ("API key", Column::HiddenField),
            ("Access Token", Column::HiddenField),
            ("Department", Column::Field),
        ] {
            assert_eq!(guess(header), column, "{header}");
        }
    }

    #[test]
    fn any_other_csv_is_guessed_and_can_be_corrected() {
        let mut table = Table::read("Client;Servizio;Web Site;User;Pwd;PIN;Phone\nAcme;x;https://a.example.com;jo;pw;12;555\n").unwrap();
        assert_eq!(table.source, Source::OtherCsv);
        assert_eq!(
            table.columns,
            [
                Column::Project,
                Column::Field,
                Column::Url,
                Column::Username,
                Column::Password,
                Column::HiddenField,
                Column::Field
            ]
        );
        let samples: Vec<_> = table.choices().into_iter().map(|c| c.sample).collect();
        assert_eq!(
            samples,
            [
                "Acme",
                "x•••••",
                "https://a.example.com",
                "jo",
                "p•••••",
                "1•••••",
                "5•••••"
            ]
        );
        let mut columns = table.columns.clone();
        columns[1] = Column::Name;
        columns[6] = Column::Ignore;
        table.set_columns(columns).unwrap();
        let incoming = table.items(1);
        assert_eq!(incoming.data.projects[0].name, "Acme");
        let item = &incoming.data.items[0];
        assert_eq!(
            item.project_id.as_ref(),
            Some(&incoming.data.projects[0].id)
        );
        assert_eq!((item.name.as_str(), login(item).fields.len()), ("x", 1));

        assert!(table.set_columns(vec![Column::Name]).is_err());
        assert!(table.set_columns(vec![Column::Ignore; 7]).is_err());
        assert!(table.set_columns(vec![Column::Password; 7]).is_err());
    }

    #[test]
    fn a_file_without_headers_keeps_its_first_row() {
        let table = Table::read("Mail,jo@example.com,pw\n").unwrap();
        assert_eq!(table.headers, ["Column 1", "Column 2", "Column 3"]);
        assert_eq!(table.rows.len(), 1);
    }

    #[test]
    fn what_is_not_a_table_is_refused() {
        for text in ["", "\n\n", "just a line\nand another\n"] {
            assert!(Table::read(text).is_err(), "{text:?}");
        }
        let long = format!("name,password\n{}", "a,b\n".repeat(MAX_ITEMS + 2));
        assert!(Table::read(&long).is_err());
    }
}
