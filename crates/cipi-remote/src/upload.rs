use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use reqwest::multipart::{Form, Part};
use serde::Serialize;
use serde_json::{json, Value};
use tokio::io::AsyncReadExt as _;

use crate::client::Client;
use crate::error::{ErrorKind, RemoteError};
use crate::files::trouble;
use crate::request::{Call, Method};

/// Never more than this in memory at once, whatever the server would take.
const BIGGEST_CHUNK: u64 = 8 * 1024 * 1024;

/// Stops an upload from another thread.
#[derive(Debug, Clone, Default)]
pub struct Cancel(Arc<AtomicBool>);

impl Cancel {
    /// Asks the upload to stop before its next piece.
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }

    fn check(&self) -> Result<(), RemoteError> {
        if self.0.load(Ordering::Relaxed) {
            return Err(RemoteError::new(
                ErrorKind::Cancelled,
                "The upload was stopped.",
            ));
        }
        Ok(())
    }
}

/// A database dump on this computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Dump {
    /// Where it is.
    pub path: PathBuf,
    /// Its name.
    pub name: String,
    /// Its size in bytes.
    pub size: u64,
}

impl Dump {
    /// Checks that `path` is a dump the API can restore.
    pub fn open(path: &Path) -> Result<Self, RemoteError> {
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let lower = name.to_lowercase();
        if ![".sql", ".sql.gz"].iter().any(|end| lower.ends_with(end)) {
            return Err(RemoteError::new(
                ErrorKind::Invalid,
                "Choose a .sql or .sql.gz file.",
            ));
        }
        let size = std::fs::metadata(path)
            .map_err(|e| trouble(path, &e.to_string()))?
            .len();
        if size == 0 {
            return Err(RemoteError::new(ErrorKind::Invalid, "This file is empty."));
        }
        Ok(Self {
            path: path.to_path_buf(),
            name,
            size,
        })
    }
}

/// How far an upload is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct UploadProgress {
    /// Bytes the server has.
    pub sent: u64,
    /// Bytes in all.
    pub total: u64,
}

impl Client {
    /// Sends a dump in pieces and returns the id to restore a database from:
    /// `POST /dbs/{name}/restore` with `upload_id`. When it stops half way, the
    /// server is told to forget what arrived.
    pub async fn upload_dump(
        &self,
        dump: &Dump,
        cancel: &Cancel,
        progress: impl Fn(UploadProgress) + Send,
    ) -> Result<String, RemoteError> {
        let start = Call::new(
            Method::Post,
            "/dbs/uploads",
            None,
            Some(json!({"filename": dump.name, "size": dump.size})),
            None,
        )?;
        let started = self.send(start).await?;
        let data = started.get("data").unwrap_or(&Value::Null);
        let id = data.get("upload_id").and_then(Value::as_str);
        let chunk = data.get("chunk_size").and_then(Value::as_u64);
        let (Some(id), Some(chunk)) = (id, chunk.filter(|size| *size > 0)) else {
            return Err(RemoteError::new(
                ErrorKind::Server,
                "The server did not start the upload.",
            ));
        };
        let sent = self
            .send_pieces(dump, id, chunk.min(BIGGEST_CHUNK), cancel, progress)
            .await;
        if let Err(error) = sent {
            if let Ok(forget) = Call::new(
                Method::Delete,
                &format!("/dbs/uploads/{id}"),
                None,
                None,
                None,
            ) {
                let _ = self.send(forget).await;
            }
            return Err(error);
        }
        Ok(id.to_owned())
    }

