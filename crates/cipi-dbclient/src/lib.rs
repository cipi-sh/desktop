//! Cipi's database client: `MySQL`, `MariaDB`, `PostgreSQL`, `SQLite` and Redis.
//!
//! [`Connection`] is the one interface over the SQL engines: it runs a
//! statement with bound parameters and hands the rows over as they arrive.
//! Everything else, from the schema to imports, is written on top of it.
//! Values keep the server's own text, so nothing is rounded or reformatted.
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::indexing_slicing))]

pub mod browse;
mod client;
mod conn;
pub mod ddl;
mod dial;
pub mod edit;
mod error;
mod mysql;
mod options;
mod postgres;
pub mod redis;
pub mod schema;
pub mod script;
mod sql;
mod sqlite;
mod tls;
pub mod transfer;
mod value;

pub use client::{test, Client, Lane, Report, Step};
pub use conn::{
    execute, fetch, Cancel, Collect, Connection, Done, Flow, ResultSet, Server, Sink, Transaction,
};
pub use dial::{Dialer, Direct, Endpoint, Way};
pub use error::{DbError, ServerError, Stage};
pub use options::{Engine, Options, Tls};
pub use sql::classify::{classify, refusal, Effect, Verdict};
pub use sql::dialect::Dialect;
pub use sql::split::{split, Piece, Splitter, Statement};
pub use sql::stmt::Stmt;
pub use sqlite::expand_home;
pub use value::{Cell, Column, Input, Kind, Row, Value};
