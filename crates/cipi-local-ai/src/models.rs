//! The models worth proposing, and which of them a computer can run.
//!
//! The list is short on purpose: one or two for each size of computer, all
//! made for work with tools, which is what an assistant that changes files
//! needs. Sizes are those of Ollama's library, looked at in January 2027.

use serde::Serialize;

use crate::computer::{Computer, Graphics};

/// How much a model can keep in mind, in tokens: what Ollama advises for an
/// assistant that works on code.
pub const CONTEXT: u32 = 65_536;
/// Half of it, where the whole does not fit. Shorter than this there is no
/// room for the work.
pub const SHORT_CONTEXT: u32 = 32_768;
/// What running any model takes, besides the model and what it keeps in mind.
const OVERHEAD: u64 = 1_500_000_000;
/// What has to stay free on the disk once a model is there.
pub const SPARE: u64 = 8_000_000_000;

/// A model Cipi proposes.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Model {
    /// Its name in Ollama's library.
    pub id: &'static str,
    /// What its maker calls it.
    pub name: &'static str,
    /// Who made it.
    pub maker: &'static str,
    /// What is downloaded, in bytes.
    pub size: u64,
    /// What [`CONTEXT`] takes in memory, in bytes.
    #[serde(skip)]
    memory: u64,
    /// The part of the model that is read for each word. Most large ones are
    /// many small ones, and use a few at a time.
    #[serde(skip)]
    active: f64,
    /// What it is good at, in a sentence.
    pub good: &'static str,
    /// The higher, the better at code.
    #[serde(skip)]
    rank: u8,
}

const GB: u64 = 1_000_000_000;

/// From the smallest up.
pub const MODELS: [Model; 8] = [
    Model {
        id: "mimo-v2.6:9b",
        name: "MiMo V2.6 9B",
        maker: "Xiaomi",
        size: 66 * GB / 10,
        memory: 215 * GB / 100,
        active: 1.0,
        good: "Questions about the code, and small changes in one file.",
        rank: 1,
    },
    Model {
        id: "gpt-oss:20b",
        name: "gpt-oss 20B",
        maker: "OpenAI",
        size: 138 * GB / 10,
        memory: 161 * GB / 100,
        active: 0.17,
        good: "Small and quick changes. It answers fast for what it knows.",
        rank: 2,
    },
    Model {
        id: "qwen3.8:27b",
        name: "Qwen3.8 27B",
        maker: "Alibaba",
        size: 177 * GB / 10,
        memory: 43 * GB / 10,
        active: 1.0,
        good: "Changes across a few files. The careful one of its size.",
        rank: 5,
    },
    Model {
        id: "muse-glimmer-1.5:30b",
        name: "Muse Glimmer 1.5",
        maker: "Meta",
        size: 192 * GB / 10,
        memory: 9 * GB / 10,
        active: 1.0,
        good: "Made for coding agents on a computer with 32 GB.",
        rank: 4,
    },
    Model {
        id: "qwen3.6:35b",
        name: "Qwen3.6 35B",
        maker: "Alibaba",
        size: 226 * GB / 10,
        memory: 134 * GB / 100,
        active: 0.09,
        good: "The quick one of its size, for everyday work.",
        rank: 3,
    },
    Model {
        id: "flint-1.1:40b-a2b",
        name: "Flint 1.1",
        maker: "Recursive",
        size: 242 * GB / 10,
        memory: 2 * GB,
        active: 0.065,
        good: "Made for coding agents, and quick.",
        rank: 4,
    },
    Model {
        id: "qwen4:35b-a3b",
        name: "Qwen4 35B",
        maker: "Alibaba",
        size: 37 * GB,
        memory: 134 * GB / 100,
        active: 0.09,
        good: "Long work in many steps, and still quick.",
        rank: 6,
    },
    Model {
        id: "qwen3-coder-next:latest",
        name: "Qwen3 Coder Next",
        maker: "Alibaba",
        size: 517 * GB / 10,
        memory: 161 * GB / 100,
        active: 0.04,
        good: "Made for code alone. The most a computer on a desk can do today.",
        rank: 7,
    },
];

/// Whether a computer can run a model.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Fit {
    /// With room for its work and for the other programs.
    Good,
    /// It runs, with half of what it could keep in mind.
    Tight,
    /// It is larger than the memory it would have.
    No,
}

/// How fast it would write.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Pace {
    /// Slower than one reads: to leave alone while it works.
    Slow,
    /// About as fast as one reads.
    Steady,
    /// Faster than one reads.
    Quick,
}

/// What a computer makes of a model.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Verdict {
    /// Whether it runs.
    pub fit: Fit,
    /// The memory it takes while it works, in bytes.
    pub needs: u64,
    /// How much it keeps in mind there, in tokens.
    pub context: u32,
    /// How fast it would be, where that can be told before trying.
    pub pace: Option<Pace>,
}

/// What `computer` makes of a model of `size` bytes, whose full context takes
/// `memory` and of which `active` is read for each word.
fn judge(computer: &Computer, size: u64, memory: u64, active: f64) -> Verdict {
    let full = size + memory + OVERHEAD;
    let half = size + memory / 2 + OVERHEAD;
    let (fit, needs, context) = if full <= computer.usable {
        (Fit::Good, full, CONTEXT)
    } else if half <= computer.usable {
        (Fit::Tight, half, SHORT_CONTEXT)
    } else {
        (Fit::No, half, SHORT_CONTEXT)
    };
    Verdict {
        fit,
        needs,
        context,
        pace: (fit != Fit::No).then(|| pace(computer, size, active)),
    }
}

