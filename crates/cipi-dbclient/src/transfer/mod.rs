//! Moving data in and out: exports, imports, and copies between servers. All
//! of it streams, says how far it is, and stops with its lane.

mod csv;
mod dump;
mod files;
mod format;
mod load;
mod mask;
mod suggest;

pub use csv::{load_csv, preview_csv, CsvOptions, CsvPreview, NullText};
pub use dump::{copy, dump, DumpOptions, TableName, Written};
pub(crate) use files::Lines;
pub use files::Output;
pub use format::{export, Format};
pub use load::{inspect, load, Inspected, LoadOptions, Loaded, Problem};
pub use mask::{Mask, MaskRule};
pub use suggest::{
    suggest, suggest_masks, suggest_skips, Blocked, Confidence, Listed, Skip, Suggested, Suggestion,
};

use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;

/// How far something is.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Progress {
    /// What it is working on, e.g. a table.
    pub item: String,
    /// The rows or statements done.
    pub done: u64,
    /// About how many there are; `None` when nobody knows.
    pub total: Option<u64>,
}

/// Hears about progress, a few times a second at most.
#[derive(Clone)]
pub struct Reporter {
    tell: Arc<dyn Fn(Progress) + Send + Sync>,
    state: Progress,
    last: Option<Instant>,
}

/// How often progress is told.
const EVERY: Duration = Duration::from_millis(120);

impl Reporter {
    /// A reporter that calls `tell`.
    pub fn new(tell: impl Fn(Progress) + Send + Sync + 'static) -> Self {
        Self {
            tell: Arc::new(tell),
            state: Progress::default(),
            last: None,
        }
    }

    /// One that nobody listens to.
    #[must_use]
    pub fn silent() -> Self {
        Self::new(|_| {})
    }

    fn total(&mut self, total: Option<u64>) {
        self.state.total = total;
    }

    fn item(&mut self, item: impl Into<String>) {
        self.state.item = item.into();
        self.say(true);
    }

    pub(crate) fn add(&mut self, done: u64) {
        self.at(self.state.done + done);
    }

    fn at(&mut self, done: u64) {
        self.state.done = done;
        self.say(false);
    }

    fn say(&mut self, now: bool) {
        if now || self.last.is_none_or(|last| last.elapsed() >= EVERY) {
            self.last = Some(Instant::now());
            (self.tell)(self.state.clone());
        }
    }
}
