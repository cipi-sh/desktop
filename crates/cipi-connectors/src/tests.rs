//! The accounts and the pool against a host that is not there, and, when a
//! PHP and the package are around, against the real one.
#![allow(clippy::unwrap_used, clippy::indexing_slicing)]

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use cipi_secrets::{MemoryStore, SecretStore};
use serde_json::{json, Value};

use crate::*;

/// What the fake host does with a request.
enum Reply {
    Result(Value),
    Error(&'static str, &'static str),
    /// A notice of PHP before the answer.
    Noise(Value),
    Dies(&'static str),
    Hangs,
}

type Script = dyn Fn(&str, &Value) -> Reply + Send + Sync;

#[derive(Default)]
struct Log {
    launched: usize,
    asked: Vec<(String, Value)>,
}

struct FakeWire {
    script: Arc<Script>,
    log: Arc<Mutex<Log>>,
    answers: VecDeque<Result<String, Broken>>,
}

impl Wire for FakeWire {
    fn send(&mut self, line: String) -> Result<(), Broken> {
        let request: Value = serde_json::from_str(&line).unwrap();
        let method = request["method"].as_str().unwrap().to_owned();
        let params = request["params"].clone();
        let id = request["id"].clone();
        let answer = |result: Value| Ok(json!({ "id": id, "result": result }).to_string());
        self.log
            .lock()
            .unwrap()
            .asked
            .push((method.clone(), params.clone()));
        match (self.script)(&method, &params) {
            Reply::Result(value) => self.answers.push_back(answer(value)),
            Reply::Error(kind, message) => self.answers.push_back(Ok(json!({
                "id": id, "error": { "message": message, "kind": kind }
            })
            .to_string())),
            Reply::Noise(value) => {
                self.answers.push_back(Ok("PHP Warning: hm\n".to_owned()));
                self.answers
                    .push_back(Ok(json!({ "id": 0, "result": 1 }).to_string()));
                self.answers.push_back(answer(value));
            }
            Reply::Dies(why) => self.answers.push_back(Err(Broken::Ended(why.to_owned()))),
            Reply::Hangs => self.answers.push_back(Err(Broken::TimedOut)),
        }
        Ok(())
    }

    fn receive(&mut self, _: Duration) -> Result<String, Broken> {
        self.answers.pop_front().unwrap()
    }
}

struct FakeLauncher {
    script: Arc<Script>,
    log: Arc<Mutex<Log>>,
}

impl Launcher for FakeLauncher {
    fn launch(&self) -> Result<Box<dyn Wire>, ConnectorsError> {
        self.log.lock().unwrap().launched += 1;
        Ok(Box::new(FakeWire {
            script: Arc::clone(&self.script),
            log: Arc::clone(&self.log),
            answers: VecDeque::new(),
        }))
    }
}

struct Bench {
    connectors: Connectors,
    secrets: Arc<MemoryStore>,
    log: Arc<Mutex<Log>>,
    _dir: tempfile::TempDir,
}

impl Bench {
    fn new(script: impl Fn(&str, &Value) -> Reply + Send + Sync + 'static) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let log = Arc::new(Mutex::new(Log::default()));
        let secrets = Arc::new(MemoryStore::default());
        let store: Arc<dyn SecretStore> = Arc::<MemoryStore>::clone(&secrets);
        let launcher = FakeLauncher {
            script: Arc::new(script),
            log: Arc::clone(&log),
        };
        let registry = Registry::new(dir.path().join("connectors.json"));
        Self {
            connectors: Connectors::new(Pool::new(Box::new(launcher)), registry, store),
            secrets,
            log,
            _dir: dir,
        }
    }

    fn asked(&self) -> Vec<String> {
        let log = self.log.lock().unwrap();
        log.asked.iter().map(|(m, _)| m.clone()).collect()
    }

    fn last(&self, method: &str) -> Value {
        let log = self.log.lock().unwrap();
        let found = log.asked.iter().rev().find(|(m, _)| m == method);
        found.unwrap().1.clone()
    }

