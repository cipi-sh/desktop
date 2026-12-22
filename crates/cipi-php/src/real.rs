//! Re-export of the shared production `Clock` / `ProcessSpawner` impls.
//!
//! These moved to `cipi-supervise`; re-exported here so existing
//! `crate::real::*` paths and the `cipi_php` public API are unchanged.

pub use cipi_supervise::real::{SystemClock, TokioChild, TokioProcessSpawner};