    async fn send_pieces(
        &self,
        dump: &Dump,
        id: &str,
        chunk: u64,
        cancel: &Cancel,
        progress: impl Fn(UploadProgress) + Send,
    ) -> Result<(), RemoteError> {
        let io = |e: std::io::Error| trouble(&dump.path, &e.to_string());
        let mut file = tokio::fs::File::open(&dump.path).await.map_err(io)?;
        let path = format!("/dbs/uploads/{id}/chunks");
        let mut sent = 0;
        let mut index = 0_u64;
        progress(UploadProgress {
            sent,
            total: dump.size,
        });
        while sent < dump.size {
            cancel.check()?;
            let mut piece = Vec::new();
            let read = (&mut file)
                .take(chunk)
                .read_to_end(&mut piece)
                .await
                .map_err(io)? as u64;
            if read == 0 {
                return Err(trouble(
                    &dump.path,
                    "the file got shorter while it was sent",
                ));
            }
            let form = Form::new()
                .text("index", index.to_string())
                .part("chunk", Part::bytes(piece).file_name("chunk.bin"));
            let call = Call::new(Method::Post, &path, None, None, None)?;
            let request = self
                .request(&call)?
                .multipart(form)
                .timeout(Duration::from_secs(300));
            self.answer(request).await?;
            sent += read;
            index += 1;
            progress(UploadProgress {
                sent,
                total: dump.size,
            });
        }
        Ok(())
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::testing::{client_to, FakeServer};

    const ID: &str = "7d0f1a52-1111-4222-8333-444455556666";

    fn dump(dir: &Path, contents: &str) -> Dump {
        let path = dir.join("shop.sql");
        std::fs::write(&path, contents).unwrap();
        Dump::open(&path).unwrap()
    }

    async fn server(refuse_second: bool) -> FakeServer {
        FakeServer::start(move |request| {
            if request.starts_with("POST /api/dbs/uploads ") {
                return (
                    201,
                    format!("{{\"data\":{{\"upload_id\":\"{ID}\",\"chunk_size\":4}}}}"),
                );
            }
            if refuse_second && request.contains("\r\n\r\n1\r\n") {
                return (507, "{\"error\":\"The disk is full\"}".to_owned());
            }
            (200, "{\"data\":{}}".to_owned())
        })
        .await
    }

    #[test]
    fn only_dumps_can_be_restored() {
        let dir = tempfile::tempdir().unwrap();
        for (name, contents, ok) in [
            ("a.sql", "x", true),
            ("A.SQL.GZ", "x", true),
            ("a.zip", "x", false),
            ("a.gz", "x", false),
            ("empty.sql", "", false),
        ] {
            let path = dir.path().join(name);
            std::fs::write(&path, contents).unwrap();
            assert_eq!(Dump::open(&path).is_ok(), ok, "{name}");
        }
        assert!(Dump::open(&dir.path().join("missing.sql")).is_err());
    }

    #[tokio::test]
    async fn sends_a_dump_in_pieces_and_says_how_far() {
        let dir = tempfile::tempdir().unwrap();
        let server = server(false).await;
        let seen = Mutex::new(Vec::new());
        let id = client_to(&server.address)
            .upload_dump(&dump(dir.path(), "aaaabbbbcc"), &Cancel::default(), |p| {
                seen.lock().unwrap().push(p.sent);
            })
            .await
            .unwrap();
        assert_eq!(id, ID);
        assert_eq!(*seen.lock().unwrap(), [0, 4, 8, 10]);
        let requests = server.seen();
        assert_eq!(requests.len(), 4);
        assert!(requests[0].ends_with("{\"filename\":\"shop.sql\",\"size\":10}"));
        for (request, index, piece) in [
            (&requests[1], "0", "aaaa"),
            (&requests[2], "1", "bbbb"),
            (&requests[3], "2", "cc"),
        ] {
            assert!(request.starts_with(&format!("POST /api/dbs/uploads/{ID}/chunks ")));
            assert!(
                request.contains(&format!("\r\n\r\n{index}\r\n")),
                "{request}"
            );
            assert!(
                request.contains(&format!("\r\n\r\n{piece}\r\n")),
                "{request}"
            );
        }
    }

    #[tokio::test]
    async fn a_stopped_or_failed_upload_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let dump = dump(dir.path(), "aaaabbbbcc");

        let failing = server(true).await;
        let error = client_to(&failing.address)
            .upload_dump(&dump, &Cancel::default(), |_| {})
            .await
            .unwrap_err();
        assert_eq!(error.message, "The disk is full");
        let last = failing.seen().pop().unwrap();
        assert!(last.starts_with(&format!("DELETE /api/dbs/uploads/{ID} ")));

        let stopped = server(false).await;
        let cancel = Cancel::default();
        let error = client_to(&stopped.address)
            .upload_dump(&dump, &cancel, |p| {
                if p.sent == 4 {
                    cancel.cancel();
                }
            })
            .await
            .unwrap_err();
        assert_eq!(error.kind, ErrorKind::Cancelled);
        let last = stopped.seen().pop().unwrap();
        assert!(last.starts_with(&format!("DELETE /api/dbs/uploads/{ID} ")));
    }
}
