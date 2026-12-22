use std::fs::File;
use std::io::{self, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use flate2::read::MultiGzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::error::DbError;

/// A file being written, on a thread of its own. It gets its name only when it
/// is whole: a stopped export leaves nothing behind.
pub struct Output {
    path: PathBuf,
    chunks: Option<mpsc::Sender<Vec<u8>>>,
    writer: Option<JoinHandle<io::Result<u64>>>,
    pending: Vec<u8>,
}

/// Text is handed to the disk in pieces of about this size.
const CHUNK: usize = 256 << 10;

fn unfinished(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_owned();
    name.push(".part");
    path.with_file_name(name)
}

impl Output {
    /// Starts a file, compressed when its name ends in `.gz`.
    pub async fn create(path: &Path) -> Result<Self, DbError> {
        let zipped = path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("gz"));
        let part = unfinished(path);
        let creating = part.clone();
        let file = tokio::task::spawn_blocking(move || File::create(creating))
            .await
            .map_err(|e| DbError::Lost(e.to_string()))?
            .map_err(|e| DbError::file(path, &e))?;
        let (chunks, mut inbox) = mpsc::channel::<Vec<u8>>(4);
        let writer = tokio::task::spawn_blocking(move || {
            let mut written = 0;
            let mut write = |out: &mut dyn Write| -> io::Result<()> {
                while let Some(chunk) = inbox.blocking_recv() {
                    out.write_all(&chunk)?;
                    written += chunk.len() as u64;
                }
                Ok(())
            };
            let mut file = BufWriter::new(file);
            if zipped {
                let mut out = GzEncoder::new(&mut file, Compression::default());
                write(&mut out)?;
                out.finish()?;
            } else {
                write(&mut file)?;
            }
            file.flush()?;
            Ok(written)
        });
        Ok(Self {
            path: path.to_owned(),
            chunks: Some(chunks),
            writer: Some(writer),
            pending: Vec::new(),
        })
    }

    /// Adds to the file.
    pub async fn write(&mut self, bytes: &[u8]) -> Result<(), DbError> {
        self.pending.extend_from_slice(bytes);
        if self.pending.len() >= CHUNK {
            self.flush().await?;
        }
        Ok(())
    }

    async fn flush(&mut self) -> Result<(), DbError> {
        let chunk = std::mem::take(&mut self.pending);
        let sent = match &self.chunks {
            Some(chunks) => chunks.send(chunk).await.is_ok(),
            None => false,
        };
        if sent {
            return Ok(());
        }
        // The thread only stops early when the disk refused something.
        self.ended().await.map(|_| ())
    }

    async fn ended(&mut self) -> Result<u64, DbError> {
        self.chunks = None;
        match self.writer.take() {
            Some(writer) => writer
                .await
                .map_err(|e| DbError::Lost(e.to_string()))?
                .map_err(|e| DbError::file(&self.path, &e)),
            None => Err(DbError::invalid("The file is closed")),
        }
    }

    /// Ends the file and gives it its name. Returns how much was written,
    /// before compression.
    pub async fn finish(mut self) -> Result<u64, DbError> {
        if !self.pending.is_empty() {
            self.flush().await?;
        }
        let written = self.ended().await?;
        std::fs::rename(unfinished(&self.path), &self.path)
            .map_err(|e| DbError::file(&self.path, &e))?;
        Ok(written)
    }
}

impl Drop for Output {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(unfinished(&self.path));
    }
}

/// A file being read, on a thread of its own, unpacked when it is gzip.
pub(super) struct Input {
    path: PathBuf,
    chunks: mpsc::Receiver<io::Result<Vec<u8>>>,
    read: Arc<AtomicU64>,
    /// Its size on disk.
    pub(super) size: u64,
}

/// Counts what is taken from the disk, which is what progress is measured in.
struct Counted {
    file: File,
    read: Arc<AtomicU64>,
}

impl Read for Counted {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let n = self.file.read(buffer)?;
        self.read.fetch_add(n as u64, Ordering::Relaxed);
        Ok(n)
    }
}

