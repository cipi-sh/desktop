use serde::{Deserialize, Serialize};

use crate::diff::Change;

/// What a name on a commit is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RefKind {
    /// A branch here.
    Branch,
    /// A branch on a remote.
    Remote,
    /// A tag.
    Tag,
}

/// A name that points at a commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RefName {
    /// What it is.
    pub kind: RefKind,
    /// The name itself.
    pub name: String,
    /// It is the branch checked out.
    pub current: bool,
}

/// A commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Commit {
    /// Its full hash.
    pub hash: String,
    /// The commits before it: none for the first, two or more for a merge.
    pub parents: Vec<String>,
    /// Who wrote it.
    pub author: String,
    /// Their address.
    pub email: String,
    /// When, in Unix seconds.
    pub date: i64,
    /// The names pointing at it.
    pub refs: Vec<RefName>,
    /// The first line of its message.
    pub subject: String,
    /// The rest of it.
    pub body: String,
    /// Who committed it, when that is someone else.
    pub committer: Option<String>,
}

/// A file a commit or a range of them changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CommitFile {
    /// Where it is.
    pub path: String,
    /// Where it was.
    pub from: Option<String>,
    /// What happened to it.
    pub change: Change,
    /// Lines added.
    pub added: u32,
    /// Lines removed.
    pub removed: u32,
    /// It is not text.
    pub binary: bool,
}

/// A commit with what it changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CommitDetail {
    /// The commit.
    pub commit: Commit,
    /// The files it changed; a merge, against the branch it was made on.
    pub files: Vec<CommitFile>,
    /// It is on a remote already.
    pub pushed: bool,
}

/// Which commits to list.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct LogQuery {
    /// The branch or commit to start from; the one checked out when not said.
    pub from: Option<String>,
    /// Only messages with these words, or the commit of this hash.
    pub search: Option<String>,
    /// Only commits of this author.
    pub author: Option<String>,
    /// Only commits that changed this file or folder.
    pub path: Option<String>,
    /// How many to leave out first.
    pub skip: u32,
    /// How many to list.
    pub limit: u32,
}

/// Some commits of a list.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct LogPage {
    /// The commits, newest first.
    pub commits: Vec<Commit>,
    /// There are more after these.
    pub more: bool,
    /// The hashes of the ones on no remote yet.
    pub unpushed: Vec<String>,
}

/// The fields of a commit, each ended by a NUL. A NUL cannot be in any of them.
pub(crate) const FORMAT: &str = "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%D%x00%s%x00%b%x00%cn";

const FIELDS: usize = 9;

/// Reads `git log -z` with [`FORMAT`] and `--decorate=full`.
pub(crate) fn parse(output: &str) -> Vec<Commit> {
    let mut commits = Vec::new();
    let mut fields = output.split('\0');
    loop {
        let chunk: Vec<&str> = fields.by_ref().take(FIELDS).collect();
        let [hash, parents, author, email, date, refs, subject, body, committer] = chunk[..] else {
            return commits;
        };
        commits.push(Commit {
            hash: hash.trim_start().to_owned(),
            parents: parents.split_whitespace().map(str::to_owned).collect(),
            author: author.to_owned(),
            email: email.to_owned(),
            date: date.parse().unwrap_or(0),
            refs: refs.split(", ").filter_map(ref_name).collect(),
            subject: subject.to_owned(),
            body: body.trim().to_owned(),
            committer: (committer != author).then(|| committer.to_owned()),
        });
    }
}

/// `HEAD -> refs/heads/main`, `tag: refs/tags/v1`, `refs/remotes/origin/main`
fn ref_name(text: &str) -> Option<RefName> {
    let (current, text) = match text.strip_prefix("HEAD -> ") {
        Some(rest) => (true, rest),
        None => (false, text.strip_prefix("tag: ").unwrap_or(text)),
    };
    let kinds = [
        (RefKind::Branch, "refs/heads/"),
        (RefKind::Remote, "refs/remotes/"),
        (RefKind::Tag, "refs/tags/"),
    ];
    let (kind, name) = kinds
        .iter()
        .find_map(|(kind, prefix)| Some((*kind, text.strip_prefix(prefix)?)))?;
    (!name.ends_with("/HEAD")).then(|| RefName {
        kind,
        name: name.to_owned(),
        current,
    })
}

