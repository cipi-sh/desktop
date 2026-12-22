//! Moving files between this computer and a server: whole folders, several
//! files at once, many requests in flight, and nothing half-written left
//! behind under the real name.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, UNIX_EPOCH};

use futures_util::stream::{self, FuturesOrdered, FuturesUnordered, StreamExt, TryStreamExt};
use rand::Rng;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::{FileAttributes, OpenFlags, SftpHandle, StatusCode};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

use crate::error::{FileProblem, SshError};
use crate::files::{join, plain_name, split, Entry, Files, Kind};

/// The size of one request. Every server takes it.
const CHUNK: usize = 32 * 1024;

/// Requests in flight per file: with [`CHUNK`], what a fast line far away
/// needs to stay full.
const IN_FLIGHT: usize = 32;

/// Files moved at once.
const FILES_AT_ONCE: usize = 4;

/// The most failures that are remembered one by one.
const FAILURES: usize = 50;

/// What to do with something that is there already.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Conflict {
    /// Files are replaced, folders merged.
    Replace,
    /// It stays, the new one is left out.
    Skip,
    /// The new one gets another name, as `report 2.pdf`.
    KeepBoth,
}

/// How far a long operation is. It is written by the operation and read by
/// whoever shows it.
#[derive(Debug, Default)]
pub struct Counters {
    files: AtomicU64,
    files_done: AtomicU64,
    bytes: AtomicU64,
    bytes_done: AtomicU64,
    skipped: AtomicU64,
    failed: AtomicU64,
    notes: Mutex<Notes>,
}

#[derive(Debug, Default)]
struct Notes {
    current: String,
    failures: Vec<Failure>,
}

/// Something that could not be moved.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Failure {
    /// Its name.
    pub name: String,
    /// Why not.
    pub reason: String,
}

/// [`Counters`] at one moment.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    /// How many files there are; 0 while they are being counted.
    pub files: u64,
    /// How many are done with, well or not.
    pub files_done: u64,
    /// How many bytes there are.
    pub bytes: u64,
    /// How many have moved.
    pub bytes_done: u64,
    /// How many were left out: links to folders, sockets, and what was there.
    pub skipped: u64,
    /// How many failed.
    pub failed: u64,
    /// The one being moved.
    pub current: String,
    /// The first of the failures.
    pub failures: Vec<Failure>,
}

/// How one file ended.
pub(crate) enum Step {
    Done,
    Skipped,
    Failed(String, String),
}

impl Counters {
    fn notes(&self) -> MutexGuard<'_, Notes> {
        self.notes.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn expect(&self, files: u64, bytes: u64) {
        self.files.fetch_add(files, Relaxed);
        self.bytes.fetch_add(bytes, Relaxed);
    }

    pub(crate) fn begin(&self, name: &str) {
        name.clone_into(&mut self.notes().current);
    }

    fn moved(&self, bytes: usize) {
        self.bytes_done.fetch_add(bytes as u64, Relaxed);
    }

    pub(crate) fn finish(&self, step: Step) {
        self.files_done.fetch_add(1, Relaxed);
        match step {
            Step::Done => {}
            Step::Skipped => self.left_out(1),
            Step::Failed(name, reason) => {
                self.failed.fetch_add(1, Relaxed);
                let mut notes = self.notes();
                if notes.failures.len() < FAILURES {
                    notes.failures.push(Failure { name, reason });
                }
            }
        }
    }

    fn left_out(&self, count: u64) {
        self.skipped.fetch_add(count, Relaxed);
    }

    /// How far it is now.
    #[must_use]
    pub fn snapshot(&self) -> Snapshot {
        let notes = self.notes();
        Snapshot {
            files: self.files.load(Relaxed),
            files_done: self.files_done.load(Relaxed),
            bytes: self.bytes.load(Relaxed),
            bytes_done: self.bytes_done.load(Relaxed),
            skipped: self.skipped.load(Relaxed),
            failed: self.failed.load(Relaxed),
            current: notes.current.clone(),
            failures: notes.failures.clone(),
        }
    }
}

