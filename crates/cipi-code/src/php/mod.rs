//! PHP: what a file defines and mentions, comments included, and the PHP that
//! is inside Blade.

pub mod blade;
pub mod doc;
pub mod imports;
pub mod known;
pub mod laravel;
pub mod names;
pub mod outline;
pub mod read;

pub use outline::outline;
pub use read::read;
