//! What the extension says besides the requests: the cache, the calls to other
//! servers, the jobs and the log, counted minute by minute.
//!
//! The rest of this crate is about requests, and is kept on disk. This is only
//! in memory: it is asked "how is it going", of the last hours, and starts
//! again with the daemon. A minute in which nothing happened takes no room, and
//! what is counted by name has a limit in each.

use std::collections::{BTreeMap, HashMap};

use cipi_ipc::{DumpCategory, InsightsCacheKey, InsightsHost, InsightsPulse};
use serde_json::Value;

use super::contract::ExtFrame;

const MINUTE_MS: u64 = 60_000;
/// As long as the requests are kept.
const MINUTES: u64 = 24 * 60;
/// Names counted apart in one minute of one site.
const NAMES: usize = 64;
/// Rows of each list in the answer.
const ROWS: usize = 12;
/// A key is a few words: what is longer is somebody's data.
const KEY_CHARS: usize = 120;

#[derive(Debug, Clone, Copy, Default)]
struct Calls {
    count: u64,
    failed: u64,
    total_ms: f64,
    max_ms: f64,
}

impl Calls {
    fn add(&mut self, other: &Self) {
        self.count += other.count;
        self.failed += other.failed;
        self.total_ms += other.total_ms;
        self.max_ms = self.max_ms.max(other.max_ms);
    }
}

#[derive(Debug, Clone, Default)]
struct Minute {
    hits: u64,
    misses: u64,
    writes: u64,
    jobs_done: u64,
    jobs_failed: u64,
    warnings: u64,
    errors: u64,
    /// By key: found, and not found.
    keys: HashMap<String, (u64, u64)>,
    hosts: HashMap<String, Calls>,
}

/// The counters of every site.
#[derive(Debug, Default)]
pub struct Pulse {
    sites: HashMap<String, BTreeMap<u64, Minute>>,
}

