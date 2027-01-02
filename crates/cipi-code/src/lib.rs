//! What the code of a site says: where things are defined, where they are
//! used, what inherits from what, and how to change them all at once.
//!
//! Nothing is installed and nothing runs: the files are read, each with the
//! grammar of its language.
// A grammar is read with one arm for each of its words, side by side.
#![allow(
    clippy::too_many_lines,
    clippy::match_same_arms,
    clippy::similar_names,
    clippy::format_push_string
)]

pub mod ask;
pub mod change;
pub mod complete;
pub mod composer;
pub mod file;
pub mod lang;
pub mod laravel;
pub mod listed;
pub mod model;
pub mod other;
pub mod php;
pub mod project;
pub mod solve;
pub mod text;
pub mod tree;
