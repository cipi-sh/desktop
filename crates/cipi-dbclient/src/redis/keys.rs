use serde::{Deserialize, Serialize};

use super::wire::{Redis, Reply};
use super::RedisClient;
use crate::error::DbError;
use crate::value::{Cell, Input, Value};

/// A look through the keys, never with `KEYS`, which stops everyone else.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct Scan {
    /// Where the last one stopped; empty to start.
    pub cursor: String,
    /// What to look for: a pattern with `*`, or a part of the name.
    pub pattern: String,
    /// Only keys of a type; empty for all.
    pub kind: String,
    /// About how many to find.
    pub count: usize,
}

/// Some keys.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Found {
    /// The keys.
    pub keys: Vec<KeyInfo>,
    /// Where to go on; `None` at the end.
    pub cursor: Option<String>,
}

/// A key in a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeyInfo {
    /// Its name; hexadecimal when it is not text.
    pub name: Input,
    /// Its type: `string`, `hash`, `list`, `set`, `zset`, `stream`, or a module's.
    pub kind: String,
    /// How long it has left, in milliseconds; `None` for ever.
    pub ttl_ms: Option<i64>,
}

/// Which part of a key's value.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct Page {
    /// Where the last page stopped; empty to start.
    pub cursor: String,
    /// Only entries with this in their field or member (hash, set, zset).
    pub pattern: String,
    /// About how many.
    pub count: usize,
}

/// What a key holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entries {
    /// The key as it is now.
    pub key: KeyInfo,
    /// How many entries it has, or bytes for a string.
    pub length: u64,
    /// How much memory it takes, if the server says.
    pub memory: Option<u64>,
    /// How the server stores it.
    pub encoding: String,
    /// Its entries, or the one value of a string.
    pub entries: Vec<Entry>,
    /// Where to go on; `None` at the end.
    pub cursor: Option<String>,
}

/// An entry of a key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    /// What finds it: a field, a place, a member, an id; NULL for a string.
    pub id: Input,
    /// Its value; for a set or a sorted set, the member itself.
    pub value: Cell,
    /// Its score, for a sorted set.
    pub score: Option<String>,
    /// Its fields, for an entry of a stream.
    pub fields: Vec<(String, Cell)>,
}

/// A value for a new key, or for more entries of one.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[allow(missing_docs)]
pub enum NewValue {
    /// The whole value of a string. The time it has left stays.
    String { value: Input },
    /// A JSON document (with the JSON module).
    Json { value: String },
    /// A field of a hash.
    Hash { field: Input, value: Input },
    /// An element of a list, at its end or its start.
    List { value: Input, front: bool },
    /// A member of a set.
    Set { member: Input },
    /// A member of a sorted set, or its new score.
    Zset { member: Input, score: String },
    /// An entry of a stream.
    Stream { fields: Vec<(String, String)> },
}

/// A change to a key.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
#[allow(missing_docs)]
pub enum Edit {
    /// A key that must not exist yet.
    Create {
        value: NewValue,
        ttl_ms: Option<i64>,
    },
    /// An entry added, or changed when it is there.
    Put { value: NewValue },
    /// An entry replaced by another: a renamed field, a changed member or
    /// element. `id` is the entry's, `before` what it held, for a list.
    Replace {
        id: Input,
        #[serde(default)]
        before: Option<Input>,
        value: NewValue,
    },
    /// Entries deleted, by their ids. For a list, one, with what it held.
    Remove {
        ids: Vec<Input>,
        #[serde(default)]
        before: Option<Input>,
    },
    /// The time it has left; `None` for ever.
    Expire { ttl_ms: Option<i64> },
    /// Another name, that nothing has yet.
    Rename { to: Input },
}

/// How many bytes of a string are shown to be edited.
const STRING_LIMIT: u64 = 2 << 20;
/// How many times one page goes on with `SCAN` while little turns up.
const ROUNDS: usize = 100;

fn bytes_of(input: &Input) -> Result<Vec<u8>, DbError> {
    Ok(match input.clone().into_value()? {
        Value::Bytes(bytes) => bytes,
        other => other.to_text().unwrap_or_default().into_bytes(),
    })
}

