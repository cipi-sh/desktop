//! `PostgreSQL`, on the messages of `postgres-protocol`.
//!
//! Values travel as text in both directions, so every type a server has, its
//! own included, reads as `psql` would show it and is written the same way.

mod wire;

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;

use async_trait::async_trait;
use bytes::BytesMut;
use fallible_iterator::FallibleIterator;
use postgres_protocol::message::backend::{DataRowBody, Message, RowDescriptionBody};
use postgres_protocol::message::frontend::{self, BindError};
use postgres_protocol::IsNull;

use crate::conn::{Batch, Cancel, Connection, Done, Flow, Server, Sink, Transaction};
use crate::error::DbError;
use crate::options::{Engine, Options};
use crate::value::{Column, Kind, Row, Value};
use wire::{server_error, Canceller, Wire};

/// How many rows are asked for at a time. The server stops after each lot, so
/// a reader that has enough costs one lot, not the whole table.
const LOT: i32 = 1000;

/// An open connection.
pub(crate) struct Postgres {
    wire: Wire,
    server: Server,
    canceller: Arc<Canceller>,
    /// Names of types that are not built in, by their oid.
    types: HashMap<u32, String>,
}

/// Connects.
pub(crate) async fn connect(
    options: &Options,
    addresses: &[SocketAddr],
) -> Result<Postgres, DbError> {
    let wire = tokio::time::timeout(options.connect_timeout, Wire::connect(options, addresses))
        .await
        .map_err(|_| {
            crate::dial::timed_out(
                &format!("{}:{}", options.host, options.port),
                options.connect_timeout,
            )
        })??;
    let canceller = wire.canceller(options, addresses);
    let mut me = Postgres {
        server: Server {
            engine: Engine::Postgres,
            version: wire
                .version
                .split(' ')
                .next()
                .unwrap_or_default()
                .to_owned(),
            user: String::new(),
            database: String::new(),
            encrypted: wire.is_encrypted(),
        },
        wire,
        canceller,
        types: HashMap::new(),
    };
    let who = crate::conn::fetch(&mut me, "SELECT current_user, current_database()", &[]).await?;
    if let Some([Value::Text(user), Value::Text(database)]) = who.first().map(Vec::as_slice) {
        me.server.user.clone_from(user);
        me.server.database.clone_from(database);
    }
    me.learn_types().await?;
    Ok(me)
}

impl Postgres {
    /// Sends one statement with its parameters, asking for the first rows.
    fn send(&mut self, sql: &[u8], params: &[Value]) -> Result<(), DbError> {
        let text = std::str::from_utf8(sql)
            .map_err(|_| DbError::invalid("This statement is not valid UTF-8 text"))?;
        let invalid = |e: std::io::Error| DbError::Invalid(e.to_string());
        let output = self.wire.output();
        frontend::parse("", text, [], output).map_err(invalid)?;
        frontend::bind(
            "",
            "",
            params
                .iter()
                .map(|p| i16::from(matches!(p, Value::Bytes(_)))),
            params,
            write_param,
            [0_i16],
            output,
        )
        .map_err(|e| match e {
            BindError::Conversion(e) => DbError::Invalid(e.to_string()),
            BindError::Serialization(e) => DbError::Invalid(e.to_string()),
        })?;
        frontend::describe(b'P', "", output).map_err(invalid)?;
        frontend::execute("", LOT, output).map_err(invalid)?;
        frontend::flush(output);
        Ok(())
    }

    fn columns_of(&self, body: &RowDescriptionBody) -> Result<Vec<Column>, DbError> {
        let fields: Vec<(String, u32, i32)> = body
            .fields()
            .map(|f| Ok((f.name().to_owned(), f.type_oid(), f.type_modifier())))
            .collect()
            .map_err(|e| DbError::Lost(e.to_string()))?;
        Ok(fields
            .into_iter()
            .map(|(name, oid, modifier)| {
                let (type_name, kind) = match builtin(oid) {
                    Some(known) => (sized(known.0, modifier), known.1),
                    None => (
                        self.types.get(&oid).cloned().unwrap_or_default(),
                        Kind::Other,
                    ),
                };
                Column::new(name, type_name, kind)
            })
            .collect())
    }

