use std::ffi::{OsStr, OsString};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use crate::GitError;

/// How long a command that only reads may take.
const LOOK_LIMIT: Duration = Duration::from_secs(60);

/// How long one that changes something may take. A commit can wait for a
/// passphrase, a push for slow hooks.
const ACT_LIMIT: Duration = Duration::from_secs(10 * 60);

/// Cloning can take as long as the network needs.
const CLONE_LIMIT: Duration = Duration::from_secs(2 * 60 * 60);

/// More output than this is cut: no screen shows it, and a repository must not
/// be able to fill the memory.
const MAX_OUTPUT: usize = 24 * 1024 * 1024;

/// How often a running command is checked for its end, its limit and a cancel.
const TICK: Duration = Duration::from_millis(40);

/// Paths are names, never patterns. In the environment rather than on the
/// command line, and only where paths are given: hooks inherit it.
const LITERAL: (&str, &str) = ("GIT_LITERAL_PATHSPECS", "1");

/// What makes looking at a repository safe: nothing its configuration names is
/// run, and nothing is written to it.
const LOOKING: &[&str] = &[
    "--no-optional-locks",
    "-c",
    "core.quotePath=false",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    "log.showSignature=false",
    "-c",
    "safe.bareRepository=explicit",
];

/// One git command.
#[derive(Debug, Clone)]
pub struct Call {
    /// Where it runs.
    pub dir: PathBuf,
    /// Its arguments, global options included.
    pub args: Vec<OsString>,
    /// What it reads on standard input.
    pub stdin: Option<Vec<u8>>,
    /// What is added to its environment.
    pub env: Vec<(String, String)>,
    /// When it is stopped.
    pub limit: Duration,
}

impl Call {
    fn new(dir: &Path, limit: Duration) -> Self {
        Self {
            dir: dir.to_path_buf(),
            args: vec!["--no-pager".into()],
            stdin: None,
            env: Vec::new(),
            limit,
        }
    }

    /// A command that only reads. It cannot run anything the repository's own
    /// configuration names, nor fetch what a partial clone is missing.
    #[must_use]
    pub fn look(dir: &Path) -> Self {
        let mut call = Self::new(dir, LOOK_LIMIT);
        call.args.extend(LOOKING.iter().map(OsString::from));
        call.set(("GIT_ALLOW_PROTOCOL", "none"));
        call.set(("GIT_NO_LAZY_FETCH", "1"));
        call.set(LITERAL);
        call
    }

    fn set(&mut self, (name, value): (&str, &str)) {
        self.env.push((name.to_owned(), value.to_owned()));
    }

    /// Settings that win over every file. They travel in the environment, as
    /// `-c` cannot name every key a repository can make up.
    #[must_use]
    pub fn settings(mut self, settings: &[(String, String)]) -> Self {
        if settings.is_empty() {
            return self;
        }
        self.set(("GIT_CONFIG_COUNT", &settings.len().to_string()));
        for (i, (key, value)) in settings.iter().enumerate() {
            self.set((&format!("GIT_CONFIG_KEY_{i}"), key));
            self.set((&format!("GIT_CONFIG_VALUE_{i}"), value));
        }
        self
    }

    /// A command the user asked for.
    #[must_use]
    pub fn act(dir: &Path) -> Self {
        Self::new(dir, ACT_LIMIT)
    }

    /// Like [`Call::act`], with the time a clone may need.
    #[must_use]
    pub fn clone_into(dir: &Path) -> Self {
        Self::new(dir, CLONE_LIMIT)
    }

    /// Adds arguments.
    #[must_use]
    pub fn args<S: AsRef<OsStr>>(mut self, args: impl IntoIterator<Item = S>) -> Self {
        self.args
            .extend(args.into_iter().map(|a| a.as_ref().to_owned()));
        self
    }

    /// Gives it something to read.
    #[must_use]
    pub fn stdin(mut self, bytes: Vec<u8>) -> Self {
        self.stdin = Some(bytes);
        self
    }

    /// Takes every path as a name, never as a pattern.
    #[must_use]
    pub fn literal(mut self) -> Self {
        self.set(LITERAL);
        self
    }

    /// Names one file, for the commands that do not read names from standard
    /// input.
    #[must_use]
    pub fn path(self, path: &str) -> Self {
        self.literal().args(["--", path])
    }

    /// Names the files it works on, however many and however they are called:
    /// they travel on standard input.
    #[must_use]
    pub fn paths<S: AsRef<str>>(self, paths: &[S]) -> Self {
        let mut list = Vec::new();
        for path in paths {
            list.extend_from_slice(path.as_ref().as_bytes());
            list.push(0);
        }
        self.literal()
            .args(["--pathspec-from-file=-", "--pathspec-file-nul"])
            .stdin(list)
    }
}