impl Input {
    pub(super) async fn open(path: &Path) -> Result<Self, DbError> {
        let opening = path.to_owned();
        let read = Arc::new(AtomicU64::new(0));
        let counter = Arc::clone(&read);
        let opened = tokio::task::spawn_blocking(move || {
            let mut file = File::open(&opening)?;
            let size = file.metadata()?.len();
            let mut start = [0; 2];
            let zipped = file.read(&mut start)? == 2 && start == [0x1f, 0x8b];
            io::Seek::rewind(&mut file)?;
            let file = Counted {
                file,
                read: counter,
            };
            let reader: Box<dyn Read + Send> = if zipped {
                Box::new(MultiGzDecoder::new(file))
            } else {
                Box::new(file)
            };
            Ok((reader, size))
        });
        let (mut reader, size) = opened
            .await
            .map_err(|e| DbError::Lost(e.to_string()))?
            .map_err(|e: io::Error| DbError::file(path, &e))?;
        let (sender, chunks) = mpsc::channel(2);
        tokio::task::spawn_blocking(move || loop {
            let mut chunk = Vec::with_capacity(CHUNK);
            let limit = CHUNK as u64;
            let read = (&mut reader).take(limit).read_to_end(&mut chunk);
            let message = match read {
                Ok(0) => break,
                Ok(_) => Ok(chunk),
                Err(e) => Err(e),
            };
            let failed = message.is_err();
            if sender.blocking_send(message).is_err() || failed {
                break;
            }
        });
        Ok(Self {
            path: path.to_owned(),
            chunks,
            read,
            size,
        })
    }

    /// The next piece of its content; `None` at the end.
    pub(super) async fn next(&mut self) -> Result<Option<Vec<u8>>, DbError> {
        self.chunks
            .recv()
            .await
            .transpose()
            .map_err(|e| DbError::file(&self.path, &e))
    }

    /// How much of the file was read, on disk.
    pub(super) fn position(&self) -> u64 {
        self.read.load(Ordering::Relaxed)
    }
}

/// The lines of a file, with their numbers from 1.
pub(crate) struct Lines {
    input: Input,
    buffer: Vec<u8>,
    at: usize,
    line: u64,
    ended: bool,
}

impl Lines {
    pub(crate) async fn open(path: &Path) -> Result<Self, DbError> {
        Ok(Self {
            input: Input::open(path).await?,
            buffer: Vec::new(),
            at: 0,
            line: 0,
            ended: false,
        })
    }

    pub(crate) async fn next(&mut self) -> Result<Option<(u64, Vec<u8>)>, DbError> {
        loop {
            let rest = self.buffer.get(self.at..).unwrap_or_default();
            let end = memchr::memchr(b'\n', rest).map(|end| end + 1);
            if let Some(end) = end.or((self.ended && !rest.is_empty()).then_some(rest.len())) {
                let line = rest
                    .get(..end)
                    .unwrap_or_default()
                    .trim_ascii_end()
                    .to_vec();
                self.at += end;
                self.line += 1;
                return Ok(Some((self.line, line)));
            }
            if self.ended {
                return Ok(None);
            }
            self.buffer.drain(..self.at);
            self.at = 0;
            match self.input.next().await? {
                Some(chunk) => self.buffer.extend(chunk),
                None => self.ended = true,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn files_come_back_as_written() {
        let dir = tempfile::tempdir().unwrap();
        let text = "a line\n".repeat(100_000);
        for name in ["plain.sql", "packed.sql.gz"] {
            let path = dir.path().join(name);
            let mut out = Output::create(&path).await.unwrap();
            for line in text.as_bytes().chunks(1000) {
                out.write(line).await.unwrap();
            }
            assert!(!path.exists(), "it has no name yet");
            assert_eq!(out.finish().await.unwrap(), text.len() as u64);
            let mut input = Input::open(&path).await.unwrap();
            let mut read = Vec::new();
            while let Some(chunk) = input.next().await.unwrap() {
                read.extend(chunk);
            }
            assert_eq!(read, text.as_bytes(), "{name}");
            assert_eq!(input.position(), input.size);
        }
        let packed = std::fs::metadata(dir.path().join("packed.sql.gz")).unwrap();
        assert!(packed.len() < 10_000);
    }

    #[tokio::test]
    async fn a_dropped_file_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let mut out = Output::create(&dir.path().join("x.csv")).await.unwrap();
        out.write(b"half").await.unwrap();
        drop(out);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(Output::create(Path::new("/nowhere/x.csv")).await.is_err());
    }
}