/// A file of this computer on its way up.
#[derive(Debug)]
struct Outgoing {
    from: PathBuf,
    to: String,
    name: String,
    size: u64,
    mode: u32,
}

/// What is to go up: the folders to make, in order, and the files to put in
/// them.
#[derive(Debug, Default)]
struct Upload {
    folders: Vec<String>,
    files: Vec<Outgoing>,
    skipped: u64,
}

/// A name with a number, `report 2.pdf`, for the `n`th copy.
fn numbered(name: &str, n: u32) -> String {
    match name.rsplit_once('.') {
        Some((stem, ending)) if !stem.is_empty() => format!("{stem} {n}.{ending}"),
        _ => format!("{name} {n}"),
    }
}

/// The name a file has until it is whole.
fn unfinished(name: &str) -> String {
    let tag: u32 = rand::thread_rng().gen();
    format!(".{name}.{tag:08x}.part")
}

#[cfg(unix)]
fn mode_of(meta: &std::fs::Metadata) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    meta.permissions().mode() & 0o777
}

#[cfg(not(unix))]
fn mode_of(_: &std::fs::Metadata) -> u32 {
    0o644
}

fn name_of(path: &Path) -> Option<String> {
    path.file_name().map(|n| n.to_string_lossy().into_owned())
}

/// Walks what is to go up. A link to a file counts as the file, one to a
/// folder is left out, since it can lead in circles.
fn plan(from: &Path, to: &str, upload: &mut Upload) -> Result<(), SshError> {
    let failed = |e: std::io::Error| SshError::local(from, &e);
    let meta = std::fs::metadata(from).map_err(failed)?;
    if meta.is_file() {
        upload.files.push(Outgoing {
            from: from.to_owned(),
            to: to.to_owned(),
            name: name_of(from).unwrap_or_default(),
            size: meta.len(),
            mode: mode_of(&meta),
        });
        return Ok(());
    }
    if !meta.is_dir() {
        upload.skipped += 1;
        return Ok(());
    }
    upload.folders.push(to.to_owned());
    for entry in std::fs::read_dir(from).map_err(failed)? {
        let entry = entry.map_err(failed)?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let link_to_folder = entry.file_type().is_ok_and(|t| t.is_symlink())
            && !std::fs::metadata(&path).is_ok_and(|m| m.is_file());
        if link_to_folder || !plain_name(&name) {
            upload.skipped += 1;
        } else {
            plan(&path, &join(to, &name), upload)?;
        }
    }
    Ok(())
}

/// Notes how a file ended. Its own failures are not the end of the others.
fn settle(name: String, result: Result<(), SshError>, counters: &Counters) -> Result<(), SshError> {
    match result {
        Ok(()) => counters.finish(Step::Done),
        Err(e @ (SshError::File { .. } | SshError::Local { .. })) => {
            counters.finish(Step::Failed(name, e.to_string()));
        }
        Err(e) => return Err(e),
    }
    Ok(())
}

/// [`Files::place`] on this computer.
fn local_place(folder: &Path, name: &str, conflict: Conflict) -> Result<Option<PathBuf>, SshError> {
    let path = folder.join(name);
    if !path.exists() || conflict == Conflict::Replace {
        return Ok(Some(path));
    }
    if conflict == Conflict::Skip {
        return Ok(None);
    }
    (2..1000)
        .map(|n| folder.join(numbered(name, n)))
        .find(|p| !p.exists())
        .map(Some)
        .ok_or_else(|| SshError::Local {
            path: path.display().to_string(),
            reason: "there are too many copies of it".to_owned(),
        })
}

/// Where something found below `base` goes below `to`. Only plain names count,
/// so a server can't lead out of the folder that was chosen.
fn below(to: &Path, base: &str, path: &str) -> PathBuf {
    path.strip_prefix(base)
        .unwrap_or_default()
        .split('/')
        .filter(|part| plain_name(part))
        .fold(to.to_owned(), |path, part| path.join(part))
}