    /// Learns the names of the types that are not built in: enums, domains,
    /// and what extensions bring. The rows' own types are not worth asking for.
    async fn learn_types(&mut self) -> Result<(), DbError> {
        let sql = "SELECT t.oid, format_type(t.oid, NULL) FROM pg_type t \
                   LEFT JOIN pg_type e ON e.oid = t.typelem AND t.typcategory = 'A' \
                   WHERE t.oid >= 16384 AND COALESCE(e.typrelid, t.typrelid) = 0";
        for row in crate::conn::fetch(self, sql, &[]).await? {
            if let [Value::Text(oid), Value::Text(name)] = row.as_slice() {
                if let Ok(oid) = oid.parse() {
                    self.types.insert(oid, name.clone());
                }
            }
        }
        Ok(())
    }

    /// Ends the exchange, throwing away what was left of it.
    async fn sync(&mut self) -> Result<(), DbError> {
        frontend::sync(self.wire.output());
        self.wire.flush().await?;
        self.wire.until_ready().await
    }
}

#[async_trait]
impl Connection for Postgres {
    fn server(&self) -> &Server {
        &self.server
    }

    fn canceller(&self) -> Arc<dyn Cancel> {
        Arc::clone(&self.canceller) as Arc<dyn Cancel>
    }

    fn transaction(&self) -> Transaction {
        self.wire.transaction
    }

    async fn run(
        &mut self,
        sql: &[u8],
        params: &[Value],
        sink: &mut dyn Sink,
    ) -> Result<Done, DbError> {
        self.wire.notices.clear();
        self.send(sql, params)?;
        self.wire.flush().await?;
        let mut done = Done::default();
        let mut kinds: Vec<Kind> = Vec::new();
        let mut batch = Batch::default();
        let mut outcome = Ok(Flow::More);
        loop {
            match self.wire.receive().await? {
                Message::RowDescription(body) => {
                    let columns = self.columns_of(&body)?;
                    kinds = columns.iter().map(|c| c.kind).collect();
                    outcome = sink.columns(&columns).await.map(|()| Flow::More);
                }
                Message::DataRow(body) => {
                    if batch.push(row(&body, &kinds)?) && matches!(outcome, Ok(Flow::More)) {
                        outcome = sink.rows(batch.take()).await;
                    }
                }
                Message::PortalSuspended => {
                    if !batch.is_empty() && matches!(outcome, Ok(Flow::More)) {
                        outcome = sink.rows(batch.take()).await;
                    }
                    if !matches!(outcome, Ok(Flow::More)) {
                        done.stopped = true;
                        break;
                    }
                    frontend::execute("", LOT, self.wire.output())
                        .map_err(|e| DbError::Lost(e.to_string()))?;
                    frontend::flush(self.wire.output());
                    self.wire.flush().await?;
                }
                Message::CommandComplete(body) => {
                    if !batch.is_empty() && matches!(outcome, Ok(Flow::More)) {
                        outcome = sink.rows(batch.take()).await;
                    }
                    let tag = body.tag().map_err(|e| DbError::Lost(e.to_string()))?;
                    done.affected = affected(tag);
                    done.notes.push(tag.to_owned());
                    break;
                }
                Message::EmptyQueryResponse => break,
                Message::ErrorResponse(body) => {
                    let error = server_error(body.fields());
                    self.sync().await?;
                    outcome?;
                    return Err(error);
                }
                Message::CopyInResponse(_) => {
                    frontend::copy_fail("the rows did not follow", self.wire.output())
                        .map_err(|e| DbError::Lost(e.to_string()))?;
                    let _ = self.sync().await;
                    return Err(DbError::invalid(
                        "COPY FROM STDIN needs its rows: use Import for a dump that has them.",
                    ));
                }
                Message::CopyOutResponse(_) => {
                    let _ = self.canceller.cancel().await;
                    let _ = self.sync().await;
                    return Err(DbError::invalid(
                        "COPY TO STDOUT has nowhere to go here: use Export instead.",
                    ));
                }
                _ => {}
            }
        }
        self.sync().await?;
        let enough = outcome? == Flow::Stop;
        done.stopped |= enough;
        done.notes.append(&mut self.wire.notices);
        Ok(done)
    }

