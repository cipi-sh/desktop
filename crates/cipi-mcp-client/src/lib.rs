//! The MCP servers that the assistants of the user work with.
//!
//! `cipi-mcp` is the server Cipi itself is. This is the other side: what a
//! server is and how it is reached ([`Draft`]), how to read one from whatever
//! its page, its folder or its bundle gives ([`read`], [`from_path`],
//! [`unpack`]), what it offers ([`try_out`]), and how to sign in to it once for
//! every assistant ([`sign`]).
//!
//! Nothing here knows where things are kept: that is for the app.

mod bundle;
mod codex;
mod folder;
mod model;
mod paste;
mod shared;
pub mod sign;
mod talk;

pub use bundle::unpack;
pub use codex::CodexHas;
pub use folder::from_path;
pub use model::{
    check_name, expand, looks_secret, name_from, placeholders, Draft, Field, Invalid, Reach,
};
pub use paste::{entries, entry, read, to_entry};
pub use reqwest::Client;
pub use shared::{Shared, Written};
pub use talk::{client, try_out, Offer, Tool, Trouble, Way};

#[cfg(test)]
mod testing;
