//! What the sites of this computer say about themselves.
//!
//! Every framework writes what goes wrong in a file of its own, each in its
//! way. [`app`] says what a site is made with and where it writes, [`logs`]
//! reads those files into the same kind of entry, and [`faults`] puts together
//! the entries that are the same error. [`machine`] says what the processes of
//! Cipi and of the sites take of the computer.
//!
//! Nothing is added to a site, and nothing is kept: the files are the record.

pub mod app;
pub mod faults;
pub mod logs;
pub mod machine;
mod when;

pub use app::App;
pub use faults::{Fault, Faults};
pub use logs::{Entry, Level, Log, Source, Whose};
pub use machine::{Machine, Taken};
