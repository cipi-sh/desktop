//! The library against a real SSH server, running in the same process.
#![allow(clippy::unwrap_used, clippy::panic, clippy::indexing_slicing)]

mod disk;
mod server;

mod files;
mod sessions;
mod signing_in;
mod tunnels;
