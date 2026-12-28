//! The packages of the Cipi suites that a site can have.
//!
//! [`PACKAGES`] says what each one is, what it needs, and what to run to put it
//! in, update it and take it out. [`Project`] says what a site is and which
//! packages it already has. Nothing here reads a file or starts a program: the
//! background service does, with what this crate decides.

mod catalogue;
mod plan;
mod project;

pub use catalogue::{package, Command, Kind, Package, Php, Step, When, PACKAGES};
pub use plan::{plan, with_boost_package, Change, Run};
pub use project::{names_set, plugin_version, Facts, Installed, Project};
