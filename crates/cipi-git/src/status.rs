use serde::Serialize;

use crate::diff::Change;

/// The most changed files a screen is given. Past that something is wrong (a
/// folder of dependencies that is not ignored) and the rest would not help.
const MAX_FILES: usize = 3000;

/// How the two sides of a merge changed a file they do not agree on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Conflict {
    /// Both changed it.
    BothModified,
    /// Both added it, each their own.
    BothAdded,
    /// Both deleted it (one of a rename that went two ways).
    BothDeleted,
    /// Added here, renamed or gone there.
    AddedByUs,
    /// Added there, renamed or gone here.
    AddedByThem,
    /// Deleted here, changed there.
    DeletedByUs,
    /// Deleted there, changed here.
    DeletedByThem,
}

/// A changed file of the work tree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct File {
    /// Where it is, from the top of the repository.
    pub path: String,
    /// Where it was, when it was renamed or copied.
    pub from: Option<String>,
    /// What the next commit does to it.
    pub staged: Option<Change>,
    /// What changed after that.
    pub unstaged: Option<Change>,
    /// The disagreement to resolve first.
    pub conflict: Option<Conflict>,
    /// It is a repository of its own.
    pub submodule: bool,
}

/// The branch and the changes of a repository.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Status {
    /// The branch checked out, or none when a commit is.
    pub branch: Option<String>,
    /// The commit it is at, or none before the first.
    pub head: Option<String>,
    /// The branch it follows, e.g. `origin/main`.
    pub upstream: Option<String>,
    /// That branch was deleted on the remote.
    pub upstream_gone: bool,
    /// Commits to push.
    pub ahead: u32,
    /// Commits to pull.
    pub behind: u32,
    /// How many stashes there are.
    pub stashes: u32,
    /// The changed files, by path.
    pub files: Vec<File>,
    /// There are more files than these.
    pub more: bool,
}

fn conflict(xy: &str) -> Conflict {
    match xy {
        "DD" => Conflict::BothDeleted,
        "AU" => Conflict::AddedByUs,
        "UD" => Conflict::DeletedByThem,
        "UA" => Conflict::AddedByThem,
        "DU" => Conflict::DeletedByUs,
        "AA" => Conflict::BothAdded,
        _ => Conflict::BothModified,
    }
}

fn changes(xy: &str) -> (Option<Change>, Option<Change>) {
    let mut letters = xy.chars();
    let mut next = || letters.next().and_then(Change::from_letter);
    (next(), next())
}

impl Status {
    /// Reads `git status --porcelain=v2 --branch --show-stash -z`.
    pub(crate) fn parse(output: &str) -> Self {
        let mut status = Self::default();
        let mut counted = false;
        let mut entries = output.split('\0');
        while let Some(entry) = entries.next() {
            if let Some(header) = entry.strip_prefix("# ") {
                counted |= status.header(header);
                continue;
            }
            let Some((kind, rest)) = entry.split_once(' ') else {
                continue;
            };
            let file = match kind {
                "1" => ordinary(rest),
                "2" => renamed(rest, entries.next()),
                "u" => unmerged(rest),
                "?" => Some(File {
                    path: rest.to_owned(),
                    from: None,
                    staged: None,
                    unstaged: Some(Change::Untracked),
                    conflict: None,
                    submodule: false,
                }),
                _ => None,
            };
            status.files.extend(file);
        }
        status.upstream_gone = status.upstream.is_some() && !counted && status.head.is_some();
        status.files.sort_by(|a, b| a.path.cmp(&b.path));
        status.more = status.files.len() > MAX_FILES;
        status.files.truncate(MAX_FILES);
        status
    }

    /// Reads a header; `true` when it was the count of commits.
    fn header(&mut self, header: &str) -> bool {
        let Some((name, value)) = header.split_once(' ') else {
            return false;
        };
        match name {
            "branch.oid" if value != "(initial)" => self.head = Some(value.to_owned()),
            "branch.head" if value != "(detached)" => self.branch = Some(value.to_owned()),
            "branch.upstream" => self.upstream = Some(value.to_owned()),
            "branch.ab" => {
                let mut counts = value
                    .split(' ')
                    .map(|n| n.trim_start_matches(['+', '-']).parse().unwrap_or(0));
                self.ahead = counts.next().unwrap_or(0);
                self.behind = counts.next().unwrap_or(0);
                return true;
            }
            "stash" => self.stashes = value.parse().unwrap_or(0),
            _ => {}
        }
        false
    }

    /// Whether any file is in conflict.
    #[must_use]
    pub fn conflicted(&self) -> bool {
        self.files.iter().any(|f| f.conflict.is_some())
    }
}

