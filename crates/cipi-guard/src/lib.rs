//! What watches over the sites of this computer. A scan goes through five
//! stages: the packages a site is made with, the secrets left in its files,
//! its settings, its code, and what it answers to somebody who should not ask.
//!
//! Laravel sites are read by [Checkpoint](https://checkpoint.web.ap.it), from
//! a copy of its own: nothing is added to the site, and nothing of it is
//! started. What each finding means, and what to do, is in the interface:
//! `apps/desktop/src/areas/security/lib`.

mod checkpoint;
mod code;
mod exposure;
mod files;
mod finding;
mod packages;
mod report;
mod secrets;
mod settings;
mod watch;
mod wordpress;

pub use checkpoint::{findings as from_checkpoint, Heard, CHECKPOINT_JSON, RUNNER};
pub use code::look as look_at_code;
pub use exposure::{look as look_from_outside, Outside};
pub use finding::{Finding, Package, Place, Severity, Source, Stage};
pub use packages::{from_audit, lifecycle};
pub use report::{Cause, Ignored, Known, Report, Solved, StageReport, State};
pub use secrets::{look as look_for_secrets, tracked};
pub use settings::look as look_at_settings;
pub use watch::{mark, next, Seen, Watch};
pub use wordpress::{look as look_at_wordpress, sweep as sweep_wordpress};

/// What a site is, for what there is to look at in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// Checkpoint reads it.
    Laravel,
    /// `WordPress`, with its own registry of plugins and its own checksums.
    WordPress,
    /// Anything else: PHP of its own, Node, or only pages.
    Other,
}

impl Kind {
    /// What the project in `root` is. May block.
    pub fn of(root: &std::path::Path) -> Self {
        if root.join("artisan").is_file() {
            Self::Laravel
        } else if root.join("wp-includes/version.php").is_file() {
            Self::WordPress
        } else {
            Self::Other
        }
    }
}