impl Files {
    /// The path something gets in a folder, or `None` to leave it out.
    async fn place(
        &self,
        folder: &str,
        name: &str,
        conflict: Conflict,
    ) -> Result<Option<String>, SshError> {
        let path = join(folder, name);
        if conflict == Conflict::Replace || self.attributes(&path).await?.is_none() {
            return Ok(Some(path));
        }
        if conflict == Conflict::Skip {
            return Ok(None);
        }
        for n in 2..1000 {
            let path = join(folder, &numbered(name, n));
            if self.attributes(&path).await?.is_none() {
                return Ok(Some(path));
            }
        }
        Err(SshError::File {
            problem: FileProblem::Exists,
            path,
            message: format!("There are too many copies of {name} there."),
        })
    }

    /// Copies files and folders of this computer into a folder of the server.
    /// A file that fails is noted in `counters` and the others go on; losing
    /// the connection or cancelling ends it all.
    pub async fn upload(
        &self,
        sources: &[PathBuf],
        folder: &str,
        conflict: Conflict,
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let upload = self.plan_upload(sources, folder, conflict).await?;
        counters.left_out(upload.skipped);
        counters.expect(
            upload.files.len() as u64,
            upload.files.iter().map(|f| f.size).sum(),
        );
        for path in &upload.folders {
            if cancel.is_cancelled() {
                return Err(SshError::Cancelled);
            }
            self.ensure_folder(path).await?;
        }
        stream::iter(upload.files.into_iter().map(Ok::<Outgoing, SshError>))
            .try_for_each_concurrent(FILES_AT_ONCE, |file| async move {
                counters.begin(&file.name);
                let sent = self.send(&file, counters, cancel).await;
                settle(file.name, sent, counters)
            })
            .await
    }

    async fn plan_upload(
        &self,
        sources: &[PathBuf],
        folder: &str,
        conflict: Conflict,
    ) -> Result<Upload, SshError> {
        let mut upload = Upload::default();
        for source in sources {
            let Some(name) = name_of(source) else {
                continue;
            };
            let Some(to) = self.place(folder, &name, conflict).await? else {
                upload.skipped += 1;
                continue;
            };
            let source = source.clone();
            upload = tokio::task::spawn_blocking(move || {
                plan(&source, &to, &mut upload).map(|()| upload)
            })
            .await
            .map_err(|e| SshError::Protocol(e.to_string()))??;
        }
        Ok(upload)
    }

    async fn send(
        &self,
        file: &Outgoing,
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let mut source = tokio::fs::File::open(&file.from)
            .await
            .map_err(|e| SshError::local(&file.from, &e))?;
        self.put(&file.to, &mut source, Some(file.mode), counters, cancel)
            .await
    }

    async fn ensure_folder(&self, path: &str) -> Result<(), SshError> {
        match self.sftp.stat(path).await {
            Ok(there) if there.attrs.is_dir() => Ok(()),
            Ok(_) => Err(SshError::File {
                problem: FileProblem::Exists,
                path: path.to_owned(),
                message: format!("{path} is a file, where a folder has to go."),
            }),
            Err(_) => {
                let made = self.sftp.mkdir(path, FileAttributes::empty()).await;
                self.check(path, made).await.map(drop)
            }
        }
    }

    /// Writes a whole file. It is written beside its place and moved there
    /// when complete, so nobody sees half of it. Where that would change its
    /// owner, or the folder takes no new files, it is written in place.
    pub(crate) async fn put(
        &self,
        path: &str,
        source: &mut (dyn AsyncRead + Unpin + Send),
        mode: Option<u32>,
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let current = self.sftp.stat(path).await.ok().map(|a| a.attrs);
        if current.as_ref().is_some_and(FileAttributes::is_dir) {
            return Err(SshError::File {
                problem: FileProblem::Exists,
                path: path.to_owned(),
                message: format!("{path} is a folder, where a file has to go."),
            });
        }
        let path = match &current {
            Some(_) => self.real_path(path).await?,
            None => path.to_owned(),
        };
        let Some(part) = self.beside(&path, current.as_ref()).await? else {
            let flags = OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::TRUNCATE;
            return self.write_to(&path, flags, source, counters, cancel).await;
        };
        let mode = current.as_ref().and_then(|c| c.permissions).or(mode);
        let written = async {
            let flags = OpenFlags::WRITE | OpenFlags::TRUNCATE;
            self.write_to(&part, flags, source, counters, cancel)
                .await?;
            self.set_one_mode(&part, mode.unwrap_or(0o644)).await?;
            self.take_place(&part, &path).await
        }
        .await;
        if written.is_err() {
            let _ = self.sftp.remove(part).await;
        }
        written
    }