fn input_of(bytes: Vec<u8>) -> Input {
    Value::from_utf8_or_bytes(bytes).into()
}

fn cell_of(bytes: Vec<u8>) -> Cell {
    Cell::preview(Value::from_utf8_or_bytes(bytes), None)
}

/// A pattern for `MATCH`: as typed when it has a wildcard, else anywhere.
fn pattern_of(text: &str) -> Vec<u8> {
    if text.is_empty() {
        b"*".to_vec()
    } else if text.contains(['*', '?', '[']) {
        text.as_bytes().to_vec()
    } else {
        format!("*{text}*").into_bytes()
    }
}

fn words(parts: &[&[u8]]) -> Vec<Vec<u8>> {
    parts.iter().map(|p| p.to_vec()).collect()
}

fn next_cursor(cursor: String) -> Option<String> {
    (cursor != "0").then_some(cursor)
}

/// The two parts of an answer to a `SCAN`: where to go on, and what was found.
fn scanned(reply: Reply) -> (String, Vec<Reply>) {
    let mut parts = reply.items().into_iter();
    let cursor = parts.next().map(|c| c.text()).unwrap_or_default();
    (cursor, parts.next().map(Reply::items).unwrap_or_default())
}

async fn describe(conn: &mut Redis, names: Vec<Vec<u8>>) -> Result<Vec<KeyInfo>, DbError> {
    let mut asked = Vec::with_capacity(names.len() * 2);
    for name in &names {
        asked.push(words(&[b"TYPE", name]));
        asked.push(words(&[b"PTTL", name]));
    }
    let replies = conn.pipeline(&asked).await?;
    let known = names
        .into_iter()
        .zip(replies.chunks(2))
        .filter_map(|(name, reply)| {
            let [kind, ttl] = reply else {
                return None;
            };
            let kind = kind.text();
            (kind != "none").then(|| KeyInfo {
                name: input_of(name),
                kind: if kind.starts_with("ReJSON") {
                    "json".to_owned()
                } else {
                    kind
                },
                ttl_ms: Some(ttl.int()).filter(|ttl| *ttl >= 0),
            })
        });
    Ok(known.collect())
}

async fn scan(conn: &mut Redis, scan: &Scan) -> Result<Found, DbError> {
    let count = scan.count.clamp(1, 5000);
    let pattern = pattern_of(&scan.pattern);
    let mut cursor = if scan.cursor.is_empty() {
        "0"
    } else {
        &scan.cursor
    }
    .to_owned();
    let mut names: Vec<Vec<u8>> = Vec::new();
    for _ in 0..ROUNDS {
        let mut ask = words(&[
            b"SCAN",
            cursor.as_bytes(),
            b"MATCH",
            &pattern,
            b"COUNT",
            b"1000",
        ]);
        if !scan.kind.is_empty() {
            let kind = if scan.kind == "json" {
                "ReJSON-RL"
            } else {
                &scan.kind
            };
            ask.extend(words(&[b"TYPE", kind.as_bytes()]));
        }
        let (next, found) = scanned(conn.command(&ask).await?);
        cursor = next;
        names.extend(found.into_iter().map(Reply::bytes));
        if cursor == "0" || names.len() >= count {
            break;
        }
    }
    names.sort();
    names.dedup();
    Ok(Found {
        keys: describe(conn, names).await?,
        cursor: next_cursor(cursor),
    })
}

fn pairs(items: Vec<Reply>) -> Vec<(Vec<u8>, Vec<u8>)> {
    let mut items = items.into_iter().map(Reply::bytes);
    std::iter::from_fn(|| Some((items.next()?, items.next()?))).collect()
}

fn entry(id: Vec<u8>, value: Vec<u8>) -> Entry {
    Entry {
        id: input_of(id),
        value: cell_of(value),
        score: None,
        fields: Vec::new(),
    }
}

