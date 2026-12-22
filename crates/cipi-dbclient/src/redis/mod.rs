//! Redis and Valkey, on a small client of their protocol (RESP2).

mod commands;
mod keys;
mod transfer;
mod wire;

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;

pub use commands::{classify, complete, split_words, Risk};
pub use keys::{Edit, Entries, Entry, Found, KeyInfo, NewValue, Page, Scan};
pub use transfer::{export, import, Imported};
pub(crate) use wire::connect;
pub use wire::Reply;

use crate::client::Route;
use crate::conn::Server;
use crate::dial::Dialer;
use crate::error::DbError;
use crate::options::Options;
use wire::Redis;

/// How long one command may take when the options do not say: a connection
/// that died without a word must not hang forever.
const PATIENCE: Duration = Duration::from_secs(60);

type Slot = Arc<tokio::sync::Mutex<Option<Redis>>>;

/// A Redis server as the app uses it: one connection for each database and
/// each use, opened when needed.
pub struct RedisClient {
    route: Route,
    slots: Mutex<HashMap<(String, u32), Slot>>,
}

/// A database of the server, by its number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Keyspace {
    /// The number.
    pub index: u32,
    /// How many keys it holds.
    pub keys: u64,
}

/// A line of the console's answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Line {
    /// `nil`, `status`, `integer`, `string`, `error` or `empty`.
    pub kind: &'static str,
    /// Where it is in a list, e.g. `1) 2) `.
    pub place: String,
    /// The text.
    pub text: String,
}

impl RedisClient {
    /// A client for some options. Nothing connects yet.
    pub fn new(options: Options, dialer: Arc<dyn Dialer>) -> Self {
        Self {
            route: Route::new(options, dialer),
            slots: Mutex::default(),
        }
    }

    /// What it connects with.
    #[must_use]
    pub fn options(&self) -> &Options {
        &self.route.options
    }

    /// Runs `work` on the connection `name` of a database. One that turns out
    /// to be gone is opened again, once, when `again` says that is harmless. One
    /// that takes too long is dropped, so that its late answer is never taken
    /// for the next one's.
    async fn on<T, F, W>(
        &self,
        name: &str,
        database: u32,
        again: bool,
        work: W,
    ) -> Result<T, DbError>
    where
        W: Fn(Redis) -> F + Send,
        F: Future<Output = (Redis, Result<T, DbError>)> + Send,
    {
        let slot = Arc::clone(
            self.slots
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .entry((name.to_owned(), database))
                .or_default(),
        );
        let mut slot = slot.lock().await;
        let patience = self.route.options.statement_timeout.unwrap_or(PATIENCE);
        let mut fresh = slot.is_none();
        loop {
            let conn = match slot.take() {
                Some(conn) => conn,
                None => self.open(database).await?,
            };
            let (conn, result) = tokio::time::timeout(patience, work(conn))
                .await
                .map_err(|_| DbError::Timeout(patience))?;
            match result {
                Err(DbError::Lost(_)) if again && !fresh => fresh = true,
                Err(error) if error.is_lost() => return Err(error),
                result => {
                    *slot = Some(conn);
                    return result;
                }
            }
        }
    }

    async fn open(&self, database: u32) -> Result<Redis, DbError> {
        let mut options = self.route.options.clone();
        options.database = database.to_string();
        let options = &options;
        self.route
            .connect(|endpoint| async move { connect(options, &endpoint.addresses).await })
            .await
    }

    fn check_writes(&self) -> Result<(), DbError> {
        if self.route.options.read_only {
            Err(DbError::ReadOnly("this changes something".to_owned()))
        } else {
            Ok(())
        }
    }

    /// Who answers.
    pub async fn server(&self) -> Result<Server, DbError> {
        let database = self.route.options.database.parse().unwrap_or_default();
        self.on("browse", database, true, |mut conn| async move {
            let pong = conn.command(&["PING"]).await;
            let server = conn.server().clone();
            (conn, pong.map(|_| server))
        })
        .await
    }

    /// The databases: all of them when the server says how many it has, else
    /// those that hold something.
    pub async fn databases(&self) -> Result<Vec<Keyspace>, DbError> {
        let (count, info) = self
            .on("browse", 0, true, |mut conn| async move {
                let asked = [vec!["CONFIG", "GET", "databases"], vec!["INFO", "keyspace"]];
                let replies = conn.pipeline(&asked).await.map(|replies| {
                    let mut replies = replies.into_iter();
                    let count = replies.next().map(Reply::items).unwrap_or_default();
                    let count = count.get(1).map(Reply::int).unwrap_or_default();
                    (count, replies.next().map(|r| r.text()).unwrap_or_default())
                });
                (conn, replies)
            })
            .await?;
        let mut used: Vec<Keyspace> = info.lines().filter_map(keyspace).collect();
        let last = used.iter().map(|k| k.index + 1).max().unwrap_or_default();
        let count = u32::try_from(count).unwrap_or_default().max(last).max(1);
        for index in 0..count.min(256) {
            if !used.iter().any(|k| k.index == index) {
                used.push(Keyspace { index, keys: 0 });
            }
        }
        used.sort_by_key(|k| k.index);
        Ok(used)
    }