    /// Makes the unfinished file beside `path`, unless the finished one would
    /// then belong to someone else than it does now.
    async fn beside(
        &self,
        path: &str,
        current: Option<&FileAttributes>,
    ) -> Result<Option<String>, SshError> {
        let (folder, name) = split(path);
        let part = join(folder, &unfinished(name));
        let flags = OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE;
        let private = FileAttributes {
            permissions: Some(0o600),
            ..FileAttributes::empty()
        };
        let handle = match self.sftp.open(part.clone(), flags, private).await {
            Ok(opened) => opened.handle,
            Err(SftpError::Status(_)) if current.is_some() => return Ok(None),
            Err(e) => return Err(self.explain(path, e).await),
        };
        let made = self.sftp.fstat(handle.clone()).await.ok().map(|a| a.attrs);
        let _ = self.sftp.close(handle).await;
        let same_owner = match (current, &made) {
            (Some(current), Some(made)) => (current.uid, current.gid) == (made.uid, made.gid),
            (Some(_), None) => false,
            (None, _) => true,
        };
        if same_owner {
            return Ok(Some(part));
        }
        let _ = self.sftp.remove(part).await;
        Ok(None)
    }

    async fn write_to(
        &self,
        path: &str,
        flags: OpenFlags,
        source: &mut (dyn AsyncRead + Unpin + Send),
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let opened = self.sftp.open(path, flags, FileAttributes::empty()).await;
        let handle = self.check(path, opened).await?.handle;
        let sent = self
            .write_chunks(path, &handle, source, counters, cancel)
            .await;
        let closed = self.sftp.close(handle).await;
        sent?;
        self.check(path, closed).await.map(drop)
    }

    async fn write_chunks(
        &self,
        path: &str,
        handle: &SftpHandle,
        source: &mut (dyn AsyncRead + Unpin + Send),
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let mut offset = 0_u64;
        let mut under_way = FuturesUnordered::new();
        let mut ended = false;
        loop {
            while !ended && under_way.len() < IN_FLIGHT {
                let mut chunk = Vec::with_capacity(CHUNK);
                let read = (&mut *source)
                    .take(CHUNK as u64)
                    .read_to_end(&mut chunk)
                    .await
                    .map_err(|e| SshError::local(Path::new("The file"), &e))?;
                if read == 0 {
                    ended = true;
                    break;
                }
                let at = offset;
                offset += read as u64;
                under_way.push(async move {
                    self.sftp
                        .write(handle.clone(), at, chunk)
                        .await
                        .map(|_| read)
                });
            }
            let done = tokio::select! {
                biased;
                () = cancel.cancelled() => return Err(SshError::Cancelled),
                done = under_way.next() => done,
            };
            match done {
                Some(result) => counters.moved(self.check(path, result).await?),
                None => return Ok(()),
            }
        }
    }

