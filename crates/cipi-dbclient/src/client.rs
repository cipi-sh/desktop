use std::collections::HashMap;
use std::future::Future;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use serde::Serialize;
use tokio::sync::{watch, OwnedMutexGuard};

use crate::conn::{Cancel, Connection, Done, Flow, Server, Sink, Transaction};
use crate::dial::{reach, Dialer, Endpoint};
use crate::error::{DbError, Stage};
use crate::options::{Engine, Options};
use crate::sql::classify::{classify, refusal};
use crate::sql::dialect::Dialect;
use crate::value::{Column, Row, Value};
use crate::{mysql, postgres, sqlite};

/// The way to a server, opened once and shared by every connection to it.
pub(crate) struct Route {
    pub(crate) options: Options,
    dialer: Arc<dyn Dialer>,
    endpoint: tokio::sync::Mutex<Option<Arc<Endpoint>>>,
}

impl Route {
    pub(crate) fn new(options: Options, dialer: Arc<dyn Dialer>) -> Self {
        Self {
            options,
            dialer,
            endpoint: tokio::sync::Mutex::new(None),
        }
    }

    /// The addresses to connect to, and whether they were known already.
    async fn addresses(&self) -> Result<(Arc<Endpoint>, bool), DbError> {
        let mut slot = self.endpoint.lock().await;
        if let Some(endpoint) = slot.as_ref() {
            return Ok((Arc::clone(endpoint), true));
        }
        let endpoint = Arc::new(
            self.dialer
                .endpoint(&self.options.host, self.options.port)
                .await?,
        );
        *slot = Some(Arc::clone(&endpoint));
        Ok((endpoint, false))
    }

    /// Connects with `connect`, finding the way again when the known one is
    /// dead, as an SSH tunnel is after the computer slept.
    pub(crate) async fn connect<T, F>(
        &self,
        connect: impl Fn(Arc<Endpoint>) -> F + Send,
    ) -> Result<T, DbError>
    where
        F: Future<Output = Result<T, DbError>> + Send,
    {
        let attempt = |endpoint: Arc<Endpoint>| {
            let made = connect(Arc::clone(&endpoint));
            async move { made.await.map_err(|e| endpoint.explain(e)) }
        };
        let (endpoint, known) = self.addresses().await?;
        match attempt(endpoint).await {
            Err(
                DbError::Connect {
                    stage: Stage::Find | Stage::Reach | Stage::Encrypt,
                    ..
                }
                | DbError::Lost(_),
            ) if known => {
                *self.endpoint.lock().await = None;
                attempt(self.addresses().await?.0).await
            }
            result => result,
        }
    }
}

/// Opens one connection to an SQL engine.
async fn open(options: &Options, addresses: &[SocketAddr]) -> Result<Box<dyn Connection>, DbError> {
    Ok(match options.engine {
        Engine::Mysql | Engine::Mariadb => Box::new(mysql::connect(options, addresses).await?),
        Engine::Postgres => Box::new(postgres::connect(options, addresses).await?),
        Engine::Sqlite => Box::new(sqlite::connect(options).await?),
        Engine::Redis => return Err(DbError::Unsupported("Redis does not speak SQL.".to_owned())),
    })
}

/// An SQL database as the app uses it: as many connections as there are things
/// going on, each in a lane of its own, opened when needed.
///
/// A lane is named after what uses it. An SQL tab keeps its own, so its
/// transaction and temporary tables stay with it, and a long export does not
/// hold up browsing.
pub struct Client {
    route: Arc<Route>,
    dialect: Dialect,
    lanes: Mutex<HashMap<(String, String), Arc<Shared>>>,
}

/// What a lane is made of.
struct Shared {
    conn: Arc<tokio::sync::Mutex<Option<Box<dyn Connection>>>>,
    stop: watch::Sender<bool>,
    running: Mutex<Option<Arc<dyn Cancel>>>,
}

fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Client {
    /// A client for some options. Nothing connects yet.
    pub fn new(options: Options, dialer: Arc<dyn Dialer>) -> Result<Self, DbError> {
        let dialect = options
            .engine
            .dialect()
            .ok_or_else(|| DbError::Unsupported("Redis does not speak SQL.".to_owned()))?;
        Ok(Self {
            route: Arc::new(Route::new(options, dialer)),
            dialect,
            lanes: Mutex::default(),
        })
    }

    /// How its engine writes SQL.
    #[must_use]
    pub fn dialect(&self) -> Dialect {
        self.dialect
    }

    /// What it connects with.
    #[must_use]
    pub fn options(&self) -> &Options {
        &self.route.options
    }

    /// The lane `name` on a database (empty for the one in the options), once
    /// it is free, connected if it was not.
    pub async fn lane(&self, name: &str, database: &str) -> Result<Lane, DbError> {
        let shared = Arc::clone(
            locked(&self.lanes)
                .entry((name.to_owned(), database.to_owned()))
                .or_insert_with(|| {
                    Arc::new(Shared {
                        conn: Arc::default(),
                        stop: watch::Sender::new(false),
                        running: Mutex::default(),
                    })
                }),
        );
        let conn = Arc::clone(&shared.conn).lock_owned().await;
        shared.stop.send_replace(false);
        let mut options = self.route.options.clone();
        if !database.is_empty() && options.engine != Engine::Sqlite {
            database.clone_into(&mut options.database);
        }
        let mut lane = Lane {
            server: Server {
                engine: options.engine,
                version: String::new(),
                user: String::new(),
                database: options.database.clone(),
                encrypted: false,
            },
            options,
            route: Arc::clone(&self.route),
            dialect: self.dialect,
            shared,
            conn,
        };
        lane.ensure().await?;
        Ok(lane)
    }

    /// Stops what a lane is doing, on the server too.
    pub async fn cancel(&self, name: &str) -> Result<(), DbError> {
        let lanes: Vec<_> = locked(&self.lanes)
            .iter()
            .filter(|((lane, _), _)| lane == name)
            .map(|(_, shared)| Arc::clone(shared))
            .collect();
        for shared in lanes {
            shared.stop.send_replace(true);
            let running = locked(&shared.running).clone();
            if let Some(running) = running {
                running.cancel().await?;
            }
        }
        Ok(())
    }

    /// Closes a lane, e.g. when its tab closes. An open transaction is rolled
    /// back by the server.
    pub async fn close(&self, name: &str) {
        let _ = self.cancel(name).await;
        locked(&self.lanes).retain(|(lane, _), _| lane != name);
    }
}

/// A lane in use. It is a [`Connection`] that refuses to write when it must
/// not, stops when told to, watches the time, and connects again when an idle
/// connection turns out to be gone.
pub struct Lane {
    server: Server,
    options: Options,
    route: Arc<Route>,
    dialect: Dialect,
    shared: Arc<Shared>,
    conn: OwnedMutexGuard<Option<Box<dyn Connection>>>,
}

impl Lane {
    /// How its engine writes SQL.
    #[must_use]
    pub fn dialect(&self) -> Dialect {
        self.dialect
    }

    /// Whether it was told to stop.
    #[must_use]
    pub fn is_stopped(&self) -> bool {
        *self.shared.stop.borrow()
    }

    async fn ensure(&mut self) -> Result<(), DbError> {
        if self.conn.is_none() {
            let mut stopped = self.shared.stop.subscribe();
            let options = self.options.clone();
            let route = Arc::clone(&self.route);
            let connecting = async {
                if options.engine == Engine::Sqlite {
                    return open(&options, &[]).await;
                }
                route
                    .connect(|endpoint| {
                        let options = &options;
                        async move { open(options, &endpoint.addresses).await }
                    })
                    .await
            };
            let conn = tokio::select! {
                conn = connecting => conn?,
                _ = stopped.wait_for(|stop| *stop) => return Err(DbError::Cancelled),
            };
            *self.conn = Some(conn);
        }
        if let Some(conn) = self.conn.as_ref() {
            self.server = conn.server().clone();
        }
        Ok(())
    }
}

/// Notes whether anything reached the reader, after which a statement must not
/// quietly run again.
struct Watched<'a> {
    inner: &'a mut dyn Sink,
    touched: bool,
}