/// `<XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>`
fn ordinary(rest: &str) -> Option<File> {
    let mut fields = rest.splitn(8, ' ');
    let (staged, unstaged) = changes(fields.next()?);
    let submodule = fields.next()?.starts_with('S');
    Some(File {
        path: fields.nth(5)?.to_owned(),
        from: None,
        staged,
        unstaged,
        conflict: None,
        submodule,
    })
}

/// `<XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>`, then the old path.
fn renamed(rest: &str, from: Option<&str>) -> Option<File> {
    let mut fields = rest.splitn(9, ' ');
    let (staged, unstaged) = changes(fields.next()?);
    let submodule = fields.next()?.starts_with('S');
    Some(File {
        path: fields.nth(6)?.to_owned(),
        from: from.map(str::to_owned),
        staged,
        unstaged,
        conflict: None,
        submodule,
    })
}

/// `<XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>`
fn unmerged(rest: &str) -> Option<File> {
    let mut fields = rest.splitn(10, ' ');
    let xy = fields.next()?;
    let submodule = fields.next()?.starts_with('S');
    Some(File {
        path: fields.nth(7)?.to_owned(),
        from: None,
        staged: None,
        unstaged: None,
        conflict: Some(conflict(xy)),
        submodule,
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    const ZERO: &str = "0000000000000000000000000000000000000000";

    #[test]
    fn headers_say_where_the_branch_is() {
        for (output, branch, head, upstream, gone, counts) in [
            (
                "# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0# stash 3\0",
                Some("main"), Some("abc"), Some("origin/main"), false, (2, 1, 3),
            ),
            ("# branch.oid (initial)\0# branch.head main\0", Some("main"), None, None, false, (0, 0, 0)),
            ("# branch.oid abc\0# branch.head (detached)\0", None, Some("abc"), None, false, (0, 0, 0)),
            (
                "# branch.oid abc\0# branch.head old\0# branch.upstream origin/old\0",
                Some("old"), Some("abc"), Some("origin/old"), true, (0, 0, 0),
            ),
            (
                "# branch.oid (initial)\0# branch.head main\0# branch.upstream origin/main\0",
                Some("main"), None, Some("origin/main"), false, (0, 0, 0),
            ),
        ] {
            let status = Status::parse(output);
            assert_eq!(status.branch.as_deref(), branch, "{output}");
            assert_eq!(status.head.as_deref(), head);
            assert_eq!(status.upstream.as_deref(), upstream);
            assert_eq!(status.upstream_gone, gone, "{output}");
            assert_eq!((status.ahead, status.behind, status.stashes), counts);
        }
    }

    #[test]
    fn every_kind_of_entry_is_a_file() {
        let output = [
            format!("1 .M N... 100644 100644 100644 {ZERO} {ZERO} app/with space.php"),
            format!("1 AM N... 000000 100644 100644 {ZERO} {ZERO} new.php"),
            format!("1 D. N... 100644 000000 000000 {ZERO} {ZERO} gone.php"),
            format!("1 .M SC.. 160000 160000 160000 {ZERO} {ZERO} vendor/module"),
            format!("2 R. N... 100644 100644 100644 {ZERO} {ZERO} R97 z.php"),
            "a.php".to_owned(),
            format!("u UU N... 100644 100644 100644 100644 {ZERO} {ZERO} {ZERO} both.php"),
            format!("u DU N... 100644 000000 100644 100644 {ZERO} {ZERO} {ZERO} deleted here.php"),
            "? notes – draft.txt".to_owned(),
            "! ignored".to_owned(),
        ]
        .join("\0");
        let status = Status::parse(&output);
        let find = |path: &str| status.files.iter().find(|f| f.path == path).unwrap();
        assert_eq!(status.files.len(), 8);
        assert_eq!(find("app/with space.php").unstaged, Some(Change::Modified));
        assert_eq!(find("app/with space.php").staged, None);
        assert_eq!(find("new.php").staged, Some(Change::Added));
        assert_eq!(find("new.php").unstaged, Some(Change::Modified));
        assert_eq!(find("gone.php").staged, Some(Change::Deleted));
        assert!(find("vendor/module").submodule);
        assert_eq!(find("z.php").from.as_deref(), Some("a.php"));
        assert_eq!(find("z.php").staged, Some(Change::Renamed));
        assert_eq!(find("both.php").conflict, Some(Conflict::BothModified));
        assert_eq!(
            find("deleted here.php").conflict,
            Some(Conflict::DeletedByUs)
        );
        assert_eq!(find("notes – draft.txt").unstaged, Some(Change::Untracked));
        assert!(status.conflicted());
    }

    #[test]
    fn a_cut_entry_is_left_out_and_a_flood_is_cut() {
        assert!(Status::parse("1 .M N... 100644").files.is_empty());
        assert!(Status::parse("2 R.").files.is_empty());
        let flood: String = vec!["? x\0"; MAX_FILES + 1].concat();
        let status = Status::parse(&flood);
        assert!(status.more);
        assert_eq!(status.files.len(), MAX_FILES);
    }
}