    /// Copies files and folders of the server into a folder of this computer,
    /// with the same rules as [`Files::upload`].
    pub async fn download(
        &self,
        sources: &[String],
        folder: &Path,
        conflict: Conflict,
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let mut files: Vec<(Entry, PathBuf)> = Vec::new();
        for source in sources {
            let mut root = self.stat(source).await?;
            let Some(to) = local_place(folder, &root.name, conflict)? else {
                counters.left_out(1);
                continue;
            };
            if root.leads_to_folder() {
                root.path = self.resolve(source).await?;
                root.kind = Kind::Folder;
            }
            let base = root.path.clone();
            for entry in self.tree(root, cancel).await? {
                let target = below(&to, &base, &entry.path);
                match entry.kind {
                    Kind::Folder => tokio::fs::create_dir_all(&target)
                        .await
                        .map_err(|e| SshError::local(&target, &e))?,
                    Kind::File | Kind::Link => files.push((entry, target)),
                    Kind::Other => counters.left_out(1),
                }
            }
        }
        let bytes = files
            .iter()
            .filter(|(e, _)| e.kind == Kind::File)
            .map(|(e, _)| e.size)
            .sum();
        counters.expect(files.len() as u64, bytes);
        stream::iter(files.into_iter().map(Ok::<(Entry, PathBuf), SshError>))
            .try_for_each_concurrent(FILES_AT_ONCE, |(entry, target)| async move {
                counters.begin(&entry.name);
                if entry.kind == Kind::Link {
                    let there = self.sftp.stat(entry.path.clone()).await;
                    match there {
                        Ok(there) if there.attrs.is_regular() => {
                            counters.expect(0, there.attrs.size.unwrap_or(0));
                        }
                        _ => {
                            counters.finish(Step::Skipped);
                            return Ok(());
                        }
                    }
                }
                let got = self.get(&entry.path, &target, counters, cancel).await;
                settle(entry.name, got, counters)
            })
            .await
    }

    /// Reads a whole file into one of this computer, under another name until
    /// it is complete, and gives it the time it has on the server.
    async fn get(
        &self,
        path: &str,
        to: &Path,
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        if to.is_dir() {
            return Err(SshError::Local {
                path: to.display().to_string(),
                reason: "it is a folder, where a file has to go".to_owned(),
            });
        }
        let part = to.with_file_name(unfinished(&name_of(to).unwrap_or_default()));
        let written = async {
            let modified = self.read_into(path, &part, counters, cancel).await?;
            tokio::fs::rename(&part, to)
                .await
                .map_err(|e| SshError::local(to, &e))?;
            let file = std::fs::File::options().append(true).open(to);
            if let (Some(modified), Ok(file)) = (modified, file) {
                let time = UNIX_EPOCH + Duration::from_secs(u64::from(modified));
                let _ = file.set_modified(time);
            }
            Ok(())
        }
        .await;
        if written.is_err() {
            let _ = tokio::fs::remove_file(&part).await;
        }
        written
    }