/// Reads `git diff --raw --numstat -z`: what happened to each file, then how
/// many lines.
pub(crate) fn parse_files(output: &str) -> Vec<CommitFile> {
    let mut files: Vec<CommitFile> = Vec::new();
    let mut fields = output.split('\0');
    while let Some(field) = fields.next() {
        if let Some(raw) = field.strip_prefix(':') {
            let letter = raw.rsplit(' ').next().and_then(|s| s.chars().next());
            let Some(change) = letter.and_then(Change::from_letter) else {
                continue;
            };
            let moved = matches!(change, Change::Renamed | Change::Copied);
            let from = if moved {
                fields.next().map(str::to_owned)
            } else {
                None
            };
            let Some(path) = fields.next() else { break };
            files.push(CommitFile {
                path: path.to_owned(),
                from,
                change,
                added: 0,
                removed: 0,
                binary: false,
            });
            continue;
        }
        let mut counts = field.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) =
            (counts.next(), counts.next(), counts.next())
        else {
            continue;
        };
        let path = if path.is_empty() {
            fields.nth(1).unwrap_or_default()
        } else {
            path
        };
        if let Some(file) = files.iter_mut().find(|f| f.path == path) {
            file.binary = added == "-";
            file.added = added.parse().unwrap_or(0);
            file.removed = removed.parse().unwrap_or(0);
        }
    }
    files
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn commits_carry_their_names_and_messages() {
        let output = [
            "aaa", "bbb ccc", "Alex", "alex@example.com", "1766000000",
            "HEAD -> refs/heads/main, tag: refs/tags/v1.0, refs/remotes/origin/main, refs/remotes/origin/HEAD, refs/stash",
            "Merge carts", "Two lines\nof body\n", "Alex",
            "bbb", "", "Sam", "sam@example.com", "x", "", "First", "", "Robot",
            "",
        ]
        .join("\0");
        let commits = parse(&output);
        assert_eq!(commits.len(), 2);
        let first = &commits[0];
        assert_eq!(first.parents, ["bbb", "ccc"]);
        assert_eq!(first.body, "Two lines\nof body");
        assert_eq!(first.committer, None);
        let names: Vec<_> = first
            .refs
            .iter()
            .map(|r| (r.kind, r.name.as_str(), r.current))
            .collect();
        assert_eq!(
            names,
            [
                (RefKind::Branch, "main", true),
                (RefKind::Tag, "v1.0", false),
                (RefKind::Remote, "origin/main", false)
            ]
        );
        assert_eq!(commits[1].date, 0);
        assert!(commits[1].parents.is_empty() && commits[1].refs.is_empty());
        assert_eq!(commits[1].committer.as_deref(), Some("Robot"));
    }

    #[test]
    fn files_get_their_counts() {
        let output = [
            ":100644 100644 a b M",
            "app/a.php",
            ":100644 100644 a b R090",
            "old.php",
            "new.php",
            ":000000 100644 0 b A",
            "logo.png",
            "3\t1\tapp/a.php",
            "1\t0\t",
            "old.php",
            "new.php",
            "-\t-\tlogo.png",
            "",
        ]
        .join("\0");
        let files = parse_files(&output);
        assert_eq!(files.len(), 3);
        assert_eq!((files[0].added, files[0].removed), (3, 1));
        assert_eq!(files[1].from.as_deref(), Some("old.php"));
        assert_eq!((files[1].change, files[1].added), (Change::Renamed, 1));
        assert!(files[2].binary);
        assert!(parse_files("").is_empty());
    }
}