/// A word is as slow as reading what is needed for it, and then some: those
/// that read little are held up by the rest. Checked against what people
/// measured with Ollama and llama.cpp, it is right within a half: enough for
/// three grades, not for a number.
#[allow(clippy::cast_precision_loss)]
fn pace(computer: &Computer, size: u64, active: f64) -> Pace {
    let bandwidth = match (computer.bandwidth, computer.graphics) {
        (Some(known), _) => known,
        // The slowest card with that much memory.
        (None, Graphics::Card) => 350 * GB,
        (None, _) => 50 * GB,
    };
    let read = size as f64 * active;
    let kept = if active < 0.5 { 0.3 } else { 0.6 };
    match bandwidth as f64 * kept / read {
        s if s >= 30.0 => Pace::Quick,
        s if s >= 12.0 => Pace::Steady,
        _ => Pace::Slow,
    }
}

impl Model {
    /// What `computer` makes of it.
    #[must_use]
    pub fn on(&self, computer: &Computer) -> Verdict {
        judge(computer, self.size, self.memory, self.active)
    }
}

/// The one of the list called `id`.
#[must_use]
pub fn known(id: &str) -> Option<&'static Model> {
    MODELS.iter().find(|m| m.id == id)
}

/// What `computer` makes of a model that is not in the list, of which only the
/// size is known.
#[must_use]
pub fn unknown_on(computer: &Computer, size: u64) -> Verdict {
    Verdict {
        pace: None,
        ..judge(computer, size, (size / 6).clamp(GB, 4 * GB), 1.0)
    }
}

/// The one to start with on `computer`: the best of those that run well there,
/// and that it does not keep one waiting for. None, when a model would be more
/// of a bother than a help.
#[must_use]
pub fn best(computer: &Computer) -> Option<&'static Model> {
    if computer.graphics == Graphics::None {
        return None;
    }
    let runs = |fit: Fit, pace: Pace| {
        MODELS
            .iter()
            .filter(|m| {
                let v = m.on(computer);
                v.fit == fit && v.pace >= Some(pace)
            })
            .max_by_key(|m| m.rank)
    };
    runs(Fit::Good, Pace::Steady)
        .or_else(|| runs(Fit::Tight, Pace::Steady))
        .or_else(|| runs(Fit::Good, Pace::Slow))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::computer::GIB;

    fn best_of(chip: &str, memory: u64) -> Option<&'static str> {
        best(&Computer::mac(chip, memory * GIB, None)).map(|m| m.id)
    }

    #[test]
    fn each_mac_gets_a_model_it_can_run() {
        assert_eq!(best_of("Apple M3", 8), None);
        assert_eq!(best_of("Apple M4", 16), Some("mimo-v2.6:9b"));
        assert_eq!(best_of("Apple M4 Pro", 24), Some("gpt-oss:20b"));
        assert_eq!(best_of("Apple M4 Pro", 48), Some("flint-1.1:40b-a2b"));
        assert_eq!(best_of("Apple M4 Max", 48), Some("qwen3.8:27b"));
        assert_eq!(best_of("Apple M5 Max", 64), Some("qwen4:35b-a3b"));
        assert_eq!(
            best_of("Apple M4 Max", 128),
            Some("qwen3-coder-next:latest")
        );
    }

    #[test]
    fn what_is_proposed_always_fits() {
        for memory in [8, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 512] {
            for chip in ["Apple M1", "Apple M2 Pro", "Apple M3 Max", "Apple M5"] {
                let computer = Computer::mac(chip, memory * GIB, None);
                if let Some(model) = best(&computer) {
                    let verdict = model.on(&computer);
                    assert_ne!(verdict.fit, Fit::No);
                    assert!(verdict.needs <= computer.usable);
                }
            }
        }
    }

    #[test]
    fn without_graphics_nothing_is_proposed_but_what_fits_is_told() {
        let server = Computer::other(Some("Xeon"), 64 * GIB, None, None);
        assert_eq!(best(&server), None);
        let small = known("mimo-v2.6:9b").unwrap().on(&server);
        assert_eq!((small.fit, small.pace), (Fit::Good, Some(Pace::Slow)));
    }

    #[test]
    fn half_the_context_is_used_where_the_whole_does_not_fit() {
        let mac = Computer::mac("Apple M4 Pro", 32 * GIB, None);
        let verdict = known("qwen3.8:27b").unwrap().on(&mac);
        assert_eq!((verdict.fit, verdict.context), (Fit::Tight, SHORT_CONTEXT));
        let large = known("qwen3-coder-next:latest").unwrap().on(&mac);
        assert_eq!((large.fit, large.pace), (Fit::No, None));
    }

    #[test]
    fn a_model_out_of_the_list_is_judged_by_its_size() {
        let mac = Computer::mac("Apple M4", 16 * GIB, None);
        assert_eq!(unknown_on(&mac, 5 * GB).fit, Fit::Good);
        assert_eq!(unknown_on(&mac, 20 * GB).fit, Fit::No);
        assert_eq!(unknown_on(&mac, 5 * GB).pace, None);
    }

    #[test]
    fn the_list_is_in_order_and_has_no_twins() {
        assert!(MODELS.windows(2).all(|w| w[0].size < w[1].size));
        let mut names: Vec<_> = MODELS.iter().map(|m| m.id).collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), MODELS.len());
    }
}