    /// Returns when the file last changed.
    async fn read_into(
        &self,
        path: &str,
        to: &Path,
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<Option<u32>, SshError> {
        let opened = self
            .sftp
            .open(path, OpenFlags::READ, FileAttributes::empty())
            .await;
        let handle = self.check(path, opened).await?.handle;
        let attrs = self.sftp.fstat(handle.clone()).await.ok().map(|a| a.attrs);
        let size = attrs.as_ref().and_then(|a| a.size).unwrap_or(0);
        let read = self
            .read_chunks(path, &handle, size, to, counters, cancel)
            .await;
        let _ = self.sftp.close(handle).await;
        read.map(|()| attrs.and_then(|a| a.mtime))
    }

    /// Asks for a window of chunks at a time until one comes back short, which
    /// is the end. The size only says how many to ask for at first: it is 0
    /// for the files of `/proc`, and a log grows while it is read.
    async fn read_chunks(
        &self,
        path: &str,
        handle: &SftpHandle,
        size: u64,
        to: &Path,
        counters: &Counters,
        cancel: &CancellationToken,
    ) -> Result<(), SshError> {
        let failed = |e: std::io::Error| SshError::local(to, &e);
        let mut file = tokio::fs::File::create(to).await.map_err(failed)?;
        let mut next = 0_u64;
        let mut under_way = FuturesOrdered::new();
        loop {
            while under_way.is_empty() || (next < size && under_way.len() < IN_FLIGHT) {
                under_way.push_back(self.read_chunk(handle, next));
                next += CHUNK as u64;
            }
            let done = tokio::select! {
                biased;
                () = cancel.cancelled() => return Err(SshError::Cancelled),
                done = under_way.next() => done,
            };
            let Some(result) = done else { continue };
            let data = self.check(path, result).await?;
            file.write_all(&data).await.map_err(failed)?;
            counters.moved(data.len());
            if data.len() < CHUNK {
                return file.flush().await.map_err(failed);
            }
        }
    }

    /// Reads until it has a whole chunk or the file ends: a server may give
    /// less than was asked for.
    async fn read_chunk(&self, handle: &SftpHandle, offset: u64) -> Result<Vec<u8>, SftpError> {
        let mut data = Vec::new();
        while data.len() < CHUNK {
            let at = offset + data.len() as u64;
            let left = u32::try_from(CHUNK - data.len()).unwrap_or(u32::MAX);
            match self.sftp.read(handle.clone(), at, left).await {
                Ok(more) if more.data.is_empty() => break,
                Ok(more) => data.extend_from_slice(&more.data),
                Err(SftpError::Status(s)) if s.status_code == StatusCode::Eof => break,
                Err(e) => return Err(e),
            }
        }
        Ok(data)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn copies_are_numbered_before_the_ending() {
        assert_eq!(numbered("report.pdf", 2), "report 2.pdf");
        assert_eq!(numbered("site.tar.gz", 3), "site.tar 3.gz");
        assert_eq!(numbered("Makefile", 2), "Makefile 2");
        assert_eq!(numbered(".env", 2), ".env 2");
    }

    #[test]
    fn a_folder_is_planned_with_its_folders_first() {
        let dir = tempfile::tempdir().unwrap();
        let site = dir.path().join("site");
        std::fs::create_dir_all(site.join("public/css")).unwrap();
        std::fs::write(site.join("public/index.php"), "<?php").unwrap();
        std::fs::write(site.join("public/css/app.css"), "body{}").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&site, site.join("loop")).unwrap();
        let mut upload = Upload::default();
        plan(&site, "/srv/site", &mut upload).unwrap();
        assert_eq!(
            upload.folders,
            ["/srv/site", "/srv/site/public", "/srv/site/public/css"]
        );
        let mut files: Vec<_> = upload.files.iter().map(|f| f.to.as_str()).collect();
        files.sort_unstable();
        assert_eq!(
            files,
            ["/srv/site/public/css/app.css", "/srv/site/public/index.php"]
        );
        assert_eq!(upload.files.iter().map(|f| f.size).sum::<u64>(), 11);
        #[cfg(unix)]
        assert_eq!(upload.skipped, 1);
    }

    #[test]
    fn a_place_on_this_computer() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.txt"), "1").unwrap();
        let at = |name: &str| Some(dir.path().join(name));
        let place = |name, conflict| local_place(dir.path(), name, conflict).unwrap();
        assert_eq!(place("b.txt", Conflict::Skip), at("b.txt"));
        assert_eq!(place("a.txt", Conflict::Skip), None);
        assert_eq!(place("a.txt", Conflict::Replace), at("a.txt"));
        assert_eq!(place("a.txt", Conflict::KeepBoth), at("a 2.txt"));
    }

    #[test]
    fn a_server_can_not_lead_out_of_the_folder() {
        let to = Path::new("/home/me/Downloads/site");
        assert_eq!(below(to, "/srv/site", "/srv/site"), to);
        assert_eq!(
            below(to, "/srv/site", "/srv/site/a/b.txt"),
            to.join("a/b.txt")
        );
        assert_eq!(
            below(to, "/srv/site", "/srv/site/../../.bashrc"),
            to.join(".bashrc")
        );
        assert_eq!(below(to, "/srv/site", "/etc/passwd"), to);
    }

    #[test]
    fn failures_are_counted_past_the_ones_kept() {
        let counters = Counters::default();
        counters.expect(60, 0);
        for i in 0..60 {
            counters.finish(Step::Failed(i.to_string(), "no".to_owned()));
        }
        let now = counters.snapshot();
        assert_eq!((now.failed, now.files_done), (60, 60));
        assert_eq!(now.failures.len(), FAILURES);
    }
}
