//! Re-export of the shared pure supervision state machine.
//!
//! The state machine moved to `cipi-supervise` so `cipi-services` can drive it
//! too; it is re-exported here so existing `crate::pure::supervisor::*` paths
//! (and the `cipi_php` public API) are unchanged.

pub use cipi_supervise::supervisor::*;
