//! Redis and Valkey, on a small client of their protocol (RESP2).

mod wire;

pub(crate) use wire::connect;
pub use wire::Reply;
