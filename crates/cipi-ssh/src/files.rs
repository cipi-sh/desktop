//! The files of a server, over SFTP. Paths are absolute, or start from the
//! user's home; nothing here follows a link when it deletes.

use std::fmt;
use std::sync::Arc;
use std::time::Duration;

use futures_util::stream::{self, StreamExt, TryStreamExt};
use russh::ChannelMsg;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::{Config, RawSftpSession};
use russh_sftp::extensions::POSIX_RENAME;
use russh_sftp::protocol::{FileAttributes, FileType, OpenFlags, StatusCode};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tokio_util::sync::CancellationToken;

use crate::connection::Connection;
use crate::error::{FileProblem, SshError};
use crate::transfer::{Counters, Step};

/// How many small requests are under way at once: it hides the latency of a
/// far server without flooding it.
pub(crate) const AT_ONCE: usize = 16;

/// The most entries a listing shows.
const LIST_LIMIT: usize = 20_000;

/// How much of a file is looked at to tell text from anything else.
const PROBE: usize = 8000;

/// The permission bits of a mode, without the file type.
const PERMISSIONS: u32 = 0o7777;

/// What an entry is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// A folder.
    Folder,
    /// A file.
    File,
    /// A symbolic link.
    Link,
    /// A socket, a device, a pipe.
    Other,
}

impl From<FileType> for Kind {
    fn from(kind: FileType) -> Self {
        match kind {
            FileType::Dir => Self::Folder,
            FileType::File => Self::File,
            FileType::Symlink => Self::Link,
            FileType::Other => Self::Other,
        }
    }
}

/// Where a link leads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Link {
    /// Its text.
    pub target: String,
    /// What is there; `None` when nothing is.
    pub kind: Option<Kind>,
}

/// One file, folder or link.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    /// Its name.
    pub name: String,
    /// Its whole path.
    pub path: String,
    /// What it is.
    pub kind: Kind,
    /// Its size in bytes, of the file it leads to for a link.
    pub size: u64,
    /// When it last changed, Unix seconds.
    pub modified: Option<u64>,
    /// Its permissions, e.g. `0o644`.
    pub mode: Option<u32>,
    /// Its owner, by name when the server says it.
    pub owner: String,
    /// Its group, likewise.
    pub group: String,
    /// Where it leads, for a link.
    pub link: Option<Link>,
}

/// The contents of a folder, folders first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Listing {
    /// The folder, absolute.
    pub path: String,
    /// What is in it.
    pub entries: Vec<Entry>,
    /// Whether there is more than is shown.
    pub truncated: bool,
}

/// A text file opened to be read or changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TextFile {
    /// Its path.
    pub path: String,
    /// The text, with `\n` line ends.
    pub text: String,
    /// What to hand back when saving, to notice that it changed meanwhile.
    pub version: String,
    /// `lf`, `crlf`, or `mixed`, which can't be saved without changing it.
    pub line_ends: &'static str,
}

/// What came of opening a file as text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TextRead {
    /// It is text.
    Text(TextFile),
    /// It is not UTF-8 text.
    Binary {
        /// Its size in bytes.
        size: u64,
    },
    /// It is too large to open here.
    TooLarge {
        /// Its size in bytes.
        size: u64,
        /// The most that opens.
        limit: u64,
    },
}

/// The bytes of a file, or its size when it is over the limit.
enum Contents {
    Whole(Vec<u8>),
    Over(u64),
}

/// The files of a server. Cloning it is cheap and shares the session.
#[derive(Clone)]
pub struct Files {
    pub(crate) sftp: Arc<RawSftpSession>,
    connection: Connection,
    home: String,
    atomic_rename: bool,
}

impl fmt::Debug for Files {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Files")
            .field("host", &self.connection.host())
            .field("home", &self.home)
            .finish_non_exhaustive()
    }
}