/// Reads a key: what it is, and a page of its entries.
async fn entries(conn: &mut Redis, name: &[u8], page: &Page) -> Result<Entries, DbError> {
    let key = describe(conn, vec![name.to_vec()]).await?.pop();
    let key = key.ok_or_else(|| DbError::invalid("This key is gone: deleted, or expired"))?;
    let length: &[u8] = match key.kind.as_str() {
        "string" => b"STRLEN",
        "hash" => b"HLEN",
        "list" => b"LLEN",
        "set" => b"SCARD",
        "zset" => b"ZCARD",
        "stream" => b"XLEN",
        _ => b"EXISTS",
    };
    let about = [
        words(&[length, name]),
        words(&[b"MEMORY", b"USAGE", name]),
        words(&[b"OBJECT", b"ENCODING", name]),
    ];
    let about = conn.pipeline(&about).await?;
    let fact = |i: usize| {
        about
            .get(i)
            .filter(|r| !matches!(r, Reply::Error(_) | Reply::Nil))
    };
    let length = fact(0)
        .and_then(|r| u64::try_from(r.int()).ok())
        .unwrap_or_default();
    let mut found = Entries {
        length,
        memory: fact(1).and_then(|r| u64::try_from(r.int()).ok()),
        encoding: fact(2).map(Reply::text).unwrap_or_default(),
        entries: Vec::new(),
        cursor: None,
        key,
    };
    let count = page.count.clamp(1, 5000);
    let kind = found.key.kind.clone();
    match kind.as_str() {
        "string" | "json" => whole(conn, name, &mut found).await?,
        "hash" | "set" => scan_entries(conn, name, page, count, &mut found).await?,
        "zset" if !page.pattern.is_empty() => {
            scan_entries(conn, name, page, count, &mut found).await?;
        }
        "zset" | "list" => by_place(conn, name, page, count, &mut found).await?,
        "stream" => events(conn, name, page, count, &mut found).await?,
        _ => {}
    }
    Ok(found)
}

/// The one value of a string or of a JSON document.
async fn whole(conn: &mut Redis, name: &[u8], found: &mut Entries) -> Result<(), DbError> {
    let value = if found.key.kind == "json" {
        let value = conn.command(&[b"JSON.GET", name]).await?.bytes();
        found.length = value.len() as u64;
        Cell::whole(Value::from_utf8_or_bytes(value))
    } else {
        let last = (STRING_LIMIT - 1).to_string();
        let ask = [b"GETRANGE", name, b"0", last.as_bytes()];
        let value = conn.command(&ask).await?.bytes();
        let size = found.length;
        match Cell::whole(Value::from_utf8_or_bytes(value)) {
            Cell::Text(text) if size > STRING_LIMIT => Cell::Cut { text, size },
            Cell::Binary { hex, .. } => Cell::Binary { hex, size },
            whole => whole,
        }
    };
    found.entries.push(Entry {
        id: Input::Null,
        value,
        score: None,
        fields: Vec::new(),
    });
    Ok(())
}

/// A page of a list, or of a sorted set from its highest score.
async fn by_place(
    conn: &mut Redis,
    name: &[u8],
    page: &Page,
    count: usize,
    found: &mut Entries,
) -> Result<(), DbError> {
    let start: u64 = page.cursor.parse().unwrap_or_default();
    let (from, to) = (start.to_string(), (start + count as u64 - 1).to_string());
    let list = found.key.kind == "list";
    let mut ask = words(&[
        if list { b"LRANGE" } else { b"ZREVRANGE" },
        name,
        from.as_bytes(),
        to.as_bytes(),
    ]);
    if !list {
        ask.push(b"WITHSCORES".to_vec());
    }
    let items = conn.command(&ask).await?.items();
    found.entries = if list {
        let place = |i: usize| (start + i as u64).to_string().into_bytes();
        let items = items.into_iter().enumerate();
        items.map(|(i, v)| entry(place(i), v.bytes())).collect()
    } else {
        pairs(items).into_iter().map(scored).collect()
    };
    let next = start + found.entries.len() as u64;
    found.cursor = (next < found.length && next > start).then(|| next.to_string());
    Ok(())
}