    fn launched(&self) -> usize {
        self.log.lock().unwrap().launched
    }
}

fn catalog() -> Value {
    json!([{ "key": "dns", "label": "DNS", "fields": [
        { "name": "email", "type": "text", "secret": false },
        { "name": "token", "type": "password", "secret": true },
        { "name": "session", "type": "password", "secret": true },
    ] }])
}

/// A provider whose token is `right-token`.
fn provider(method: &str, params: &Value) -> Reply {
    match method {
        "catalog" => Reply::Noise(catalog()),
        "verify" if params["credentials"]["token"] == "right-token" => {
            Reply::Result(json!("ok · alex"))
        }
        "verify" => Reply::Error("connector", "Invalid token wrong-token"),
        _ => Reply::Result(json!({})),
    }
}

fn draft(id: Option<&str>, name: &str, token: &str) -> Draft {
    serde_json::from_value(json!({
        "id": id, "connector": "dns", "name": name,
        "values": { "email": "alex@example.com", "token": token },
    }))
    .unwrap()
}

fn list() -> Ask {
    serde_json::from_value(json!({ "method": "list", "section": "zones" })).unwrap()
}

fn run() -> Ask {
    serde_json::from_value(json!({
        "method": "run", "section": "zones", "action": "purge", "row": { "id": 7 },
        "input": { "all": true },
    }))
    .unwrap()
}

#[test]
fn an_account_is_kept_only_when_its_provider_accepts_it() {
    let b = Bench::new(provider);
    let refused = b
        .connectors
        .save(draft(None, "Acme", "wrong-token"), 5)
        .unwrap_err();
    assert_eq!(refused.code(), "provider");
    assert_eq!(refused.to_string(), "Invalid token •••");
    assert!(b.connectors.accounts().unwrap().is_empty());

    assert_eq!(
        b.connectors
            .save(draft(None, "  ", "right-token"), 5)
            .unwrap_err()
            .code(),
        "no_name"
    );
    let account = b
        .connectors
        .save(draft(None, " Acme ", "right-token"), 5)
        .unwrap();
    assert_eq!(
        (account.name.as_str(), account.status.as_str()),
        ("Acme", "ok · alex")
    );
    assert_eq!((account.healthy, account.checked_at), (true, Some(5)));
    let kept = b
        .secrets
        .get(CONNECTOR_SERVICE, &account.id)
        .unwrap()
        .unwrap();
    assert!(kept.contains("right-token") && !kept.contains('\n'));
}

#[test]
fn a_secret_left_empty_stays_and_is_never_given_back() {
    let b = Bench::new(provider);
    let id = b
        .connectors
        .save(draft(None, "Acme", "right-token"), 5)
        .unwrap()
        .id;
    let shown = b.connectors.values(&id).unwrap();
    assert_eq!(
        Value::Object(shown.values),
        json!({ "email": "alex@example.com" })
    );
    assert_eq!(shown.stored, ["token"]);

    let mut change = draft(Some(&id), "Acme 2", "");
    change
        .values
        .insert("email".to_owned(), "sam@example.com".into());
    change.connector = "other".to_owned();
    let account = b.connectors.save(change, 6).unwrap();
    assert_eq!(
        (account.id.as_str(), account.connector.as_str()),
        (id.as_str(), "dns")
    );
    let sent = b.last("verify");
    assert_eq!(
        sent["credentials"],
        json!({ "email": "sam@example.com", "token": "right-token" })
    );
    assert_eq!(b.connectors.accounts().unwrap().len(), 1);
}

#[test]
fn a_secret_can_be_forgotten() {
    let b = Bench::new(provider);
    let mut first = draft(None, "Acme", "right-token");
    first
        .values
        .insert("session".to_owned(), "old-session".into());
    let id = b.connectors.save(first, 5).unwrap().id;
    let mut change = draft(Some(&id), "Acme", "");
    change.values.insert("session".to_owned(), Value::Null);
    b.connectors.save(change, 6).unwrap();
    assert_eq!(b.connectors.values(&id).unwrap().stored, ["token"]);
    let kept = b.secrets.get(CONNECTOR_SERVICE, &id).unwrap().unwrap();
    assert!(!kept.contains("session"), "{kept}");
}

#[test]
fn an_account_goes_with_its_credentials() {
    let b = Bench::new(provider);
    let id = b
        .connectors
        .save(draft(None, "Acme", "right-token"), 5)
        .unwrap()
        .id;
    b.connectors.remove(&id).unwrap();
    assert_eq!(b.secrets.get(CONNECTOR_SERVICE, &id).unwrap(), None);
    assert_eq!(b.connectors.remove(&id).unwrap_err().code(), "no_account");
    assert_eq!(
        b.connectors.ask(&id, list()).unwrap_err().code(),
        "no_account"
    );
}

#[test]
fn a_check_says_when_credentials_stopped_working() {
    let b = Bench::new(provider);
    let id = b
        .connectors
        .save(draft(None, "Acme", "right-token"), 5)
        .unwrap()
        .id;
    b.secrets
        .set(CONNECTOR_SERVICE, &id, r#"{"token":"wrong-token"}"#)
        .unwrap();
    let account = b.connectors.verify(&id, 9).unwrap();
    assert_eq!((account.healthy, account.checked_at), (false, Some(9)));
    b.secrets.delete(CONNECTOR_SERVICE, &id).unwrap();
    assert!(b
        .connectors
        .verify(&id, 10)
        .unwrap()
        .status
        .contains("gone from this computer"));
    assert_eq!(
        b.connectors.ask(&id, list()).unwrap_err().code(),
        "no_credentials"
    );
    assert!(b.connectors.values(&id).unwrap().values.is_empty());
}

#[test]
fn a_check_that_did_not_happen_changes_nothing() {
    let b = Bench::new(|method, params| match method {
        "verify" if params["credentials"]["email"] == "slow" => Reply::Hangs,
        _ => provider(method, params),
    });
    let id = b
        .connectors
        .save(draft(None, "Acme", "right-token"), 5)
        .unwrap()
        .id;
    b.secrets
        .set(CONNECTOR_SERVICE, &id, r#"{"email":"slow"}"#)
        .unwrap();
    assert_eq!(b.connectors.verify(&id, 9).unwrap_err().code(), "timed_out");
    assert_eq!(b.connectors.accounts().unwrap()[0].checked_at, Some(5));
}

#[test]
fn hosts_learn_servers_and_accounts_when_they_change() {
    let b = Bench::new(provider);
    let id = b
        .connectors
        .save(draft(None, "Acme", "right-token"), 5)
        .unwrap()
        .id;
    let servers = || [("mozart".to_owned(), "203.0.113.10".to_owned())].into();
    b.connectors.set_servers(servers());
    b.connectors.ask(&id, list()).unwrap();
    b.connectors.set_servers(servers());
    b.connectors.ask(&id, list()).unwrap();
    assert_eq!(b.asked(), ["catalog", "verify", "context", "list", "list"]);
    let context = b.last("context");
    assert_eq!(context["servers"], json!({ "mozart": "203.0.113.10" }));
    assert_eq!(context["accounts"]["dns"][0]["token"], "right-token");
    let asked = b.last("list");
    assert_eq!(
        (&asked["connector"], &asked["section"]),
        (&json!("dns"), &json!("zones"))
    );

    b.connectors.ask(&id, run()).unwrap();
    b.connectors.ask(&id, list()).unwrap();
    assert_eq!(b.asked()[5..], ["context", "run", "context", "list"]);
    assert_eq!(b.last("run")["row"], json!({ "id": 7 }));
    assert_eq!(b.launched(), 1);
}

#[test]
fn a_host_that_ends_is_replaced_but_work_is_not_done_twice() {
    let dead = Arc::new(Mutex::new(true));
    let flag = Arc::clone(&dead);
    let b = Bench::new(move |method, params| match method {
        "list" if std::mem::take(&mut *flag.lock().unwrap()) => Reply::Dies("killed"),
        "run" => Reply::Dies("killed"),
        _ => provider(method, params),
    });
    let id = b
        .connectors
        .save(draft(None, "Acme", "right-token"), 5)
        .unwrap()
        .id;
    b.connectors.ask(&id, list()).unwrap();
    assert_eq!(b.launched(), 2);
    assert_eq!(
        b.connectors.ask(&id, run()).unwrap_err().code(),
        "interrupted"
    );
    assert_eq!(b.asked().iter().filter(|m| *m == "run").count(), 1);
}

#[test]
fn a_host_that_was_gone_before_the_work_is_replaced() {
    let dead = Arc::new(Mutex::new(false));
    let flag = Arc::clone(&dead);
    let b = Bench::new(move |method, params| match method {
        "context" if std::mem::take(&mut *flag.lock().unwrap()) => Reply::Dies("killed"),
        _ => provider(method, params),
    });
    let id = b
        .connectors
        .save(draft(None, "Acme", "right-token"), 5)
        .unwrap()
        .id;
    *dead.lock().unwrap() = true;
    b.connectors.ask(&id, run()).unwrap();
    assert_eq!(b.asked().iter().filter(|m| *m == "run").count(), 1);
}

#[test]
fn a_host_that_never_works_is_given_up_with_what_it_said() {
    let b = Bench::new(|_, _| Reply::Dies("PHP Fatal error"));
    let error = b.connectors.catalog().unwrap_err();
    assert_eq!(error.code(), "stopped");
    assert!(error.to_string().contains("PHP Fatal error"));
    assert_eq!(b.launched(), 2);
}

#[test]
fn idle_hosts_stop_and_start_again() {
    let b = Bench::new(provider);
    b.connectors.catalog().unwrap();
    assert_eq!(b.connectors.reap(Duration::from_secs(60)), 1);
    assert_eq!(b.connectors.reap(Duration::ZERO), 0);
    b.connectors.sections("dns").unwrap();
    assert_eq!(b.launched(), 2);
}

#[test]
fn debug_shows_no_values() {
    assert!(!format!("{:?}", draft(None, "Acme", "right-token")).contains("right-token"));
}

/// Answers like Hackly, a scanner its users host themselves: the one whose
/// address can be this computer.
fn hackly() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut head = Vec::new();
            for line in BufReader::new(stream.try_clone().unwrap()).lines() {
                let line = line.unwrap();
                if line.is_empty() {
                    break;
                }
                head.push(line);
            }
            let allowed = head
                .iter()
                .any(|l| l.eq_ignore_ascii_case("authorization: bearer right-token"));
            let path = head[0].split(' ').nth(1).unwrap();
            let (status, body) = match path.split('?').next().unwrap() {
                _ if !allowed => ("401 Unauthorized", json!({ "message": "Unauthenticated." })),
                "/api/v1/me" => ("200 OK", json!({ "data": { "email": "alex@example.com" } })),
                "/api/v1/targets" => (
                    "200 OK",
                    json!({ "data": [
                    { "id": 9_007_199_254_740_993_u64, "domain": "shop.example.com", "created_at": "2026-01-02T03:04:05Z" },
                ] }),
                ),
                _ => ("200 OK", json!({ "data": {} })),
            };
            let body = body.to_string();
            let _ = write!(
                stream,
                "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
        }
    });
    url
}

