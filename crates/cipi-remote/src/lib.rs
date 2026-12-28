//! Remote servers that run Cipi: a client of their REST API, and the list of
//! servers the desktop app shares with `cipi-cli`.
//!
//! [`Servers`] keeps the list and finds each server's token, [`Client`] calls
//! one server. What can be decided without I/O (addresses, paths, queries,
//! errors, timeouts) is in small pure modules.

mod address;
mod client;
mod error;
mod files;
mod legacy;
mod network;
mod profiles;
mod reply;
mod request;
mod servers;
#[cfg(test)]
mod testing;
mod upload;

pub use address::{normalize_token, Endpoint};
pub use client::{Access, Client, Credentials};
pub use error::{ErrorKind, RemoteError};
pub use network::{through, Network};
pub use profiles::{Profile, Profiles};
pub use reply::Contact;
pub use request::{Call, Method};
pub use servers::{Draft, Importable, SecretsOnDemand, Server, Servers};
pub use upload::{Cancel, Dump, UploadProgress};

/// What this app calls itself on the servers.
pub(crate) const USER_AGENT: &str = concat!("cipi-desktop/", env!("CARGO_PKG_VERSION"));