    async fn copy_start(&mut self, sql: &[u8]) -> Result<(), DbError> {
        let text = std::str::from_utf8(sql)
            .map_err(|_| DbError::invalid("This statement is not valid UTF-8 text"))?;
        frontend::query(text, self.wire.output()).map_err(|e| DbError::Invalid(e.to_string()))?;
        self.wire.flush().await?;
        loop {
            match self.wire.receive().await? {
                Message::CopyInResponse(_) => return Ok(()),
                Message::ErrorResponse(body) => {
                    let error = server_error(body.fields());
                    self.wire.until_ready().await?;
                    return Err(error);
                }
                Message::ReadyForQuery(_) => {
                    return Err(DbError::invalid("That COPY does not read rows"))
                }
                _ => {}
            }
        }
    }

    async fn copy_data(&mut self, data: Vec<u8>) -> Result<(), DbError> {
        frontend::CopyData::new(data.as_slice())
            .map_err(|e| DbError::Invalid(e.to_string()))?
            .write(self.wire.output());
        self.wire.flush().await
    }

    async fn copy_end(&mut self) -> Result<Done, DbError> {
        frontend::copy_done(self.wire.output());
        self.wire.flush().await?;
        let mut done = Done::default();
        let mut failed = None;
        loop {
            match self.wire.receive().await? {
                Message::CommandComplete(body) => {
                    done.affected = affected(body.tag().unwrap_or_default());
                }
                Message::ErrorResponse(body) => failed = Some(server_error(body.fields())),
                Message::ReadyForQuery(_) => return failed.map_or(Ok(done), Err),
                _ => {}
            }
        }
    }
}

/// `INSERT 0 5` changed five rows; `SELECT 5` none.
fn affected(tag: &str) -> Option<u64> {
    let mut words = tag.split(' ');
    match words.next()? {
        "INSERT" | "UPDATE" | "DELETE" | "MERGE" | "COPY" => words.next_back()?.parse().ok(),
        _ => None,
    }
}

fn write_param(
    value: &Value,
    output: &mut BytesMut,
) -> Result<IsNull, Box<dyn std::error::Error + Sync + Send>> {
    match value {
        Value::Null => return Ok(IsNull::Yes),
        Value::Bytes(bytes) => output.extend_from_slice(bytes),
        other => {
            let text = other.to_text().unwrap_or_default();
            if text.contains('\0') {
                return Err("PostgreSQL text cannot hold a zero byte".into());
            }
            output.extend_from_slice(text.as_bytes());
        }
    }
    Ok(IsNull::No)
}

fn row(body: &DataRowBody, kinds: &[Kind]) -> Result<Row, DbError> {
    let buffer = body.buffer();
    let mut kinds = kinds.iter();
    body.ranges()
        .map(|range| {
            let kind = kinds.next().copied().unwrap_or_default();
            Ok(range
                .and_then(|range| buffer.get(range))
                .map_or(Value::Null, |bytes| read(bytes, kind)))
        })
        .collect()
        .map_err(|e| DbError::Lost(e.to_string()))
}