/// The real package, when `CIPI_CONNECTORS_DIR` says where it is with its
/// dependencies, as `scripts/connectors.mjs` prepares it, and there is a `php`
/// in the path.
fn real() -> Option<(Connectors, Registry, Arc<MemoryStore>, tempfile::TempDir)> {
    let package = PathBuf::from(std::env::var_os("CIPI_CONNECTORS_DIR")?);
    let dir = tempfile::tempdir().unwrap();
    let launcher = PhpLauncher {
        package,
        php: Box::new(|| {
            Some(Php {
                binary: PathBuf::from("php"),
                version: String::new(),
                built_in: false,
            })
        }),
        authorities: Vec::new(),
    };
    let secrets = Arc::new(MemoryStore::default());
    let store: Arc<dyn SecretStore> = Arc::<MemoryStore>::clone(&secrets);
    let registry = Registry::new(dir.path().join("connectors.json"));
    let c = Connectors::new(Pool::new(Box::new(launcher)), registry.clone(), store);
    Some((c, registry, secrets, dir))
}

fn ask(c: &Connectors, id: &str, ask: Value) -> Result<Value, ConnectorsError> {
    c.ask(id, serde_json::from_value(ask).unwrap())
}

#[test]
fn the_real_package_describes_itself() {
    let Some((c, registry, secrets, _dir)) = real() else {
        return;
    };
    c.set_servers([("mozart".to_owned(), "203.0.113.10".to_owned())].into());
    let catalog = c.catalog().unwrap();
    assert_eq!(catalog.len(), 29);
    for entry in catalog.iter() {
        let key = entry["key"].as_str().unwrap();
        for section in c.sections(key).unwrap().as_array().unwrap() {
            assert!(section["key"].is_string(), "{key}");
        }
    }

    let id = "00000000000000aa";
    let account = json!({ "id": id, "connector": "cloudflare", "name": "DNS" });
    registry
        .put(&serde_json::from_value(account).unwrap())
        .unwrap();
    secrets
        .set(CONNECTOR_SERVICE, id, r#"{"token":"none"}"#)
        .unwrap();
    let row = json!({ "id": "1", "type": "A", "name": "www", "content": "203.0.113.10", "proxied": true });
    let place = json!({
        "method": "defaults", "section": "records", "action": "edit", "row": row.to_string(),
    });
    let edit = ask(&c, id, place).unwrap();
    assert_eq!(
        (&edit["content"], &edit["proxied"]),
        (&json!("mozart"), &json!(true))
    );
    let place = json!({
        "method": "options", "section": "records", "action": "create", "toolbar": true,
        "field": "content", "context": { "zone": "z" },
    });
    assert_eq!(
        ask(&c, id, place).unwrap(),
        json!([{ "value": "mozart", "label": "mozart · 203.0.113.10" }])
    );
}

#[test]
fn the_real_package_works_with_a_provider() {
    let Some((c, _registry, _secrets, _dir)) = real() else {
        return;
    };
    let url = hackly();
    let draft = |token: &str| -> Draft {
        serde_json::from_value(json!({
            "connector": "hackly", "name": "Scanner", "values": { "url": url, "token": token },
        }))
        .unwrap()
    };
    let refused = c.save(draft("wrong-token"), 1).unwrap_err();
    assert_eq!(refused.code(), "provider", "{refused}");
    let id = c.save(draft("right-token"), 1).unwrap();
    assert_eq!(id.status, "ok · alex@example.com");
    let id = id.id;

    let list = json!({ "method": "list", "section": "targets" });
    let target = ask(&c, &id, list).unwrap()["rows"][0].clone();
    assert_eq!(target["cells"]["domain"]["text"], "shop.example.com");
    assert_eq!(
        target["cells"]["created_at"]["title"],
        "2026-01-02T03:04:05Z"
    );
    assert!(target["row"].as_str().unwrap().contains("9007199254740993"));

    let info = ask(&c, &id, json!({ "method": "list", "section": "overview" })).unwrap();
    assert!(info["info"][0]["title"].is_string(), "{info}");
    let open = json!({
        "method": "run", "section": "targets", "action": "findings", "row": target["row"],
    });
    let opened = ask(&c, &id, open).unwrap();
    assert_eq!(opened["opens"], "target-findings");
    assert_eq!(opened["scope"]["target_id"], "9007199254740993");
    let gone = json!({ "method": "list", "section": "nothing" });
    assert_eq!(ask(&c, &id, gone).unwrap_err().code(), "refused");
}
