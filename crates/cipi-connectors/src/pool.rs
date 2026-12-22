use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::ConnectorsError;
use crate::wire::{Broken, Launcher, Wire};

/// How many hosts run at once. One provider that is slow must not hold up the
/// others; more than a few would only cost memory.
const MOST: usize = 3;

/// What the hosts need to know besides the request: the servers and the
/// accounts.
pub(crate) trait Context {
    /// Another number each time it changed, never 0.
    fn revision(&self) -> u64;

    /// It, read from the secret store: only when a host does not know it.
    fn params(&self) -> Value;
}

struct Host {
    wire: Box<dyn Wire>,
    /// The revision of the context it was given, 0 for none.
    context: u64,
    used: Instant,
}

#[derive(Default)]
struct State {
    idle: Vec<Host>,
    /// Hosts that run, idle or not.
    running: usize,
    sequence: u64,
}

/// The hosts that run: started when there is work, reused, and stopped after a
/// while without any.
pub struct Pool {
    launcher: Box<dyn Launcher>,
    state: Mutex<State>,
    freed: Condvar,
}

#[derive(Deserialize)]
struct Answer {
    id: Option<u64>,
    #[serde(default)]
    result: Value,
    error: Option<Refusal>,
}

#[derive(Deserialize)]
struct Refusal {
    message: String,
    #[serde(default)]
    kind: String,
}

impl From<Refusal> for ConnectorsError {
    fn from(refusal: Refusal) -> Self {
        match refusal.kind.as_str() {
            "connector" => Self::Provider(refusal.message),
            "request" => Self::Refused(refusal.message),
            _ => Self::Unexpected(refusal.message),
        }
    }
}

enum Failed {
    /// The host is fine, it just said no.
    Said(ConnectorsError),
    /// The host is of no use any more.
    Broken(Broken),
}

/// How long a method may take.
fn patience(method: &str) -> Duration {
    Duration::from_secs(match method {
        "catalog" | "context" | "sections" | "defaults" => 30,
        "verify" => 60,
        "list" | "options" => 90,
        _ => 180,
    })
}

/// Whether asking twice does no harm.
fn repeatable(method: &str) -> bool {
    method != "run"
}

impl Pool {
    /// Hosts started by `launcher`.
    #[must_use]
    pub fn new(launcher: Box<dyn Launcher>) -> Self {
        Self {
            launcher,
            state: Mutex::default(),
            freed: Condvar::new(),
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Stops the hosts that had nothing to do for `idle`. Says how many run
    /// still.
    pub fn reap(&self, idle: Duration) -> usize {
        let mut state = self.state();
        let before = state.idle.len();
        let old: Vec<Host> = {
            let (keep, old) = std::mem::take(&mut state.idle)
                .into_iter()
                .partition(|h| h.used.elapsed() < idle);
            state.idle = keep;
            old
        };
        let gone = before.saturating_sub(state.idle.len());
        state.running = state.running.saturating_sub(gone);
        let left = state.running;
        drop(state);
        drop(old);
        left
    }

    /// Asks a host, waiting for one when all are busy. A host that ends is
    /// replaced once, unless the work may not be done twice.
    pub(crate) fn call(
        &self,
        method: &str,
        params: &Value,
        context: &dyn Context,
    ) -> Result<Value, ConnectorsError> {
        let mut said = String::new();
        for _ in 0..2 {
            let mut host = self.take()?;
            match self.work(&mut host, method, params, context) {
                Ok(value) => {
                    self.give_back(host);
                    return Ok(value);
                }
                Err((_, Failed::Said(error))) => {
                    self.give_back(host);
                    return Err(error);
                }
                Err((_, Failed::Broken(Broken::TimedOut))) => {
                    self.lose(host);
                    return Err(ConnectorsError::TimedOut);
                }
                Err((asked, Failed::Broken(Broken::Ended(why)))) => {
                    self.lose(host);
                    if asked && !repeatable(method) {
                        return Err(ConnectorsError::Interrupted);
                    }
                    said = why;
                }
            }
        }
        Err(ConnectorsError::Stopped(said))
    }

    /// One request, after the context when the host does not know it. What
    /// may not be done twice always comes after one, which proves that the
    /// host is alive. The flag of an error says whether the request was sent.
    fn work(
        &self,
        host: &mut Host,
        method: &str,
        params: &Value,
        context: &dyn Context,
    ) -> Result<Value, (bool, Failed)> {
        if !matches!(method, "catalog" | "verify") {
            let now = context.revision();
            if host.context != now || !repeatable(method) {
                self.ask(host, "context", &context.params())
                    .map_err(|e| (false, e))?;
                host.context = now;
            }
        }
        self.ask(host, method, params).map_err(|e| (true, e))
    }

    fn ask(&self, host: &mut Host, method: &str, params: &Value) -> Result<Value, Failed> {
        let id = {
            let mut state = self.state();
            state.sequence += 1;
            state.sequence
        };
        let line = json!({ "id": id, "method": method, "params": params }).to_string();
        host.wire.send(line).map_err(Failed::Broken)?;
        let until = Instant::now() + patience(method);
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let line = host.wire.receive(left).map_err(Failed::Broken)?;
            // PHP may print a notice of its own among the answers.
            let Ok(answer) = serde_json::from_str::<Answer>(&line) else {
                continue;
            };
            if answer.id == Some(id) {
                return match answer.error {
                    Some(refusal) => Err(Failed::Said(refusal.into())),
                    None => Ok(answer.result),
                };
            }
        }
    }

    fn take(&self) -> Result<Host, ConnectorsError> {
        let mut state = self.state();
        loop {
            if let Some(host) = state.idle.pop() {
                return Ok(host);
            }
            if state.running < MOST {
                state.running += 1;
                break;
            }
            state = self
                .freed
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
        drop(state);
        match self.launcher.launch() {
            Ok(wire) => Ok(Host {
                wire,
                context: 0,
                used: Instant::now(),
            }),
            Err(error) => {
                self.forget();
                Err(error)
            }
        }
    }

    fn give_back(&self, mut host: Host) {
        host.used = Instant::now();
        self.state().idle.push(host);
        self.freed.notify_one();
    }

    fn lose(&self, host: Host) {
        drop(host);
        self.forget();
    }

    fn forget(&self) {
        let mut state = self.state();
        state.running = state.running.saturating_sub(1);
        drop(state);
        self.freed.notify_one();
    }
}