/// What a command answered.
#[derive(Debug, Clone, Default)]
pub struct Output {
    /// Its exit code, 128 or more when a signal ended it.
    pub code: i32,
    /// Its standard output.
    pub stdout: Vec<u8>,
    /// Its standard error.
    pub stderr: Vec<u8>,
    /// Its output was longer than what is kept.
    pub cut: bool,
}

impl Output {
    /// Its standard output as text.
    #[must_use]
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.stdout).into_owned()
    }

    /// The output if it went well, else why it did not.
    pub fn ok(self) -> Result<Self, GitError> {
        if self.code == 0 {
            Ok(self)
        } else {
            Err(GitError::from_output(&self))
        }
    }
}

/// Follows a command while it runs.
pub trait Watch: Sync {
    /// A line of progress.
    fn progress(&self, _line: &str) {}

    /// Whether the user gave up on it.
    fn cancelled(&self) -> bool {
        false
    }
}

/// Nobody is watching.
#[derive(Debug, Clone, Copy)]
pub struct Quiet;

impl Watch for Quiet {}

/// Runs git.
pub trait Runner: Send + Sync {
    /// Runs one command to its end. A command that ran and failed is an
    /// [`Output`] with its code, not an error.
    fn run(&self, call: &Call, watch: &dyn Watch) -> Result<Output, GitError>;
}

/// The git installed on this computer.
#[derive(Debug, Clone)]
pub struct SystemGit {
    program: Option<PathBuf>,
    env: Vec<(OsString, OsString)>,
}

/// What a variable of another git command around us would change.
const INHERITED: &[&str] = &[
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_CONFIG",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_DIR",
    "GIT_EXTERNAL_DIFF",
    "GIT_INDEX_FILE",
    "GIT_NAMESPACE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_PREFIX",
    "GIT_WORK_TREE",
];

impl SystemGit {
    /// The `git` on `path`, for a user whose home is `home`: a repository is
    /// never looked for in the home folder itself or above it.
    #[must_use]
    pub fn new(path: &OsStr, home: Option<&Path>) -> Self {
        let mut env = vec![(OsString::from("PATH"), path.to_owned())];
        if let Some(home) = home {
            env.push(("GIT_CEILING_DIRECTORIES".into(), home.into()));
        }
        Self {
            program: find(path),
            env,
        }
    }

    /// Adds a variable to every command (tests keep the user's settings out).
    #[must_use]
    pub fn with_env(mut self, name: &str, value: impl Into<OsString>) -> Self {
        self.env.push((name.into(), value.into()));
        self
    }

