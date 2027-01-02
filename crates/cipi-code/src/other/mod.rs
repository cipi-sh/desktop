//! The other languages, which are read the same way: each name is where it
//! is defined, a variable of a function, or a name of something somewhere.

pub mod define;
pub mod modules;
pub mod read;
pub mod vue;

pub use read::{read, Read};