#[async_trait]
impl Sink for Watched<'_> {
    async fn columns(&mut self, columns: &[Column]) -> Result<(), DbError> {
        self.touched = true;
        self.inner.columns(columns).await
    }

    async fn rows(&mut self, rows: Vec<Row>) -> Result<Flow, DbError> {
        self.inner.rows(rows).await
    }
}

/// Cancels a statement when its time is up.
struct Alarm {
    rang: Arc<AtomicBool>,
    task: tokio::task::JoinHandle<()>,
}

impl Alarm {
    fn set(after: Duration, cancel: Arc<dyn Cancel>) -> Self {
        let rang = Arc::new(AtomicBool::new(false));
        let bell = Arc::clone(&rang);
        let task = tokio::spawn(async move {
            tokio::time::sleep(after).await;
            bell.store(true, Ordering::Release);
            let _ = cancel.cancel().await;
        });
        Self { rang, task }
    }

    fn rang(&self) -> bool {
        self.rang.load(Ordering::Acquire)
    }
}

impl Drop for Alarm {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[async_trait]
impl Connection for Lane {
    fn server(&self) -> &Server {
        &self.server
    }

    fn canceller(&self) -> Arc<dyn Cancel> {
        match self.conn.as_ref() {
            Some(conn) => conn.canceller(),
            None => Arc::new(Nothing),
        }
    }

    fn transaction(&self) -> Transaction {
        self.conn
            .as_ref()
            .map_or(Transaction::None, |conn| conn.transaction())
    }

    /// A statement that finds an idle connection gone runs again on a new one.
    /// One that writes does so only if the user says so: it may have run.
    async fn run(
        &mut self,
        sql: &[u8],
        params: &[Value],
        sink: &mut dyn Sink,
    ) -> Result<Done, DbError> {
        let text = String::from_utf8_lossy(sql);
        if self.options.read_only {
            if let Some(why) = refusal(self.dialect, &text) {
                return Err(DbError::ReadOnly(why));
            }
        }
        let in_transaction = self.transaction() != Transaction::None;
        let mut sink = Watched {
            inner: sink,
            touched: false,
        };
        let result = self.attempt(sql, params, &mut sink).await;
        if in_transaction || sink.touched || !matches!(result, Err(DbError::Lost(_))) {
            return result;
        }
        self.ensure().await?;
        if classify(self.dialect, &text).writes() {
            return Err(DbError::Lost(
                "it is open again, but this statement may have run. Check before you run it once more".to_owned(),
            ));
        }
        self.attempt(sql, params, &mut sink).await
    }

    async fn copy_start(&mut self, sql: &[u8]) -> Result<(), DbError> {
        if self.options.read_only {
            return Err(DbError::ReadOnly("COPY can change something".to_owned()));
        }
        self.inner()?.copy_start(sql).await
    }

    async fn copy_data(&mut self, data: Vec<u8>) -> Result<(), DbError> {
        self.inner()?.copy_data(data).await
    }

    async fn copy_end(&mut self) -> Result<Done, DbError> {
        self.inner()?.copy_end().await
    }
}

impl Lane {
    async fn attempt(
        &mut self,
        sql: &[u8],
        params: &[Value],
        sink: &mut dyn Sink,
    ) -> Result<Done, DbError> {
        if self.is_stopped() {
            return Err(DbError::Cancelled);
        }
        let limit = self.options.statement_timeout;
        let conn = self.inner()?;
        let cancel = conn.canceller();
        let alarm = limit.map(|after| Alarm::set(after, Arc::clone(&cancel)));
        *locked(&self.shared.running) = Some(cancel);
        let result = self.inner()?.run(sql, params, sink).await;
        *locked(&self.shared.running) = None;
        let result = match (result, alarm, limit) {
            (Err(DbError::Cancelled), Some(alarm), Some(after)) if alarm.rang() => {
                Err(DbError::Timeout(after))
            }
            (result, _, _) => result,
        };
        if result.as_ref().is_err_and(DbError::is_lost) {
            *self.conn = None;
        }
        result
    }