impl Connection {
    /// Opens the server's files.
    pub async fn files(&self) -> Result<Files, SshError> {
        let none = || SshError::NoSftp {
            host: self.host().to_owned(),
        };
        let mut channel = self.session_channel().await?;
        channel.request_subsystem(true, "sftp").await?;
        loop {
            match channel.wait().await {
                Some(ChannelMsg::Success) => break,
                Some(ChannelMsg::Failure) | None => return Err(none()),
                Some(_) => {}
            }
        }
        let config = Config {
            request_timeout_secs: 60,
            ..Config::default()
        };
        let sftp = RawSftpSession::new_with_config(channel.into_stream(), config);
        let version = sftp.init().await.map_err(|_| none())?;
        let mut files = Files {
            sftp: Arc::new(sftp),
            connection: self.clone(),
            home: "/".to_owned(),
            atomic_rename: version.extensions.contains_key(POSIX_RENAME),
        };
        files.home = files.real_path(".").await?;
        Ok(files)
    }
}

/// `name` in `folder`.
pub(crate) fn join(folder: &str, name: &str) -> String {
    format!("{}/{name}", folder.trim_end_matches('/'))
}

/// The folder and the name of a path.
pub(crate) fn split(path: &str) -> (&str, &str) {
    match path.trim_end_matches('/').rsplit_once('/') {
        Some(("", name)) => ("/", name),
        Some((folder, name)) => (folder, name),
        None => ("", path),
    }
}

/// Whether a name the server or the user gives is just a name. A server that
/// says `../../.bashrc` must not get to write there on this computer.
pub(crate) fn plain_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\0'])
}

