//! The program a browser starts to talk to Cipi. It passes on what it is told,
//! both ways, and answers by itself only when the app is not open.

use std::io::{self, Read, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::sync::{Arc, Mutex, PoisonError};

use serde::Deserialize;
use serde_json::{json, Value};

use crate::browsers::FIREFOX_ID;
use crate::wire;

/// Whether this process was started by a browser, going by what it was given:
/// Chrome and its kin say which extension asks, Firefox the file that
/// describes this program and then the extension.
#[must_use]
pub fn asked_for(args: &[String]) -> bool {
    args.iter()
        .take(2)
        .any(|a| a.starts_with("chrome-extension://"))
        || matches!(args, [_, id, ..] if id == FIREFOX_ID)
}

/// What is looked at of a message.
#[derive(Default, Deserialize)]
#[serde(default)]
struct Asked {
    id: Value,
    op: String,
}

fn answer(out: &Mutex<impl Write>, text: &[u8]) -> io::Result<()> {
    wire::write(
        &mut *out.lock().unwrap_or_else(PoisonError::into_inner),
        text,
    )
}

/// Runs until the browser closes `from`. `open` starts the app.
pub fn run<O: Write + Send + 'static>(
    mut from: impl Read,
    to: O,
    socket: &Path,
    open: impl Fn(),
) -> io::Result<()> {
    let to = Arc::new(Mutex::new(to));
    let mut app: Option<UnixStream> = None;
    while let Some(text) = wire::read(&mut from)? {
        let asked: Asked = serde_json::from_slice(&text).unwrap_or_default();
        if asked.op == "open" {
            open();
            answer(
                &to,
                json!({ "id": asked.id, "ok": true }).to_string().as_bytes(),
            )?;
            continue;
        }
        // The app may have been closed and opened since the last one.
        for _ in 0..2 {
            if app.is_none() {
                app = connect(socket, &to);
            }
            match app.as_mut().map(|stream| wire::write(stream, &text)) {
                Some(Ok(())) => break,
                _ => app = None,
            }
        }
        if app.is_none() {
            let closed = json!({ "id": asked.id, "error": "closed" });
            answer(&to, closed.to_string().as_bytes())?;
        }
    }
    Ok(())
}

/// Connects to the app, and passes on what it says from then on.
fn connect<O: Write + Send + 'static>(socket: &Path, to: &Arc<Mutex<O>>) -> Option<UnixStream> {
    let stream = UnixStream::connect(socket).ok()?;
    let mut incoming = stream.try_clone().ok()?;
    let to = Arc::clone(to);
    std::thread::spawn(move || {
        while let Ok(Some(text)) = wire::read(&mut incoming) {
            if answer(&to, &text).is_err() {
                return;
            }
        }
        let _ = incoming.shutdown(std::net::Shutdown::Both);
        let _ = answer(&to, br#"{"event":"closed"}"#);
    });
    Some(stream)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::os::unix::net::UnixListener;
    use std::sync::mpsc;

    use super::*;

    /// Gives what is written to it to a channel, a message at a time.
    struct Said(mpsc::Sender<Value>, Vec<u8>);
    impl Write for Said {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            self.1.extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            let text = std::mem::take(&mut self.1);
            self.0
                .send(serde_json::from_slice(text.get(4..).unwrap()).unwrap())
                .unwrap();
            Ok(())
        }
    }

    fn messages(all: &[Value]) -> Vec<u8> {
        let mut out = Vec::new();
        for one in all {
            wire::write(&mut out, one.to_string().as_bytes()).unwrap();
        }
        out
    }

    #[test]
    fn it_answers_for_an_app_that_is_closed_and_opens_it() {
        let dir = tempfile::tempdir().unwrap();
        let (tx, rx) = mpsc::channel();
        let opened = Mutex::new(0);
        run(
            messages(&[
                json!({"id": 1, "op": "state"}),
                json!({"id": 2, "op": "open"}),
            ])
            .as_slice(),
            Said(tx, Vec::new()),
            &dir.path().join("none.sock"),
            || *opened.lock().unwrap() += 1,
        )
        .unwrap();
        assert_eq!(rx.recv().unwrap(), json!({"id": 1, "error": "closed"}));
        assert_eq!(rx.recv().unwrap(), json!({"id": 2, "ok": true}));
        assert_eq!(*opened.lock().unwrap(), 1);
    }

    #[test]
    fn it_passes_on_both_ways() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("a.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        let app = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let asked = wire::read(&mut stream).unwrap().unwrap();
            wire::write(&mut stream, &asked).unwrap();
            wire::write(&mut stream, br#"{"event":"changed"}"#).unwrap();
        });
        let (tx, rx) = mpsc::channel();
        let (mut browser, from) = UnixStream::pair().unwrap();
        let host = std::thread::spawn(move || run(from, Said(tx, Vec::new()), &socket, || {}));
        let wait = std::time::Duration::from_secs(5);
        wire::write(&mut browser, br#"{"id":1,"op":"state"}"#).unwrap();
        assert_eq!(
            rx.recv_timeout(wait).unwrap(),
            json!({"id": 1, "op": "state"})
        );
        assert_eq!(rx.recv_timeout(wait).unwrap(), json!({"event": "changed"}));
        assert_eq!(rx.recv_timeout(wait).unwrap(), json!({"event": "closed"}));
        app.join().unwrap();
        drop(browser);
        host.join().unwrap().unwrap();
    }

    #[test]
    fn it_knows_when_a_browser_started_it() {
        let args =
            |list: &[&str]| asked_for(&list.iter().map(|&a| a.to_owned()).collect::<Vec<_>>());
        assert!(args(&["chrome-extension://abc/"]));
        assert!(args(&[
            "/home/a/.mozilla/native-messaging-hosts/sh.cipi.passwords.json",
            "passwords@cipi.sh"
        ]));
        assert!(!args(&[]));
        assert!(!args(&["--autostarted"]));
        assert!(!args(&["/home/a/site.json"]));
    }
}