/// A page of a stream, newest first. It asks for one entry more, to know where
/// the next page starts.
async fn events(
    conn: &mut Redis,
    name: &[u8],
    page: &Page,
    count: usize,
    found: &mut Entries,
) -> Result<(), DbError> {
    let from = if page.cursor.is_empty() {
        "+"
    } else {
        &page.cursor
    };
    let more = (count + 1).to_string();
    let ask: [&[u8]; 6] = [
        b"XREVRANGE",
        name,
        from.as_bytes(),
        b"-",
        b"COUNT",
        more.as_bytes(),
    ];
    for item in conn.command(&ask).await?.items() {
        let mut parts = item.items().into_iter();
        let id = parts.next().map(Reply::bytes).unwrap_or_default();
        if found.entries.len() == count {
            found.cursor = Some(String::from_utf8_lossy(&id).into_owned());
            break;
        }
        let fields = pairs(parts.next().map(Reply::items).unwrap_or_default());
        let text = |name: Vec<u8>| String::from_utf8_lossy(&name).into_owned();
        found.entries.push(Entry {
            fields: fields
                .into_iter()
                .map(|(name, value)| (text(name), cell_of(value)))
                .collect(),
            ..entry(id, Vec::new())
        });
    }
    Ok(())
}

fn scored((member, score): (Vec<u8>, Vec<u8>)) -> Entry {
    Entry {
        score: Some(String::from_utf8_lossy(&score).into_owned()),
        ..entry(member.clone(), member)
    }
}

async fn scan_entries(
    conn: &mut Redis,
    name: &[u8],
    page: &Page,
    count: usize,
    found: &mut Entries,
) -> Result<(), DbError> {
    let kind = found.key.kind.clone();
    let command: &[u8] = match kind.as_str() {
        "hash" => b"HSCAN",
        "set" => b"SSCAN",
        _ => b"ZSCAN",
    };
    let pattern = pattern_of(&page.pattern);
    let mut cursor = if page.cursor.is_empty() {
        "0"
    } else {
        &page.cursor
    }
    .to_owned();
    for _ in 0..ROUNDS {
        let ask: [&[u8]; 7] = [
            command,
            name,
            cursor.as_bytes(),
            b"MATCH",
            &pattern,
            b"COUNT",
            b"500",
        ];
        let (next, items) = scanned(conn.command(&ask).await?);
        cursor = next;
        match kind.as_str() {
            "hash" => found
                .entries
                .extend(pairs(items).into_iter().map(|(f, v)| entry(f, v))),
            "set" => found.entries.extend(items.into_iter().map(|m| {
                let member = m.bytes();
                entry(member.clone(), member)
            })),
            _ => found.entries.extend(pairs(items).into_iter().map(scored)),
        }
        if cursor == "0" || found.entries.len() >= count {
            break;
        }
    }
    found.cursor = next_cursor(cursor);
    Ok(())
}

/// The command that puts a value there.
fn put(name: &[u8], value: &NewValue, new: bool) -> Result<Vec<Vec<u8>>, DbError> {
    Ok(match value {
        NewValue::String { value } => {
            let mut set = words(&[b"SET", name, &bytes_of(value)?]);
            if !new {
                set.push(b"KEEPTTL".to_vec());
            }
            set
        }
        NewValue::Json { value } => words(&[b"JSON.SET", name, b"$", value.as_bytes()]),
        NewValue::Hash { field, value } => {
            words(&[b"HSET", name, &bytes_of(field)?, &bytes_of(value)?])
        }
        NewValue::List { value, front } => words(&[
            if *front { b"LPUSH" } else { b"RPUSH" },
            name,
            &bytes_of(value)?,
        ]),
        NewValue::Set { member } => words(&[b"SADD", name, &bytes_of(member)?]),
        NewValue::Zset { member, score } => {
            words(&[b"ZADD", name, score.trim().as_bytes(), &bytes_of(member)?])
        }
        NewValue::Stream { fields } => {
            if fields.is_empty() {
                return Err(DbError::invalid(
                    "An entry of a stream needs at least one field",
                ));
            }
            let mut add = words(&[b"XADD", name, b"*"]);
            for (field, value) in fields {
                add.push(field.clone().into_bytes());
                add.push(value.clone().into_bytes());
            }
            add
        }
    })
}

