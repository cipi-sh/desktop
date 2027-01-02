//! What is kept of the scans of a site, and how a new one joins it.

use serde::{Deserialize, Serialize};

use crate::finding::{Finding, Severity, Source, Stage};

/// How much is kept of what was solved.
const SOLVED: usize = 50;

/// Why a scan started.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Cause {
    /// Somebody asked.
    Asked,
    /// It was time.
    Time,
    /// Its packages, its settings or its code changed.
    Change,
}

/// How a stage ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// It looked at everything.
    Done,
    /// Something could not be looked at: what was known of it stays.
    Partial,
}

/// A stage of a scan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StageReport {
    /// Which one.
    pub stage: Stage,
    /// How it ended.
    pub state: State,
    /// In milliseconds.
    pub took: u64,
    /// What it looked at, in one line: "212 packages".
    pub looked: Option<String>,
    /// What could not be looked at, and why.
    pub problem: Option<String>,
}

/// Why a finding is left alone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ignored {
    /// When, in seconds since 1970.
    pub at: u64,
    /// In the words of the user. May be empty.
    pub why: String,
}

/// A finding, and what happened with it so far.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Known {
    /// What was found.
    #[serde(flatten)]
    pub finding: Finding,
    /// When it was first found.
    pub since: u64,
    /// The user has had it in front of them.
    pub seen: bool,
    /// The user said to leave it alone.
    pub ignored: Option<Ignored>,
}

/// Something that is not there any more.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Solved {
    /// One line.
    pub title: String,
    /// Where it was, or what it was about.
    pub about: Option<String>,
    /// How bad it was.
    pub severity: Severity,
    /// When a scan did not find it any more.
    pub at: u64,
}

/// All there is to know of a site.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Report {
    /// The name of the site.
    pub site: String,
    /// When the last scan started, in seconds since 1970.
    pub started: u64,
    /// When it ended.
    pub ended: u64,
    /// Why it started.
    pub cause: Cause,
    /// What the files that matter looked like, to know when they change.
    pub mark: String,
    /// The Checkpoint that read it. Nothing when none did.
    pub checkpoint: Option<String>,
    /// How each stage went.
    pub stages: Vec<StageReport>,
    /// The worst first.
    pub findings: Vec<Known>,
    /// The last first.
    pub solved: Vec<Solved>,
}

/// A scan that has just ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Fresh {
    pub findings: Vec<Finding>,
    pub stages: Vec<StageReport>,
    /// Checkpoint could not read the site.
    pub without_checkpoint: bool,
}

impl Report {
    /// A report of a site that was never looked at.
    pub fn new(site: &str) -> Self {
        Self {
            site: site.to_owned(),
            started: 0,
            ended: 0,
            cause: Cause::Asked,
            mark: String::new(),
            checkpoint: None,
            stages: Vec::new(),
            findings: Vec::new(),
            solved: Vec::new(),
        }
    }

    /// Takes in what a scan found at `now`. Returns what was not known: none
    /// of it the first time, when everything would be.
    ///
    /// A part that could not be looked at says nothing of what was known of
    /// it: without a connection, a vulnerability is not solved.
    pub fn take_in(
        &mut self,
        findings: Vec<Finding>,
        stages: Vec<StageReport>,
        without_checkpoint: bool,
        now: u64,
    ) -> Vec<Finding> {
        self.join(
            Fresh {
                findings,
                stages,
                without_checkpoint,
            },
            now,
        )
    }