    fn inner(&mut self) -> Result<&mut Box<dyn Connection>, DbError> {
        self.conn
            .as_mut()
            .ok_or_else(|| DbError::Lost("connect again to go on".to_owned()))
    }
}

struct Nothing;

#[async_trait]
impl Cancel for Nothing {
    async fn cancel(&self) -> Result<(), DbError> {
        Ok(())
    }
}

/// One step of a connection test.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Step {
    /// Which.
    pub stage: Stage,
    /// Whether it went well.
    pub ok: bool,
    /// What was found, e.g. the address or the server's version.
    pub detail: String,
}

/// What a connection test found, step by step.
#[derive(Debug, Clone, Serialize)]
pub struct Report {
    /// The steps up to the first that failed.
    pub steps: Vec<Step>,
    /// Who answered, when every step went well.
    pub server: Option<Server>,
    /// What to try, when one failed.
    pub advice: Option<String>,
    /// The code of what the user has to settle with the SSH server on the way,
    /// when that is what failed: see [`DbError::ssh_code`].
    pub ssh_code: Option<String>,
    /// How long all of it took, in milliseconds.
    pub took_ms: u64,
}

/// Tries a connection one step at a time, so that whoever reads the result
/// knows how far it got.
pub async fn test(options: &Options, dialer: &dyn Dialer, through_ssh: bool) -> Report {
    let started = Instant::now();
    let mut steps = Vec::new();
    let outcome = probe(options, dialer, through_ssh, &mut steps).await;
    let (server, advice, ssh_code) = match outcome {
        Ok(server) => (Some(server), None, None),
        Err(error) => {
            let stage = match &error {
                DbError::Connect { stage, .. } => *stage,
                _ => Stage::SignIn,
            };
            for passed in [Stage::Encrypt, Stage::SignIn] {
                let known = steps.iter().any(|s: &Step| s.stage >= passed);
                if passed < stage && !known && options.engine != Engine::Sqlite {
                    steps.push(step(passed, ""));
                }
            }
            steps.push(Step {
                stage,
                ok: false,
                detail: error.to_string(),
            });
            let advice = error.advice(through_ssh).map(str::to_owned);
            (None, advice, error.ssh_code().map(str::to_owned))
        }
    };
    Report {
        steps,
        server,
        advice,
        ssh_code,
        took_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
    }
}

fn step(stage: Stage, detail: impl Into<String>) -> Step {
    Step {
        stage,
        ok: true,
        detail: detail.into(),
    }
}

async fn probe(
    options: &Options,
    dialer: &dyn Dialer,
    through_ssh: bool,
    steps: &mut Vec<Step>,
) -> Result<Server, DbError> {
    if options.engine == Engine::Sqlite {
        let conn = sqlite::connect(options).await?;
        steps.push(step(Stage::Reach, options.path.display().to_string()));
        return Ok(conn.server().clone());
    }
    let endpoint = dialer.endpoint(&options.host, options.port).await?;
    let address = endpoint.addresses.first();
    steps.push(step(
        Stage::Find,
        match address {
            Some(_) if through_ssh => "SSH tunnel open".to_owned(),
            Some(address) => address.ip().to_string(),
            None => String::new(),
        },
    ));
    let shown_as = format!("{}:{}", options.host, options.port);
    if !through_ssh {
        drop(reach(&endpoint.addresses, &shown_as, options.connect_timeout).await?);
        steps.push(step(Stage::Reach, shown_as.clone()));
    }
    let opened = if options.engine == Engine::Redis {
        crate::redis::connect(options, &endpoint.addresses)
            .await
            .map(|redis| redis.server().clone())
    } else {
        open(options, &endpoint.addresses)
            .await
            .map(|conn| conn.server().clone())
    }
    .map_err(|e| endpoint.explain(e));
    let stopped_on_the_way = matches!(
        &opened,
        Err(DbError::Connect {
            stage: Stage::Find | Stage::Reach,
            ..
        })
    );
    if through_ssh && !stopped_on_the_way {
        steps.push(step(Stage::Reach, shown_as));
    }
    let server = opened?;
    steps.push(step(
        Stage::Encrypt,
        if server.encrypted {
            "Encrypted with TLS"
        } else if through_ssh {
            "Encrypted by SSH"
        } else {
            "Not encrypted"
        },
    ));
    steps.push(step(Stage::SignIn, server.user.clone()));
    steps.push(step(Stage::Database, server.database.clone()));
    Ok(server)
}