    fn command(&self, program: &Path, call: &Call) -> Command {
        let mut command = Command::new(program);
        command.args(&call.args).current_dir(&call.dir);
        for name in INHERITED {
            command.env_remove(name);
        }
        command
            .envs(self.env.iter().map(|(k, v)| (k, v)))
            .env("LC_ALL", "C")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_EDITOR", "true")
            .env("GIT_SEQUENCE_EDITOR", "true")
            .env("GIT_MERGE_AUTOEDIT", "no")
            .env("GIT_PAGER", "cat")
            .envs(call.env.iter().map(|(k, v)| (k, v)))
            .stdin(if call.stdin.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        command
    }
}

/// Where `git` is on `path`. Looked up once, so that the program run does not
/// depend on how the system searches a changed `PATH`.
fn find(path: &OsStr) -> Option<PathBuf> {
    std::env::split_paths(path)
        .map(|dir| dir.join("git"))
        .find(|file| file.is_file() && !is_placeholder(file))
}

/// A Mac without the developer tools has a `/usr/bin/git` that only opens a
/// window to install them. Looking at a list must not do that, again and again.
fn is_placeholder(file: &Path) -> bool {
    let real = [
        "/Library/Developer/CommandLineTools/usr/bin/git",
        "/Applications/Xcode.app/Contents/Developer/usr/bin/git",
        "/var/db/xcode_select_link",
    ];
    cfg!(target_os = "macos")
        && file == Path::new("/usr/bin/git")
        && !real.iter().any(|path| Path::new(path).exists())
}

/// The `PATH` for git: the one of the app, after the folders a shell would have
/// put first. An app opened from the Finder or a launcher has none of them, and
/// they are where a newer git, `gh` and `gpg` usually are.
#[must_use]
pub fn search_path(current: Option<&OsStr>, home: Option<&Path>) -> OsString {
    let known: Vec<PathBuf> = current
        .map(|p| std::env::split_paths(p).collect())
        .unwrap_or_default();
    let usual = ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"]
        .iter()
        .map(PathBuf::from)
        .chain(home.map(|h| h.join(".local/bin")));
    let mut all: Vec<PathBuf> = usual.filter(|dir| !known.contains(dir)).collect();
    all.extend(known);
    for dir in ["/usr/bin", "/bin"].map(PathBuf::from) {
        if !all.contains(&dir) {
            all.push(dir);
        }
    }
    std::env::join_paths(all).unwrap_or_else(|_| "/usr/bin:/bin".into())
}

enum Heard {
    Out(Vec<u8>),
    Err(Vec<u8>),
}

fn forward(
    mut from: impl Read + Send + 'static,
    to: mpsc::Sender<Heard>,
    wrap: fn(Vec<u8>) -> Heard,
) {
    std::thread::spawn(move || {
        let mut buffer = vec![0; 64 * 1024];
        while let Ok(n) = from.read(&mut buffer) {
            let Some(chunk) = buffer.get(..n).filter(|c| !c.is_empty()) else {
                return;
            };
            if to.send(wrap(chunk.to_vec())).is_err() {
                return;
            }
        }
    });
}

/// Appends to `kept` up to the limit; `false` when something was left out.
fn keep(kept: &mut Vec<u8>, chunk: &[u8]) -> bool {
    let room = MAX_OUTPUT.saturating_sub(kept.len());
    let taken = chunk.get(..room.min(chunk.len())).unwrap_or(chunk);
    kept.extend_from_slice(taken);
    taken.len() == chunk.len()
}

/// Ends a command and what it started. Asked first, so that an unfinished clone
/// is cleaned up by git itself.
fn stop(child: &mut Child) {
    #[cfg(unix)]
    {
        use nix::sys::signal::{killpg, Signal};
        use nix::unistd::Pid;
        if let Ok(id) = i32::try_from(child.id()) {
            let group = Pid::from_raw(id);
            let _ = killpg(group, Signal::SIGTERM);
            let patience = Instant::now() + Duration::from_secs(3);
            while Instant::now() < patience {
                if matches!(child.try_wait(), Ok(Some(_)) | Err(_)) {
                    return;
                }
                std::thread::sleep(TICK);
            }
            let _ = killpg(group, Signal::SIGKILL);
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// The progress lines in `text`, which git separates with either of its line
/// ends, and what is left of the last one.
fn lines(pending: &mut String, chunk: &[u8], watch: &dyn Watch) {
    pending.push_str(&String::from_utf8_lossy(chunk));
    while let Some(end) = pending.find(['\n', '\r']) {
        let line: String = pending.drain(..=end).collect();
        let line = line.trim();
        if !line.is_empty() {
            watch.progress(line);
        }
    }
}

fn exit_code(status: std::process::ExitStatus) -> i32 {
    #[cfg(unix)]
    if let Some(signal) = std::os::unix::process::ExitStatusExt::signal(&status) {
        return 128 + signal;
    }
    status.code().unwrap_or(-1)
}

impl Runner for SystemGit {
    fn run(&self, call: &Call, watch: &dyn Watch) -> Result<Output, GitError> {
        if !call.dir.is_dir() {
            return Err(GitError::Missing(call.dir.clone()));
        }
        let program = self.program.as_deref().ok_or(GitError::NotInstalled)?;
        let mut child = self
            .command(program, call)
            .spawn()
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::NotFound => GitError::NotInstalled,
                _ => GitError::Io(e),
            })?;
        if let (Some(mut stdin), Some(bytes)) = (child.stdin.take(), call.stdin.clone()) {
            std::thread::spawn(move || {
                let _ = stdin.write_all(&bytes);
            });
        }
        let (tx, rx) = mpsc::channel();
        if let Some(out) = child.stdout.take() {
            forward(out, tx.clone(), Heard::Out);
        }
        if let Some(err) = child.stderr.take() {
            forward(err, tx.clone(), Heard::Err);
        }
        drop(tx);

        let deadline = Instant::now() + call.limit;
        let mut output = Output::default();
        let mut pending = String::new();
        let mut ended: Option<Instant> = None;
        loop {
            match rx.recv_timeout(TICK) {
                Ok(Heard::Out(chunk)) => {
                    if !keep(&mut output.stdout, &chunk) {
                        output.cut = true;
                    }
                }
                Ok(Heard::Err(chunk)) => {
                    lines(&mut pending, &chunk, watch);
                    keep(&mut output.stderr, &chunk);
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            if watch.cancelled() {
                stop(&mut child);
                return Err(GitError::Cancelled);
            }
            if Instant::now() > deadline {
                stop(&mut child);
                return Err(GitError::TimedOut);
            }
            // Something git left running (a credential cache, an agent) can keep
            // the pipes open long after git itself is done.
            if let Some(at) = ended {
                if at.elapsed() > Duration::from_millis(400) {
                    break;
                }
            } else if matches!(child.try_wait(), Ok(Some(_))) {
                ended = Some(Instant::now());
            }
        }
        output.code = exit_code(child.wait()?);
        Ok(output)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    #[test]
    fn the_folders_of_a_shell_come_first_once() {
        let home = Path::new("/Users/dev");
        for (current, expected) in [
            (
                Some("/usr/bin:/bin"),
                "/opt/homebrew/bin:/usr/local/bin:/opt/local/bin:/Users/dev/.local/bin:/usr/bin:/bin",
            ),
            (
                Some("/usr/bin:/opt/homebrew/bin"),
                "/usr/local/bin:/opt/local/bin:/Users/dev/.local/bin:/usr/bin:/opt/homebrew/bin:/bin",
            ),
            (
                None,
                "/opt/homebrew/bin:/usr/local/bin:/opt/local/bin:/Users/dev/.local/bin:/usr/bin:/bin",
            ),
        ] {
            let path = search_path(current.map(OsStr::new), Some(home));
            assert_eq!(path.to_str().unwrap(), expected);
        }
    }

    #[test]
    fn looking_runs_nothing_the_repository_names() {
        let call = Call::look(Path::new("/r")).args(["status"]);
        let args: Vec<_> = call.args.iter().map(|a| a.to_str().unwrap()).collect();
        for wanted in [
            "core.fsmonitor=false",
            "core.hooksPath=/dev/null",
            "--no-optional-locks",
        ] {
            assert!(args.contains(&wanted), "{wanted}");
        }
        assert!(call
            .env
            .contains(&("GIT_ALLOW_PROTOCOL".into(), "none".into())));
        assert_eq!(args.last(), Some(&"status"));
        let act = Call::act(Path::new("/r"));
        assert!(!act.args.iter().any(|a| a == "core.hooksPath=/dev/null"));
    }

    #[test]
    fn paths_travel_on_standard_input() {
        let call = Call::act(Path::new("/r"))
            .args(["add"])
            .paths(&["-n", "a b"]);
        assert_eq!(call.stdin.unwrap(), b"-n\0a b\0");
        assert!(!call.args.iter().any(|a| a == "-n"));
    }

    struct Lines(Mutex<Vec<String>>);
    impl Watch for Lines {
        fn progress(&self, line: &str) {
            self.0.lock().unwrap().push(line.to_owned());
        }
    }

    #[test]
    fn progress_comes_line_by_line() {
        let seen = Lines(Mutex::new(Vec::new()));
        let mut pending = String::new();
        lines(&mut pending, b"Receiving:  1%\rReceiv", &seen);
        lines(&mut pending, b"ing: 100%\ndone", &seen);
        assert_eq!(
            *seen.0.lock().unwrap(),
            ["Receiving:  1%", "Receiving: 100%"]
        );
        assert_eq!(pending, "done");
    }

    #[test]
    fn a_missing_git_is_told_apart() {
        let dir = tempfile::tempdir().unwrap();
        let git = SystemGit::new(OsStr::new("/nowhere"), None);
        let error = git.run(&Call::look(dir.path()), &Quiet).unwrap_err();
        assert!(matches!(error, GitError::NotInstalled));
        let git = SystemGit {
            program: Some("/nowhere/git".into()),
            ..git
        };
        let error = git.run(&Call::look(dir.path()), &Quiet).unwrap_err();
        assert!(matches!(error, GitError::NotInstalled));
    }

    #[cfg(unix)]
    #[test]
    fn a_command_nobody_wants_any_more_is_stopped() {
        struct GiveUp;
        impl Watch for GiveUp {
            fn cancelled(&self) -> bool {
                true
            }
        }
        let dir = tempfile::tempdir().unwrap();
        let sleep = SystemGit {
            program: Some("sleep".into()),
            env: Vec::new(),
        };
        let mut call = Call::act(dir.path());
        call.args = vec!["30".into()];
        let started = Instant::now();
        assert!(matches!(
            sleep.run(&call, &GiveUp),
            Err(GitError::Cancelled)
        ));
        call.limit = Duration::from_millis(1);
        assert!(matches!(sleep.run(&call, &Quiet), Err(GitError::TimedOut)));
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
