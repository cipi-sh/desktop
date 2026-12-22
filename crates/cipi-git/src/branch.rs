use serde::Serialize;

use crate::GitError;

/// A branch, here or on a remote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Branch {
    /// Its name; a remote's one starts with the remote (`origin/main`).
    pub name: String,
    /// The remote it is on, for one that is not here.
    pub remote: Option<String>,
    /// The commit it is at.
    pub head: String,
    /// The branch it follows.
    pub upstream: Option<String>,
    /// That branch was deleted on the remote.
    pub gone: bool,
    /// Commits to push.
    pub ahead: u32,
    /// Commits to pull.
    pub behind: u32,
    /// Unix seconds of its last commit.
    pub date: i64,
    /// Who made it.
    pub author: String,
    /// What it says.
    pub subject: String,
    /// It is checked out here.
    pub current: bool,
    /// The folder of another work tree it is checked out in.
    pub elsewhere: Option<String>,
    /// All its commits are in the branch checked out here.
    pub merged: bool,
}

/// The fields of a branch, one line each, NUL between them.
pub(crate) const FORMAT: &str = "--format=%(refname)%00%(objectname)%00%(upstream:short)%00%(upstream:track)%00%(committerdate:unix)%00%(authorname)%00%(subject)%00%(HEAD)%00%(worktreepath)%00%(symref)";

/// The number after `word` in `[ahead 2, behind 1]`.
fn count(track: &str, word: &str) -> u32 {
    track
        .split_once(word)
        .and_then(|(_, rest)| {
            let digits: String = rest
                .trim_start()
                .chars()
                .take_while(char::is_ascii_digit)
                .collect();
            digits.parse().ok()
        })
        .unwrap_or(0)
}

/// Reads `git for-each-ref` with [`FORMAT`]. `merged` are the full names of the
/// ones the current branch holds.
pub(crate) fn parse(output: &str, merged: &str) -> Vec<Branch> {
    output
        .lines()
        .filter_map(|line| {
            let mut fields = line.split('\0');
            let mut next = || fields.next();
            let refname = next()?;
            let head = next()?.to_owned();
            let upstream = next()?;
            let track = next()?;
            let date = next()?.parse().unwrap_or(0);
            let author = next()?.to_owned();
            let subject = next()?.to_owned();
            let current = next()? == "*";
            let elsewhere = next()?;
            if !next()?.is_empty() {
                return None;
            }
            let (name, remote) = if let Some(name) = refname.strip_prefix("refs/heads/") {
                (name, None)
            } else {
                let name = refname.strip_prefix("refs/remotes/")?;
                (name, Some(name.split_once('/')?.0.to_owned()))
            };
            Some(Branch {
                name: name.to_owned(),
                remote,
                head,
                upstream: (!upstream.is_empty()).then(|| upstream.to_owned()),
                gone: track.contains("gone"),
                ahead: count(track, "ahead"),
                behind: count(track, "behind"),
                date,
                author,
                subject,
                current,
                elsewhere: (!current && !elsewhere.is_empty()).then(|| elsewhere.to_owned()),
                merged: merged.lines().any(|m| m == refname),
            })
        })
        .collect()
}

/// The ending git keeps for its own lock files, in this very case.
const LOCK: &str = ".lock";

/// Whether git takes `name` for a branch: the rules of `git check-ref-format
/// --branch`, so that a wrong one is told while it is typed and none can be
/// taken for an option.
pub fn check_name(name: &str) -> Result<(), GitError> {
    let bad_part = |part: &str| part.is_empty() || part.starts_with('.') || part.ends_with(LOCK);
    let bad_char =
        |c: char| c.is_control() || matches!(c, ' ' | '~' | '^' | ':' | '?' | '*' | '[' | '\\');
    let bad = name.starts_with('-')
        || name.ends_with('.')
        || name.contains("..")
        || name.contains("@{")
        || matches!(name, "@" | "HEAD")
        || name.split('/').any(bad_part)
        || name.chars().any(bad_char);
    if bad {
        Err(GitError::BadBranchName(name.to_owned()))
    } else {
        Ok(())
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn a_line_is_a_branch() {
        let line =
            |refname: &str, upstream: &str, track: &str, head: &str, tree: &str, sym: &str| {
                [
                    refname,
                    "abc",
                    upstream,
                    track,
                    "1766000000",
                    "Alex",
                    "Add carts",
                    head,
                    tree,
                    sym,
                ]
                .join("\0")
            };
        let output = [
            line(
                "refs/heads/main",
                "origin/main",
                "[ahead 2, behind 11]",
                "*",
                "/r",
                "",
            ),
            line(
                "refs/heads/feature/cart",
                "origin/feature/cart",
                "[gone]",
                " ",
                "",
                "",
            ),
            line("refs/heads/hotfix", "", "", " ", "/other", ""),
            line("refs/remotes/origin/main", "", "", " ", "", ""),
            line(
                "refs/remotes/origin/HEAD",
                "",
                "",
                " ",
                "",
                "refs/remotes/origin/main",
            ),
            "broken".to_owned(),
        ]
        .join("\n");
        let branches = parse(&output, "refs/heads/feature/cart\nrefs/heads/main\n");
        assert_eq!(branches.len(), 4);
        assert_eq!((branches[0].ahead, branches[0].behind), (2, 11));
        assert!(branches[0].current && branches[0].merged);
        assert_eq!(branches[0].elsewhere, None);
        assert!(branches[1].gone && branches[1].merged);
        assert_eq!(branches[2].elsewhere.as_deref(), Some("/other"));
        assert!(!branches[2].merged);
        assert_eq!(branches[3].remote.as_deref(), Some("origin"));
        assert_eq!(branches[3].name, "origin/main");
    }

    #[test]
    fn names_follow_the_rules_of_git() {
        for (name, ok) in [
            ("feature/cart", true),
            ("release-1.2", true),
            ("ünïcode", true),
            ("--force", false),
            ("a..b", false),
            ("a b", false),
            ("a/", false),
            ("/a", false),
            ("a//b", false),
            (".a", false),
            ("a/.b", false),
            ("a.lock", false),
            ("a.", false),
            ("a@{1}", false),
            ("a:b", false),
            ("HEAD", false),
            ("", false),
        ] {
            assert_eq!(check_name(name).is_ok(), ok, "{name}");
        }
    }
}