    fn join(&mut self, fresh: Fresh, now: u64) -> Vec<Finding> {
        let first = self.ended == 0;
        let partial = |stage: Stage| {
            fresh
                .stages
                .iter()
                .any(|s| s.stage == stage && s.state == State::Partial)
        };
        let mut before = std::mem::take(&mut self.findings);
        let mut all: Vec<Known> = Vec::new();
        let mut news = Vec::new();
        for finding in fresh.findings {
            if all.iter().any(|k| k.finding.id == finding.id) {
                continue;
            }
            let known = before.iter().position(|k| k.finding.id == finding.id);
            if let Some(at) = known {
                let old = before.swap_remove(at);
                all.push(Known { finding, ..old });
                continue;
            }
            if !first && !finding.online {
                news.push(finding.clone());
            }
            all.push(Known {
                finding,
                since: now,
                seen: false,
                ignored: None,
            });
        }
        for old in before {
            let unknown = partial(old.finding.stage)
                || (fresh.without_checkpoint && old.finding.source == Source::Checkpoint);
            if unknown {
                all.push(old);
            } else if old.ignored.is_none() && !old.finding.online {
                let f = old.finding;
                self.solved.insert(
                    0,
                    Solved {
                        about: f.place.map(|p| p.path).or(f.package.map(|p| p.name)),
                        title: f.title,
                        severity: f.severity,
                        at: now,
                    },
                );
            }
        }
        self.solved.truncate(SOLVED);
        all.sort_by(|a, b| {
            let key = |k: &Known| {
                let place = k.finding.place.clone();
                (
                    k.finding.severity,
                    k.finding.stage,
                    k.finding.rule.clone(),
                    place.as_ref().map(|p| p.path.clone()),
                    place.and_then(|p| p.line),
                )
            };
            key(a).cmp(&key(b))
        });
        self.findings = all;
        self.stages = fresh.stages;
        self.ended = now;
        news
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn found(key: &str, stage: Stage, severity: Severity) -> Finding {
        Finding::new("rule", key, stage, severity, key)
    }

    fn stages(partial: Option<Stage>) -> Vec<StageReport> {
        Stage::ALL
            .into_iter()
            .map(|stage| StageReport {
                stage,
                state: if partial == Some(stage) {
                    State::Partial
                } else {
                    State::Done
                },
                took: 1,
                looked: None,
                problem: None,
            })
            .collect()
    }

    #[test]
    fn what_is_new_is_told_from_what_was_there() {
        let mut report = Report::new("shop");
        let one = found("one", Stage::Code, Severity::Medium);
        let two = found("two", Stage::Dependencies, Severity::High);
        // The first time everything would be news.
        assert!(report
            .take_in(vec![one.clone()], stages(None), false, 10)
            .is_empty());
        let news = report.take_in(vec![one.clone(), two.clone()], stages(None), false, 20);
        assert_eq!(news.first(), Some(&two));
        let told: Vec<_> = report
            .findings
            .iter()
            .map(|k| (k.finding.title.as_str(), k.since))
            .collect();
        assert_eq!(told, [("two", 20), ("one", 10)]);

        report.take_in(vec![one], stages(None), false, 30);
        assert_eq!(report.findings.len(), 1);
        assert_eq!(report.solved[0].title, "two");
    }

    #[test]
    fn without_a_connection_nothing_is_solved() {
        let mut report = Report::new("shop");
        let package = found("package", Stage::Dependencies, Severity::High);
        let mut line = found("line", Stage::Code, Severity::High);
        line.source = Source::Checkpoint;
        report.take_in(vec![package, line], stages(None), false, 10);
        report.take_in(Vec::new(), stages(Some(Stage::Dependencies)), true, 20);
        assert_eq!(report.findings.len(), 2);
        assert!(report.solved.is_empty());
        report.take_in(Vec::new(), stages(None), false, 30);
        assert_eq!((report.findings.len(), report.solved.len()), (0, 2));
    }

    #[test]
    fn what_is_left_alone_stays_so() {
        let mut report = Report::new("shop");
        let one = found("one", Stage::Code, Severity::High);
        report.take_in(vec![one.clone()], stages(None), false, 10);
        report.findings[0].ignored = Some(Ignored {
            at: 11,
            why: "A demo".to_owned(),
        });
        report.take_in(vec![one.clone(), one], stages(None), false, 20);
        assert_eq!(report.findings.len(), 1);
        assert!(report.findings[0].ignored.is_some());
    }

    #[test]
    fn reads_what_it_wrote() {
        let mut report = Report::new("shop");
        report.take_in(
            vec![found("one", Stage::Code, Severity::High)],
            stages(None),
            false,
            10,
        );
        let text = serde_json::to_string(&report).unwrap();
        assert_eq!(serde_json::from_str::<Report>(&text).unwrap(), report);
    }
}