impl Pulse {
    /// Count one frame.
    pub fn on_frame(&mut self, frame: &ExtFrame, now: u64) {
        let text = |key: &str| frame.payload.get(key).and_then(Value::as_str);
        let site = frame.site.to_lowercase();
        let minute = now / MINUTE_MS;
        match frame.category {
            DumpCategory::Cache => {
                let event = text("event").unwrap_or_default();
                let at = self.minute(site, minute);
                let found = match event {
                    "hit" => true,
                    "missed" | "miss" => false,
                    "written" | "write" => {
                        at.writes += 1;
                        return;
                    }
                    _ => return,
                };
                if found {
                    at.hits += 1;
                } else {
                    at.misses += 1;
                }
                if let Some(key) = text("key").map(key_shape) {
                    if at.keys.len() < NAMES || at.keys.contains_key(&key) {
                        let (hits, misses) = at.keys.entry(key).or_default();
                        *(if found { hits } else { misses }) += 1;
                    }
                }
            }
            DumpCategory::Job => match text("status") {
                Some("processed") => self.minute(site, minute).jobs_done += 1,
                Some("failed") => self.minute(site, minute).jobs_failed += 1,
                _ => {}
            },
            DumpCategory::Log => match text("level").map(str::to_lowercase).as_deref() {
                Some("warning") => self.minute(site, minute).warnings += 1,
                Some("error" | "critical" | "alert" | "emergency") => {
                    self.minute(site, minute).errors += 1;
                }
                _ => {}
            },
            DumpCategory::Http => {
                let Some(host) = text("url").and_then(host_of) else {
                    return;
                };
                let took = frame
                    .payload
                    .get("duration_ms")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0);
                let status = frame.payload.get("status").and_then(Value::as_u64);
                let at = self.minute(site, minute);
                if at.hosts.len() < NAMES || at.hosts.contains_key(&host) {
                    at.hosts.entry(host).or_default().add(&Calls {
                        count: 1,
                        failed: u64::from(!status.is_some_and(|s| (1..400).contains(&s))),
                        total_ms: took,
                        max_ms: took,
                    });
                }
            }
            _ => {}
        }
    }

    fn minute(&mut self, site: String, minute: u64) -> &mut Minute {
        let minutes = self.sites.entry(site).or_default();
        let oldest = minute.saturating_sub(MINUTES);
        while minutes
            .first_key_value()
            .is_some_and(|(at, _)| *at < oldest)
        {
            minutes.pop_first();
        }
        minutes.entry(minute).or_default()
    }

    /// Forget a site.
    pub fn clear(&mut self, site: &str) {
        self.sites.remove(&site.to_lowercase());
    }

    /// What was counted for `site`, or for all, in the last `millis`.
    #[must_use]
    pub fn read(&self, site: Option<&str>, millis: u64, now: u64) -> InsightsPulse {
        let site = site.map(str::to_lowercase);
        let from = (now.saturating_sub(millis) / MINUTE_MS).saturating_add(1);
        let mut out = InsightsPulse::default();
        let mut keys: HashMap<(&str, &str), (u64, u64)> = HashMap::new();
        let mut hosts: HashMap<(&str, &str), Calls> = HashMap::new();
        for (name, minutes) in &self.sites {
            if site.as_ref().is_some_and(|s| s != name) {
                continue;
            }
            for at in minutes.range(from..).map(|(_, at)| at) {
                out.cache_hits += at.hits;
                out.cache_misses += at.misses;
                out.cache_writes += at.writes;
                out.jobs_done += at.jobs_done;
                out.jobs_failed += at.jobs_failed;
                out.log_warnings += at.warnings;
                out.log_errors += at.errors;
                for (key, (hits, misses)) in &at.keys {
                    let sum = keys.entry((name, key)).or_default();
                    sum.0 += hits;
                    sum.1 += misses;
                }
                for (host, calls) in &at.hosts {
                    hosts.entry((name, host)).or_default().add(calls);
                }
            }
        }
        out.cache_keys = keys
            .into_iter()
            .map(|((site, key), (hits, misses))| InsightsCacheKey {
                site: site.to_owned(),
                key: key.to_owned(),
                hits,
                misses,
            })
            .collect();
        out.cache_keys
            .sort_by(|a, b| (b.misses, b.hits, &a.key).cmp(&(a.misses, a.hits, &b.key)));
        out.cache_keys.truncate(ROWS);
        out.hosts = hosts
            .into_iter()
            .map(|((site, host), calls)| InsightsHost {
                site: site.to_owned(),
                host: host.to_owned(),
                count: calls.count,
                failed: calls.failed,
                #[allow(clippy::cast_precision_loss)]
                mean_ms: calls.total_ms / calls.count.max(1) as f64,
                max_ms: calls.max_ms,
            })
            .collect();
        out.hosts.sort_by(|a, b| b.max_ms.total_cmp(&a.max_ms));
        out.hosts.truncate(ROWS);
        out
    }
}

/// A key without what makes it one of many: `user:12:posts` and `user:7:posts`
/// are `user:*:posts`.
fn key_shape(key: &str) -> String {
    let mut out = String::new();
    for (i, piece) in key
        .split_inclusive(|c: char| !c.is_ascii_alphanumeric())
        .enumerate()
    {
        let (word, sep) = match piece.char_indices().last() {
            Some((at, c)) if !c.is_ascii_alphanumeric() => piece.split_at(at),
            _ => (piece, ""),
        };
        let number = !word.is_empty() && word.bytes().all(|b| b.is_ascii_digit());
        let hash = word.len() >= 16
            && word.bytes().any(|b| b.is_ascii_digit())
            && (i > 0 || !sep.is_empty() || word.bytes().all(|b| b.is_ascii_hexdigit()));
        out.push_str(if number || hash { "*" } else { word });
        out.push_str(sep);
        if out.len() >= KEY_CHARS {
            return out.chars().take(KEY_CHARS).collect();
        }
    }
    out
}

