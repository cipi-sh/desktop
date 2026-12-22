//! Re-export of the shared supervision trait seams.
//!
//! These moved to `cipi-supervise`; re-exported here so existing
//! `crate::traits::*` paths and the `cipi_php` public API are unchanged.

pub use cipi_supervise::traits::*;