/// Runs commands together: all of them, with nothing of anyone else's between.
async fn together(conn: &mut Redis, commands: Vec<Vec<Vec<u8>>>) -> Result<(), DbError> {
    let mut all = vec![words(&[b"MULTI"])];
    all.extend(commands);
    all.push(words(&[b"EXEC"]));
    let mut last = Reply::Nil;
    let mut refused = None;
    for reply in conn.pipeline(&all).await? {
        if let Reply::Error(message) = &reply {
            refused.get_or_insert_with(|| message.clone());
        }
        last = reply;
    }
    let failed = |message: String| {
        DbError::Server(Box::new(crate::error::ServerError {
            code: message.split(' ').next().unwrap_or_default().to_owned(),
            message,
            ..crate::error::ServerError::default()
        }))
    };
    match (refused, last) {
        (Some(message), _) => Err(failed(message)),
        (None, Reply::Nil) => Err(changed()),
        (None, reply) => match reply
            .items()
            .into_iter()
            .find(|r| matches!(r, Reply::Error(_)))
        {
            Some(error) => Err(failed(error.text())),
            None => Ok(()),
        },
    }
}

fn changed() -> DbError {
    DbError::invalid("Someone else changed this key in the meantime. Refresh and try again.")
}

/// Makes sure that an element of a list is still what it was, and that it
/// stays so until the next `EXEC`: a list knows its elements only by place.
async fn hold(conn: &mut Redis, name: &[u8], id: &[u8], before: &Input) -> Result<(), DbError> {
    conn.command(&[b"WATCH", name]).await?;
    let now = conn.command(&[b"LINDEX", name, id]).await?;
    if now == Reply::Bulk(bytes_of(before)?) {
        return Ok(());
    }
    conn.command(&["UNWATCH"]).await?;
    Err(changed())
}

async fn edit(conn: &mut Redis, name: &[u8], edit: &Edit) -> Result<(), DbError> {
    match edit {
        Edit::Create { value, ttl_ms } => {
            conn.command(&[b"WATCH", name]).await?;
            if conn.command(&[b"EXISTS", name]).await?.int() > 0 {
                conn.command(&["UNWATCH"]).await?;
                return Err(DbError::invalid("There is a key with this name already"));
            }
            let mut commands = vec![put(name, value, true)?];
            commands
                .extend(ttl_ms.map(|ttl| words(&[b"PEXPIRE", name, ttl.to_string().as_bytes()])));
            together(conn, commands).await
        }
        Edit::Put { value } => conn.command(&put(name, value, false)?).await.map(|_| ()),
        Edit::Replace { id, before, value } => {
            let id = bytes_of(id)?;
            let commands = match value {
                NewValue::List { value, .. } => {
                    let before = before.as_ref().ok_or_else(changed)?;
                    hold(conn, name, &id, before).await?;
                    vec![words(&[b"LSET", name, &id, &bytes_of(value)?])]
                }
                NewValue::Hash { .. } => {
                    vec![words(&[b"HDEL", name, &id]), put(name, value, false)?]
                }
                NewValue::Set { .. } => {
                    vec![words(&[b"SREM", name, &id]), put(name, value, false)?]
                }
                NewValue::Zset { .. } => {
                    vec![words(&[b"ZREM", name, &id]), put(name, value, false)?]
                }
                _ => return Err(DbError::invalid("This has no entries to replace")),
            };
            together(conn, commands).await
        }
        Edit::Remove { ids, before } => remove(conn, name, ids, before.as_ref()).await,
        Edit::Expire { ttl_ms } => {
            let done = if let Some(ttl) = ttl_ms {
                let ttl = ttl.to_string();
                conn.command(&[b"PEXPIRE", name, ttl.as_bytes()]).await?
            } else {
                conn.command(&[b"PERSIST", name]).await?;
                conn.command(&[b"EXISTS", name]).await?
            };
            if done.int() == 0 {
                return Err(changed());
            }
            Ok(())
        }
        Edit::Rename { to } => {
            let to = bytes_of(to)?;
            if conn.command(&[b"RENAMENX", name, &to]).await?.int() == 0 {
                return Err(DbError::invalid("There is a key with this name already"));
            }
            Ok(())
        }
    }
}