fn read(bytes: &[u8], kind: Kind) -> Value {
    match (kind, bytes) {
        (Kind::Bool, b"t") => "true".into(),
        (Kind::Bool, b"f") => "false".into(),
        (Kind::Binary, [b'\\', b'x', digits @ ..]) => {
            hex::decode(digits).map_or_else(|_| Value::Bytes(bytes.to_vec()), Value::Bytes)
        }
        _ => Value::from_utf8_or_bytes(bytes.to_vec()),
    }
}

/// `varchar` and `numeric` with the size a column gave them.
fn sized(name: &str, modifier: i32) -> String {
    match name {
        "varchar" | "char" if modifier > 4 => format!("{name}({})", modifier - 4),
        "numeric" if modifier > 4 => {
            let packed = modifier - 4;
            format!("numeric({},{})", (packed >> 16) & 0xffff, packed & 0x7ff)
        }
        _ => name.to_owned(),
    }
}

/// The built-in types that need no look-up, by their fixed oids.
fn builtin(oid: u32) -> Option<(&'static str, Kind)> {
    Some(match oid {
        16 => ("boolean", Kind::Bool),
        17 => ("bytea", Kind::Binary),
        18 | 1042 => ("char", Kind::Text),
        19 => ("name", Kind::Text),
        20 => ("bigint", Kind::Integer),
        21 => ("smallint", Kind::Integer),
        23 => ("integer", Kind::Integer),
        25 => ("text", Kind::Text),
        26 => ("oid", Kind::Integer),
        114 => ("json", Kind::Json),
        142 => ("xml", Kind::Text),
        600 => ("point", Kind::Other),
        650 => ("cidr", Kind::Other),
        700 => ("real", Kind::Number),
        701 => ("double precision", Kind::Number),
        869 => ("inet", Kind::Other),
        829 => ("macaddr", Kind::Other),
        1000 => ("boolean[]", Kind::Other),
        1005 => ("smallint[]", Kind::Other),
        1007 => ("integer[]", Kind::Other),
        1009 => ("text[]", Kind::Other),
        1015 => ("varchar[]", Kind::Other),
        1016 => ("bigint[]", Kind::Other),
        1043 => ("varchar", Kind::Text),
        1082 => ("date", Kind::Time),
        1083 => ("time", Kind::Time),
        1114 => ("timestamp", Kind::Time),
        1184 => ("timestamptz", Kind::Time),
        1186 => ("interval", Kind::Time),
        1266 => ("timetz", Kind::Time),
        1700 => ("numeric", Kind::Number),
        2950 => ("uuid", Kind::Other),
        2951 => ("uuid[]", Kind::Other),
        3614 => ("tsvector", Kind::Other),
        3802 => ("jsonb", Kind::Json),
        3904 => ("int4range", Kind::Other),
        3908 => ("tsrange", Kind::Other),
        3910 => ("tstzrange", Kind::Other),
        3912 => ("daterange", Kind::Other),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tags_say_how_many_rows_changed() {
        for (tag, rows) in [
            ("INSERT 0 5", Some(5)),
            ("UPDATE 0", Some(0)),
            ("SELECT 5", None),
            ("CREATE TABLE", None),
        ] {
            assert_eq!(affected(tag), rows, "{tag}");
        }
    }

    #[test]
    fn values_are_read_from_their_text() {
        for (bytes, kind, value) in [
            (&b"t"[..], Kind::Bool, Value::from("true")),
            (b"t", Kind::Text, "t".into()),
            (b"\\x00ff", Kind::Binary, Value::Bytes(vec![0, 255])),
            (
                b"12345678901234567890.10",
                Kind::Number,
                "12345678901234567890.10".into(),
            ),
        ] {
            assert_eq!(read(bytes, kind), value);
        }
        assert_eq!(sized("numeric", (10 << 16) + 2 + 4), "numeric(10,2)");
        assert_eq!(sized("varchar", 259), "varchar(255)");
        assert_eq!(sized("varchar", -1), "varchar");
    }
}
