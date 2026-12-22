//! The infrastructure connectors of `cipi/gui` for the app: Cloudflare,
//! Hetzner, AWS, Postmark and the others.
//!
//! What a provider can do is written once, in PHP, in the package
//! `cipi/connectors`. This crate runs that package with the PHP of the local
//! environment ([`Pool`]) and keeps the accounts ([`Connectors`]): what they
//! are in one file, their credentials in the secret store. Credentials reach
//! PHP on its standard input with each request and are written nowhere else.

mod catalog;
mod connectors;
mod error;
mod php;
mod pool;
mod registry;
mod wire;

#[cfg(test)]
mod tests;

pub use connectors::{Ask, Connectors, Draft, Shown};
pub use error::ConnectorsError;
pub use php::{installed, is_package, Php, MINIMUM_PHP};
pub use pool::Pool;
pub use registry::{Account, Registry};
pub use wire::{Broken, Launcher, PhpLauncher, Wire};

/// The secret store's service for the credentials of the accounts. The secret's
/// account is the id of ours, as in version 2.0.
pub const CONNECTOR_SERVICE: &str = "sh.cipi.desktop.connector";