/// The server of a URL, without who signs in to it.
fn host_of(url: &str) -> Option<String> {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let server = rest.split(['/', '?', '#']).next()?;
    let host = server.rsplit('@').next()?.to_lowercase();
    (!host.is_empty()).then_some(host)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;
    use serde_json::json;

    fn frame(site: &str, category: DumpCategory, payload: Value) -> ExtFrame {
        ExtFrame {
            request_id: "r".to_owned(),
            site: site.to_owned(),
            category,
            seq: None,
            t_us: None,
            payload,
        }
    }

    #[test]
    fn counts_the_cache_by_the_shape_of_the_key() {
        let mut p = Pulse::default();
        let now = 1_000 * MINUTE_MS;
        for (site, event, key) in [
            ("Shop", "missed", "user:12:posts"),
            ("shop", "missed", "user:7:posts"),
            ("shop", "hit", "user:7:posts"),
            ("blog", "hit", "menu"),
            ("blog", "written", "menu"),
        ] {
            p.on_frame(
                &frame(
                    site,
                    DumpCategory::Cache,
                    json!({"event": event, "key": key}),
                ),
                now,
            );
        }
        let all = p.read(None, 300_000, now);
        assert_eq!(
            (all.cache_hits, all.cache_misses, all.cache_writes),
            (2, 2, 1)
        );
        let first = all.cache_keys.first().unwrap();
        assert_eq!(
            (first.key.as_str(), first.hits, first.misses),
            ("user:*:posts", 1, 2)
        );
        assert_eq!(p.read(Some("blog"), 300_000, now).cache_misses, 0);
        assert_eq!(p.read(None, 300_000, now + 400_000).cache_hits, 0);
        p.clear("SHOP");
        assert_eq!(p.read(None, 300_000, now).cache_misses, 0);
    }

    #[test]
    fn counts_the_calls_by_server_and_the_slowest_first() {
        let mut p = Pulse::default();
        for (url, status, ms) in [
            ("https://api.pay.test/v1/charge?x=1", 200, 120.0),
            ("https://key:secret@api.pay.test/v1/refund", 500, 480.0),
            ("http://127.0.0.1:9200/", 0, 2000.0),
        ] {
            p.on_frame(
                &frame(
                    "shop",
                    DumpCategory::Http,
                    json!({"url": url, "status": status, "duration_ms": ms}),
                ),
                0,
            );
        }
        // Minute zero is before any range.
        assert!(p.read(None, 300_000, 0).hosts.is_empty());
        let hosts = p.sites.get("shop").unwrap().get(&0).unwrap();
        assert_eq!(hosts.hosts.get("api.pay.test").unwrap().count, 2);
        assert_eq!(hosts.hosts.get("api.pay.test").unwrap().failed, 1);
        assert_eq!(hosts.hosts.get("127.0.0.1:9200").unwrap().failed, 1);
    }

    #[test]
    fn counts_jobs_and_the_log_by_how_they_went() {
        let mut p = Pulse::default();
        let now = 50 * MINUTE_MS;
        for (category, payload) in [
            (DumpCategory::Job, json!({"status": "processing"})),
            (DumpCategory::Job, json!({"status": "processed"})),
            (DumpCategory::Job, json!({"status": "failed"})),
            (DumpCategory::Log, json!({"level": "ERROR"})),
            (DumpCategory::Log, json!({"level": "warning"})),
            (DumpCategory::Log, json!({"level": "info"})),
            (DumpCategory::View, json!({"name": "welcome"})),
        ] {
            p.on_frame(&frame("shop", category, payload), now);
        }
        let out = p.read(Some("Shop"), 300_000, now);
        assert_eq!(
            (
                out.jobs_done,
                out.jobs_failed,
                out.log_warnings,
                out.log_errors
            ),
            (1, 1, 1, 1)
        );
    }

    #[test]
    fn a_key_keeps_its_words() {
        for (key, shape) in [
            ("settings", "settings"),
            ("user.12.cart", "user.*.cart"),
            (
                "laravel_cache:5d41402abc4b2a76b9719d911017c592",
                "laravel_cache:*",
            ),
            ("5d41402abc4b2a76b9719d911017c592", "*"),
            ("v2", "v2"),
        ] {
            assert_eq!(key_shape(key), shape);
        }
        assert!(key_shape(&"word-".repeat(200)).len() <= KEY_CHARS);
    }

    #[test]
    fn a_day_old_minute_goes() {
        let mut p = Pulse::default();
        let hit = frame(
            "s",
            DumpCategory::Cache,
            json!({"event": "hit", "key": "k"}),
        );
        p.on_frame(&hit, 0);
        p.on_frame(&hit, (MINUTES + 5) * MINUTE_MS);
        assert_eq!(p.sites.get("s").unwrap().len(), 1);
    }
}