/// Deletes entries. An element of a list can only go by its value, so it first
/// gets one that nothing else has.
async fn remove(
    conn: &mut Redis,
    name: &[u8],
    ids: &[Input],
    before: Option<&Input>,
) -> Result<(), DbError> {
    let found = describe(conn, vec![name.to_vec()])
        .await?
        .pop()
        .ok_or_else(changed)?;
    let ids = ids.iter().map(bytes_of).collect::<Result<Vec<_>, _>>()?;
    let command: &[u8] = match found.kind.as_str() {
        "hash" => b"HDEL",
        "set" => b"SREM",
        "zset" => b"ZREM",
        "stream" => b"XDEL",
        "list" => {
            let (Some(id), Some(before)) = (ids.first(), before) else {
                return Err(changed());
            };
            hold(conn, name, id, before).await?;
            let mark = format!("cipi:removed:{}", now());
            return together(
                conn,
                vec![
                    words(&[b"LSET", name, id, mark.as_bytes()]),
                    words(&[b"LREM", name, b"1", mark.as_bytes()]),
                ],
            )
            .await;
        }
        _ => return Err(DbError::invalid("This has no entries to delete")),
    };
    let mut all = words(&[command, name]);
    all.extend(ids);
    conn.command(&all).await.map(|_| ())
}

fn now() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos())
}

impl RedisClient {
    /// Finds some keys.
    pub async fn scan(&self, database: u32, what: &Scan) -> Result<Found, DbError> {
        self.on("browse", database, true, |mut conn| async move {
            let found = scan(&mut conn, what).await;
            (conn, found)
        })
        .await
    }

    /// Reads a key: its value, or a page of its entries.
    pub async fn entries(
        &self,
        database: u32,
        name: &Input,
        page: &Page,
    ) -> Result<Entries, DbError> {
        let name = &bytes_of(name)?;
        self.on("browse", database, true, |mut conn| async move {
            let found = entries(&mut conn, name, page).await;
            (conn, found)
        })
        .await
    }

    /// The whole value of an entry that a page cut short.
    pub async fn entry(
        &self,
        database: u32,
        name: &Input,
        kind: &str,
        id: &Input,
    ) -> Result<Cell, DbError> {
        let (name, id) = (bytes_of(name)?, bytes_of(id)?);
        let ask = match kind {
            "hash" => words(&[b"HGET", &name, &id]),
            "list" => words(&[b"LINDEX", &name, &id]),
            _ => return Ok(Cell::whole(Value::from_utf8_or_bytes(id))),
        };
        let ask = &ask;
        self.on("browse", database, true, |mut conn| async move {
            let reply = conn.command(ask).await;
            let value = reply.map(|r| match r {
                Reply::Nil => Cell::Null,
                r => Cell::whole(Value::from_utf8_or_bytes(r.bytes())),
            });
            (conn, value)
        })
        .await
    }

    /// Changes a key.
    pub async fn edit(&self, database: u32, name: &Input, change: &Edit) -> Result<(), DbError> {
        self.check_writes()?;
        let name = &bytes_of(name)?;
        self.on("browse", database, false, |mut conn| async move {
            let done = edit(&mut conn, name, change).await;
            (conn, done)
        })
        .await
    }

    /// Deletes keys, and returns how many were there.
    pub async fn delete(&self, database: u32, names: &[Input]) -> Result<u64, DbError> {
        self.check_writes()?;
        let names = &names.iter().map(bytes_of).collect::<Result<Vec<_>, _>>()?;
        self.on("browse", database, false, |mut conn| async move {
            let mut deleted = 0;
            for some in names.chunks(500) {
                let mut ask = words(&[b"UNLINK"]);
                ask.extend(some.iter().cloned());
                match conn.command(&ask).await {
                    Ok(reply) => deleted += u64::try_from(reply.int()).unwrap_or_default(),
                    Err(error) => return (conn, Err(error)),
                }
            }
            (conn, Ok(deleted))
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_of_a_name_is_looked_for_anywhere() {
        for (text, pattern) in [
            ("", "*"),
            ("user", "*user*"),
            ("user:*", "user:*"),
            ("a?b", "a?b"),
        ] {
            assert_eq!(pattern_of(text), pattern.as_bytes());
        }
    }
}