    /// What the server says about itself, section by section.
    pub async fn info(&self) -> Result<Vec<(String, Vec<(String, String)>)>, DbError> {
        let text = self
            .on("browse", 0, true, |mut conn| async move {
                let reply = conn.command(&["INFO"]).await;
                (conn, reply.map(|r| r.text()))
            })
            .await?;
        Ok(sections(&text))
    }

    /// Runs what was typed in the console.
    pub async fn console(&self, database: u32, words: &[String]) -> Result<Vec<Line>, DbError> {
        let risk = classify(words);
        match risk {
            Risk::Never => {
                return Err(DbError::Unsupported(
                    "This command keeps its connection busy for good. Run it in redis-cli."
                        .to_owned(),
                ))
            }
            Risk::Read => {}
            Risk::Write | Risk::Danger => self.check_writes()?,
        }
        let again = risk == Risk::Read;
        let reply = self
            .on("console", database, again, |mut conn| async move {
                let reply = conn.command(words).await;
                (conn, reply)
            })
            .await;
        let mut lines = Vec::new();
        match reply {
            Ok(reply) => print(&reply, String::new(), &mut lines),
            Err(DbError::Server(error)) => {
                print(&Reply::Error(error.message), String::new(), &mut lines);
            }
            Err(error) => return Err(error),
        }
        Ok(lines)
    }
}

/// `db0:keys=5,expires=1,avg_ttl=0`.
fn keyspace(line: &str) -> Option<Keyspace> {
    let (name, facts) = line.trim().split_once(':')?;
    let keys = facts.split(',').find_map(|f| f.strip_prefix("keys="))?;
    Some(Keyspace {
        index: name.strip_prefix("db")?.parse().ok()?,
        keys: keys.parse().ok()?,
    })
}

fn sections(info: &str) -> Vec<(String, Vec<(String, String)>)> {
    let mut out: Vec<(String, Vec<(String, String)>)> = Vec::new();
    for line in info.lines().map(str::trim) {
        if let Some(name) = line.strip_prefix("# ") {
            out.push((name.to_owned(), Vec::new()));
        } else if let (Some((name, value)), Some((_, facts))) =
            (line.split_once(':'), out.last_mut())
        {
            facts.push((name.to_owned(), value.to_owned()));
        }
    }
    out
}

/// Writes an answer as `redis-cli` does.
fn print(reply: &Reply, place: String, lines: &mut Vec<Line>) {
    let (kind, text) = match reply {
        Reply::Nil => ("nil", "(nil)".to_owned()),
        Reply::Status(text) => ("status", text.clone()),
        Reply::Int(n) => ("integer", n.to_string()),
        Reply::Error(text) => ("error", text.clone()),
        Reply::Bulk(bytes) => ("string", readable(bytes)),
        Reply::Array(items) if items.is_empty() => ("empty", "(empty)".to_owned()),
        Reply::Array(items) => {
            let width = items.len().to_string().len();
            for (i, item) in items.iter().enumerate() {
                let place = if i == 0 {
                    place.clone()
                } else {
                    " ".repeat(place.chars().count())
                };
                print(item, format!("{place}{:>width$}) ", i + 1), lines);
            }
            return;
        }
    };
    lines.push(Line { kind, place, text });
}

/// Text as it is; what is not text byte by byte, as `redis-cli` escapes it.
fn readable(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text)
            if !text
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\n' | '\t' | '\r')) =>
        {
            text.to_owned()
        }
        _ => bytes
            .iter()
            .map(|b| match b {
                b'\\' => "\\\\".to_owned(),
                0x20..=0x7e => char::from(*b).to_string(),
                b => format!("\\x{b:02x}"),
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_are_printed_like_the_tool_does() {
        let bulk = |s: &str| Reply::Bulk(s.as_bytes().to_vec());
        let reply = Reply::Array(vec![
            bulk("a"),
            Reply::Array(vec![Reply::Int(1), Reply::Nil]),
            Reply::Array(vec![]),
            Reply::Bulk(vec![0xff, b'a']),
        ]);
        let mut lines = Vec::new();
        print(&reply, String::new(), &mut lines);
        let text: Vec<_> = lines
            .iter()
            .map(|l| format!("{}{}", l.place, l.text))
            .collect();
        assert_eq!(
            text,
            ["1) a", "2) 1) 1", "   2) (nil)", "3) (empty)", "4) \\xffa"]
        );
    }

    #[test]
    fn info_is_cut_into_sections() {
        let info = "# Server\r\nredis_version:7.0\r\n\r\n# Keyspace\r\ndb0:keys=5,expires=1,avg_ttl=0\r\ndb3:keys=2\r\n";
        let found = sections(info);
        assert_eq!(found[0].1[0], ("redis_version".into(), "7.0".into()));
        let used: Vec<_> = info.lines().filter_map(keyspace).collect();
        assert_eq!(
            used,
            [
                Keyspace { index: 0, keys: 5 },
                Keyspace { index: 3, keys: 2 }
            ]
        );
    }
}