fn version_of(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// The owner and group in `ls -l` form, which is where SFTP says their names.
fn owners(long: &str) -> Option<(String, String)> {
    let mut words = long.split_ascii_whitespace();
    words.next().filter(|mode| mode.len() >= 10)?;
    words.next()?;
    Some((words.next()?.to_owned(), words.next()?.to_owned()))
}

impl Entry {
    fn new(folder: &str, name: String, long: &str, attrs: &FileAttributes) -> Self {
        let id = |id: Option<u32>| id.map_or_else(String::new, |id| id.to_string());
        let (owner, group) = owners(long).unwrap_or_else(|| (id(attrs.uid), id(attrs.gid)));
        Self {
            path: join(folder, &name),
            name,
            kind: attrs.file_type().into(),
            size: attrs.size.unwrap_or(0),
            modified: attrs.mtime.map(u64::from),
            mode: attrs.permissions.map(|p| p & PERMISSIONS),
            owner,
            group,
            link: None,
        }
    }

    /// Whether it is a folder, or a link to one.
    #[must_use]
    pub fn leads_to_folder(&self) -> bool {
        self.kind == Kind::Folder
            || self
                .link
                .as_ref()
                .is_some_and(|l| l.kind == Some(Kind::Folder))
    }
}

impl Files {
    /// The connection it runs over.
    #[must_use]
    pub fn connection(&self) -> &Connection {
        &self.connection
    }

    /// The user's home on the server.
    #[must_use]
    pub fn home(&self) -> &str {
        &self.home
    }

    /// Says what a failure means for a path.
    pub(crate) async fn explain(&self, path: &str, error: SftpError) -> SshError {
        let (problem, message) = match &error {
            SftpError::Status(status) => match status.status_code {
                StatusCode::NoSuchFile => (FileProblem::NotFound, format!("{path} is not there.")),
                StatusCode::PermissionDenied => (
                    FileProblem::Denied,
                    format!("The server does not let you do that to {path}: permission denied."),
                ),
                StatusCode::OpUnsupported => (
                    FileProblem::Failed,
                    "The server does not support that.".to_owned(),
                ),
                _ => {
                    let said = status.error_message.trim();
                    let more = if said.is_empty() || said.eq_ignore_ascii_case("failure") {
                        String::new()
                    } else {
                        format!(" ({said})")
                    };
                    (
                        FileProblem::Failed,
                        format!("The server could not do that to {path}{more}. The disk may be full, or it is in use."),
                    )
                }
            },
            SftpError::Timeout => (
                FileProblem::Failed,
                format!("The server did not answer about {path} in time."),
            ),
            _ if self.connection.is_closed() => return self.connection.why_closed().await,
            other => (FileProblem::Failed, format!("{path}: {other}.")),
        };
        SshError::File {
            problem,
            path: path.to_owned(),
            message,
        }
    }

    pub(crate) async fn check<T>(
        &self,
        path: &str,
        result: Result<T, SftpError>,
    ) -> Result<T, SshError> {
        match result {
            Ok(value) => Ok(value),
            Err(e) => Err(self.explain(path, e).await),
        }
    }

    pub(crate) async fn real_path(&self, path: &str) -> Result<String, SshError> {
        let name = self.check(path, self.sftp.realpath(path).await).await?;
        name.files
            .into_iter()
            .next()
            .map(|f| f.filename)
            .ok_or_else(|| SshError::Protocol("the server gave no path".to_owned()))
    }

    /// The absolute path of what a person types: `~`, `~/x`, `/x`, or a path
    /// from the home.
    pub async fn resolve(&self, path: &str) -> Result<String, SshError> {
        let path = path.trim();
        let from_home = match path.strip_prefix('~') {
            Some(rest) if rest.is_empty() || rest.starts_with('/') => rest.trim_start_matches('/'),
            _ => path,
        };
        if path.starts_with('/') {
            self.real_path(path).await
        } else if from_home.is_empty() {
            Ok(self.home.clone())
        } else {
            self.real_path(&join(&self.home, from_home)).await
        }
    }

    /// What is at a path, without following a link.
    pub(crate) async fn attributes(&self, path: &str) -> Result<Option<FileAttributes>, SshError> {
        match self.sftp.lstat(path).await {
            Ok(attrs) => Ok(Some(attrs.attrs)),
            Err(SftpError::Status(s)) if s.status_code == StatusCode::NoSuchFile => Ok(None),
            Err(e) => Err(self.explain(path, e).await),
        }
    }

    /// One entry, with where it leads if it is a link.
    pub async fn stat(&self, path: &str) -> Result<Entry, SshError> {
        let attrs = self.check(path, self.sftp.lstat(path).await).await?.attrs;
        let (folder, name) = split(path);
        let entry = Entry::new(folder, name.to_owned(), "", &attrs);
        Ok(self.follow(entry).await)
    }

    /// Adds where a link leads. A link that can't be read is left as it is.
    async fn follow(&self, mut entry: Entry) -> Entry {
        if entry.kind != Kind::Link {
            return entry;
        }
        let (target, there) = tokio::join!(
            self.sftp.readlink(entry.path.clone()),
            self.sftp.stat(entry.path.clone())
        );
        let there = there.ok().map(|a| a.attrs);
        if let Some(attrs) = &there {
            entry.size = attrs.size.unwrap_or(0);
        }
        entry.link = Some(Link {
            target: target
                .ok()
                .and_then(|name| name.files.into_iter().next())
                .map(|f| f.filename)
                .unwrap_or_default(),
            kind: there.map(|a| a.file_type().into()),
        });
        entry
    }

    /// Everything in a folder, links not looked into.
    async fn read_folder(&self, path: &str, limit: usize) -> Result<(Vec<Entry>, bool), SshError> {
        let handle = self
            .check(path, self.sftp.opendir(path).await)
            .await?
            .handle;
        let mut entries = Vec::new();
        let mut truncated = false;
        let result = loop {
            match self.sftp.readdir(handle.clone()).await {
                Ok(names) => {
                    entries.extend(
                        names
                            .files
                            .into_iter()
                            .filter(|f| plain_name(&f.filename))
                            .map(|f| Entry::new(path, f.filename, &f.longname, &f.attrs)),
                    );
                    if entries.len() > limit {
                        entries.truncate(limit);
                        truncated = true;
                        break Ok(());
                    }
                }
                Err(SftpError::Status(s)) if s.status_code == StatusCode::Eof => break Ok(()),
                Err(e) => break Err(self.explain(path, e).await),
            }
        };
        let _ = self.sftp.close(handle).await;
        result.map(|()| (entries, truncated))
    }

    /// The contents of a folder, as [`Files::resolve`] understands its path.
    pub async fn list(&self, path: &str) -> Result<Listing, SshError> {
        let path = self.resolve(path).await?;
        let (entries, truncated) = self.read_folder(&path, LIST_LIMIT).await?;
        let mut entries: Vec<Entry> = stream::iter(entries)
            .map(|entry| self.follow(entry))
            .buffer_unordered(AT_ONCE)
            .collect()
            .await;
        entries.sort_by_cached_key(|e| (!e.leads_to_folder(), e.name.to_lowercase()));
        Ok(Listing {
            path,
            entries,
            truncated,
        })
    }

    fn exists(path: &str) -> SshError {
        SshError::File {
            problem: FileProblem::Exists,
            path: path.to_owned(),
            message: format!("There is already something at {path}."),
        }
    }

    /// Makes a folder.
    pub async fn create_folder(&self, path: &str) -> Result<(), SshError> {
        if self.attributes(path).await?.is_some() {
            return Err(Self::exists(path));
        }
        let made = self.sftp.mkdir(path, FileAttributes::empty()).await;
        self.check(path, made).await.map(drop)
    }

    /// Makes an empty file.
    pub async fn create_file(&self, path: &str) -> Result<(), SshError> {
        if self.attributes(path).await?.is_some() {
            return Err(Self::exists(path));
        }
        let flags = OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE;
        let opened = self.sftp.open(path, flags, FileAttributes::empty()).await;
        let handle = self.check(path, opened).await?.handle;
        self.check(path, self.sftp.close(handle).await)
            .await
            .map(drop)
    }

    /// Renames or moves, never over something else.
    pub async fn rename(&self, from: &str, to: &str) -> Result<(), SshError> {
        if from == to {
            return Ok(());
        }
        let here = self.check(from, self.sftp.lstat(from).await).await?.attrs;
        if let Some(there) = self.attributes(to).await? {
            let same_file_other_case = from.eq_ignore_ascii_case(to)
                && there.size == here.size
                && there.mtime == here.mtime;
            if !same_file_other_case {
                return Err(Self::exists(to));
            }
        }
        self.check(from, self.sftp.rename(from, to).await)
            .await
            .map(drop)
    }

    /// Puts `from` in the place of `to`, in one step where the server can.
    pub(crate) async fn take_place(&self, from: &str, to: &str) -> Result<(), SshError> {
        if self.atomic_rename {
            return self
                .check(to, self.sftp.posix_rename(from, to).await)
                .await
                .map(drop);
        }
        if self.attributes(to).await?.is_some() {
            self.check(to, self.sftp.remove(to).await).await?;
        }
        self.check(to, self.sftp.rename(from, to).await)
            .await
            .map(drop)
    }

    /// Everything below a path, each folder before what is in it. Links are
    /// listed, not entered.
    pub(crate) async fn tree(
        &self,
        root: Entry,
        cancel: &CancellationToken,
    ) -> Result<Vec<Entry>, SshError> {
        let mut found = vec![root];
        let mut next = 0;
        while let Some(entry) = found.get(next) {
            if cancel.is_cancelled() {
                return Err(SshError::Cancelled);
            }
            next += 1;
            if entry.kind == Kind::Folder {
                let path = entry.path.clone();
                let (inside, _) = self.read_folder(&path, usize::MAX).await?;
                found.extend(inside);
            }
        }
        Ok(found)
    }

    /// Deletes files and folders with everything in them. Links go, what they
    /// lead to stays. `counters` follows it.
    pub async fn remove(
        &self,
        paths: &[String],
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let mut doomed = Vec::new();
        for path in paths {
            let path = path.trim_end_matches('/');
            if path.is_empty() || path == self.home || self.home.starts_with(&format!("{path}/")) {
                return Err(SshError::File {
                    problem: FileProblem::Denied,
                    path: path.to_owned(),
                    message: "Cipi does not delete your home folder, nor one that contains it."
                        .to_owned(),
                });
            }
            let attrs = self.check(path, self.sftp.lstat(path).await).await?.attrs;
            let (folder, name) = split(path);
            let root = Entry::new(folder, name.to_owned(), "", &attrs);
            doomed.extend(self.tree(root, cancel).await?);
        }
        counters.expect(doomed.len() as u64, 0);
        let (folders, files): (Vec<Entry>, Vec<Entry>) =
            doomed.into_iter().partition(|e| e.kind == Kind::Folder);
        stream::iter(files.into_iter().map(Ok::<Entry, SshError>))
            .try_for_each_concurrent(AT_ONCE, |file| async move {
                go_on(cancel)?;
                counters.begin(&file.name);
                self.check(&file.path, self.sftp.remove(file.path.clone()).await)
                    .await?;
                counters.finish(Step::Done);
                Ok(())
            })
            .await?;
        for folder in folders.iter().rev() {
            go_on(cancel)?;
            counters.begin(&folder.name);
            self.check(&folder.path, self.sftp.rmdir(folder.path.clone()).await)
                .await?;
            counters.finish(Step::Done);
        }
        Ok(())
    }

    /// Changes permissions. With `inside`, those of everything below as well:
    /// folders get the same, and files too except that they do not become
    /// executable if they were not.
    pub async fn set_mode(&self, path: &str, mode: u32, inside: bool) -> Result<(), SshError> {
        if !inside {
            return self.set_one_mode(path, mode).await;
        }
        let root = self.stat(path).await?;
        let mut all = self.tree(root, &CancellationToken::new()).await?;
        all.reverse();
        stream::iter(
            all.into_iter()
                .filter(|e| e.kind != Kind::Link)
                .map(Ok::<Entry, SshError>),
        )
        .try_for_each_concurrent(AT_ONCE, |entry| async move {
            let runs = entry.kind == Kind::Folder || entry.mode.unwrap_or(0) & 0o111 != 0;
            let mode = if runs { mode } else { mode & !0o111 };
            self.set_one_mode(&entry.path, mode).await
        })
        .await
    }

    pub(crate) async fn set_one_mode(&self, path: &str, mode: u32) -> Result<(), SshError> {
        let attrs = FileAttributes {
            permissions: Some(mode & PERMISSIONS),
            ..FileAttributes::empty()
        };
        self.check(path, self.sftp.setstat(path, attrs).await)
            .await
            .map(drop)
    }

    /// Reads a whole file, unless it is larger than `limit`.
    async fn read_all(&self, path: &str, limit: u64) -> Result<Contents, SshError> {
        let attrs = self.check(path, self.sftp.stat(path).await).await?.attrs;
        if attrs.file_type() != FileType::File {
            return Err(SshError::File {
                problem: FileProblem::Failed,
                path: path.to_owned(),
                message: format!("{path} is not a file."),
            });
        }
        let size = attrs.size.unwrap_or(0);
        if size > limit {
            return Ok(Contents::Over(size));
        }
        let opened = self
            .sftp
            .open(path, OpenFlags::READ, FileAttributes::empty())
            .await;
        let handle = self.check(path, opened).await?.handle;
        let mut bytes = Vec::new();
        let result = loop {
            match self
                .sftp
                .read(handle.clone(), bytes.len() as u64, 32 * 1024)
                .await
            {
                Ok(data) if data.data.is_empty() => break Ok(()),
                Ok(data) => bytes.extend_from_slice(&data.data),
                Err(SftpError::Status(s)) if s.status_code == StatusCode::Eof => break Ok(()),
                Err(e) => break Err(self.explain(path, e).await),
            }
            if bytes.len() as u64 > limit {
                break Ok(());
            }
        };
        let _ = self.sftp.close(handle).await;
        result?;
        if bytes.len() as u64 > limit {
            return Ok(Contents::Over(bytes.len() as u64));
        }
        Ok(Contents::Whole(bytes))
    }

    /// Opens a file as text, if it is and has at most `limit` bytes.
    pub async fn read_text(&self, path: &str, limit: u64) -> Result<TextRead, SshError> {
        let bytes = match self.read_all(path, limit).await? {
            Contents::Whole(bytes) => bytes,
            Contents::Over(size) => return Ok(TextRead::TooLarge { size, limit }),
        };
        let size = bytes.len() as u64;
        let version = version_of(&bytes);
        if bytes.iter().take(PROBE).any(|b| *b == 0) {
            return Ok(TextRead::Binary { size });
        }
        let Ok(text) = String::from_utf8(bytes) else {
            return Ok(TextRead::Binary { size });
        };
        let crlf = text.matches("\r\n").count();
        let all = text.matches('\n').count();
        let line_ends = match crlf {
            0 => "lf",
            n if n == all => "crlf",
            _ => "mixed",
        };
        Ok(TextRead::Text(TextFile {
            path: path.to_owned(),
            text: text.replace("\r\n", "\n"),
            version,
            line_ends,
        }))
    }

    /// Saves a text file and returns its new version. With `expected`, the
    /// version it was read as, a file that changed or went away meanwhile is
    /// left alone and the error says so.
    pub async fn write_text(
        &self,
        path: &str,
        text: &str,
        crlf: bool,
        expected: Option<&str>,
    ) -> Result<String, SshError> {
        let text = if crlf {
            text.replace("\r\n", "\n").replace('\n', "\r\n")
        } else {
            text.to_owned()
        };
        if let Some(expected) = expected {
            self.still(path, expected).await?;
        }
        let bytes = text.into_bytes();
        self.put(
            path,
            &mut bytes.as_slice(),
            None,
            &Counters::default(),
            &CancellationToken::new(),
        )
        .await?;
        Ok(version_of(&bytes))
    }

    /// Fails when a file is no longer the version it was.
    async fn still(&self, path: &str, expected: &str) -> Result<(), SshError> {
        let message = match self.read_all(path, u64::from(u32::MAX)).await {
            Ok(Contents::Whole(bytes)) if version_of(&bytes) == expected => return Ok(()),
            Ok(_) => format!("{path} changed on the server since you opened it."),
            Err(SshError::File {
                problem: FileProblem::NotFound,
                ..
            }) => format!("{path} was deleted on the server since you opened it."),
            Err(e) => return Err(e),
        };
        Err(SshError::File {
            problem: FileProblem::Changed,
            path: path.to_owned(),
            message,
        })
    }

    /// The names of `names` that are taken in a folder.
    pub async fn taken(&self, folder: &str, names: &[String]) -> Result<Vec<String>, SshError> {
        let mut taken = Vec::new();
        for name in names {
            if self.attributes(&join(folder, name)).await?.is_some() {
                taken.push(name.clone());
            }
        }
        Ok(taken)
    }

    /// The free and total bytes of the disk a path is on, when the server says.
    pub async fn free_space(&self, path: &str) -> Option<(u64, u64)> {
        let asked = tokio::time::timeout(Duration::from_secs(5), self.sftp.statvfs(path)).await;
        let disk = asked.ok()?.ok()?;
        Some((
            disk.blocks_avail.checked_mul(disk.fragment_size)?,
            disk.blocks.checked_mul(disk.fragment_size)?,
        ))
    }
}

/// An error once the user has given up.
fn go_on(cancel: &CancellationToken) -> Result<(), SshError> {
    if cancel.is_cancelled() {
        Err(SshError::Cancelled)
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_join_and_split() {
        assert_eq!(join("/", "etc"), "/etc");
        assert_eq!(join("/srv/app/", "a b"), "/srv/app/a b");
        assert_eq!(split("/srv/app/x"), ("/srv/app", "x"));
        assert_eq!(split("/etc/"), ("/", "etc"));
    }

    #[test]
    fn a_name_can_not_climb() {
        for bad in ["", ".", "..", "../x", "a/b", "/etc", "a\0b"] {
            assert!(!plain_name(bad), "{bad:?}");
        }
        for good in ["a", "..a", ".env", "è vero"] {
            assert!(plain_name(good), "{good:?}");
        }
    }

    #[test]
    fn owners_come_from_the_long_form() {
        let long = "drwxr-xr-x    5 deploy   www-data     4096 Nov 27 10:12 current";
        assert_eq!(
            owners(long),
            Some(("deploy".to_owned(), "www-data".to_owned()))
        );
        assert_eq!(owners(""), None);
        assert_eq!(owners("current"), None);
    }
}
