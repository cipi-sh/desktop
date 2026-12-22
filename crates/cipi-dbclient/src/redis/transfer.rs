use std::path::Path;

use base64::prelude::{Engine as _, BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use super::wire::{Redis, Reply};
use super::RedisClient;
use crate::error::DbError;
use crate::transfer::{Output, Reporter};

/// A key in a file: one JSON object a line. `dump` is what `DUMP` gave, which
/// `RESTORE` takes back whatever the type; `value` is there to be read.
#[derive(Debug, Serialize, Deserialize)]
struct Saved {
    key: String,
    /// Whether `key` is base64, because it is not text.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    binary: bool,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ttl_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "serde_json::Value::is_null")]
    value: serde_json::Value,
    dump: String,
}

/// What an import of keys did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Imported {
    /// Keys written.
    pub keys: u64,
    /// Keys left alone, because they were there already.
    pub kept: u64,
}

/// How many keys go over at a time.
const LOT: usize = 200;

/// The text of a value, to look at; nothing for what is long or binary.
async fn readable(conn: &mut Redis, name: &[u8], kind: &str) -> Result<serde_json::Value, DbError> {
    let ask: Vec<&[u8]> = match kind {
        "string" => vec![b"GET", name],
        "hash" => vec![b"HGETALL", name],
        "list" => vec![b"LRANGE", name, b"0", b"-1"],
        "set" => vec![b"SMEMBERS", name],
        "zset" => vec![b"ZRANGE", name, b"0", b"-1", b"WITHSCORES"],
        _ => return Ok(serde_json::Value::Null),
    };
    let text = |reply: Reply| String::from_utf8(reply.bytes()).ok();
    let reply = match conn.command(&ask).await {
        Ok(Reply::Array(items)) => items,
        Ok(reply) => return Ok(text(reply).into()),
        Err(DbError::Server(_)) => return Ok(serde_json::Value::Null),
        Err(error) => return Err(error),
    };
    let items: Option<Vec<String>> = reply.into_iter().map(text).collect();
    let Some(items) = items else {
        return Ok(serde_json::Value::Null);
    };
    if matches!(kind, "hash" | "zset") {
        let mut items = items.into_iter();
        let pairs = std::iter::from_fn(|| Some((items.next()?, items.next()?.into())));
        return Ok(serde_json::Value::Object(pairs.collect()));
    }
    Ok(items.into())
}

/// Writes the keys that match to a file, one JSON object a line.
pub async fn export(
    client: &RedisClient,
    database: u32,
    pattern: &str,
    path: &Path,
    reporter: &mut Reporter,
    stop: &watch::Receiver<bool>,
) -> Result<u64, DbError> {
    let mut conn = client.open(database).await?;
    let mut out = Output::create(path).await?;
    let pattern = if pattern.is_empty() { "*" } else { pattern };
    let mut cursor = "0".to_owned();
    let mut done = 0;
    loop {
        if *stop.borrow() {
            return Err(DbError::Cancelled);
        }
        let reply = conn
            .command(&["SCAN", &cursor, "MATCH", pattern, "COUNT", "500"])
            .await?;
        let mut parts = reply.items().into_iter();
        cursor = parts.next().map(|c| c.text()).unwrap_or_default();
        for name in parts.next().map(Reply::items).unwrap_or_default() {
            let name = name.bytes();
            if let Some(saved) = save(&mut conn, name).await? {
                let mut line =
                    serde_json::to_vec(&saved).map_err(|e| DbError::Invalid(e.to_string()))?;
                line.push(b'\n');
                out.write(&line).await?;
                done += 1;
                reporter.add(1);
            }
        }
        if cursor == "0" {
            break;
        }
    }
    out.finish().await?;
    Ok(done)
}

async fn save(conn: &mut Redis, name: Vec<u8>) -> Result<Option<Saved>, DbError> {
    let ask: [Vec<&[u8]>; 3] = [
        vec![b"TYPE", &name],
        vec![b"PTTL", &name],
        vec![b"DUMP", &name],
    ];
    let mut replies = conn.pipeline(&ask).await?.into_iter();
    let kind = replies.next().map(|r| r.text()).unwrap_or_default();
    let ttl = replies.next().map(|r| r.int()).filter(|ttl| *ttl >= 0);
    let dump = match replies.next() {
        Some(Reply::Bulk(dump)) => dump,
        // It expired on the way here.
        Some(Reply::Nil) | None => return Ok(None),
        Some(other) => {
            return Err(DbError::Unsupported(format!(
                "The server does not let its keys be exported: {}",
                other.text()
            )))
        }
    };
    let value = readable(conn, &name, &kind).await?;
    let text = String::from_utf8(name);
    Ok(Some(Saved {
        binary: text.is_err(),
        key: text.unwrap_or_else(|e| BASE64_STANDARD.encode(e.as_bytes())),
        kind,
        ttl_ms: ttl,
        value,
        dump: BASE64_STANDARD.encode(dump),
    }))
}

/// Reads keys back from such a file. With `replace` they take the place of
/// those that are there.
pub async fn import(
    client: &RedisClient,
    database: u32,
    path: &Path,
    replace: bool,
    reporter: &mut Reporter,
    stop: &watch::Receiver<bool>,
) -> Result<Imported, DbError> {
    client.check_writes()?;
    let mut conn = client.open(database).await?;
    let mut input = crate::transfer::Lines::open(path).await?;
    let mut imported = Imported::default();
    loop {
        if *stop.borrow() {
            return Err(DbError::Cancelled);
        }
        let mut asked = Vec::new();
        let mut places = Vec::new();
        while asked.len() < LOT {
            let Some((place, line)) = input.next().await? else {
                break;
            };
            if line.trim_ascii().is_empty() {
                continue;
            }
            asked.push(restore(&line, replace).map_err(|cause| wrong(place, &line, cause))?);
            places.push((place, line));
        }
        if asked.is_empty() {
            return Ok(imported);
        }
        for (reply, (place, line)) in conn.pipeline(&asked).await?.into_iter().zip(places) {
            match reply {
                Reply::Error(message) if message.starts_with("BUSYKEY") => imported.kept += 1,
                Reply::Error(message) => {
                    return Err(wrong(place, &line, DbError::Invalid(message)))
                }
                _ => imported.keys += 1,
            }
        }
        reporter.add(asked.len() as u64);
    }
}

fn wrong(line: u64, text: &[u8], cause: DbError) -> DbError {
    DbError::Import {
        line,
        statement: String::from_utf8_lossy(text).chars().take(120).collect(),
        cause: Box::new(cause),
    }
}

fn restore(line: &[u8], replace: bool) -> Result<Vec<Vec<u8>>, DbError> {
    let not_ours = || DbError::invalid("This is not a line of a Redis export made by Cipi");
    let saved: Saved = serde_json::from_slice(line).map_err(|_| not_ours())?;
    let key = if saved.binary {
        BASE64_STANDARD.decode(&saved.key).map_err(|_| not_ours())?
    } else {
        saved.key.into_bytes()
    };
    let dump = BASE64_STANDARD
        .decode(&saved.dump)
        .map_err(|_| not_ours())?;
    let ttl = saved.ttl_ms.unwrap_or_default().to_string().into_bytes();
    let mut ask = vec![b"RESTORE".to_vec(), key, ttl, dump];
    if replace {
        ask.push(b"REPLACE".to_vec());
    }
    Ok(ask)
}
