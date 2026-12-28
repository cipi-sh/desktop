//! The PHP version chosen for one terminal (`cipi-local use 8.3 --terminal`).
//!
//! A terminal is a Unix session: every window, tab, pane or SSH login starts its
//! own, and every command run in it belongs to it, so the choice needs neither a
//! shell function nor an environment variable and applies from the next command.
//! It is one small file per session, `{state}/terminals/<session id>`, holding the
//! version and when the session's first process started. That second line is what
//! tells a session apart from a later one the system gave the same id to, so a
//! choice ends with its terminal even though nothing deletes the file at that
//! moment. Files of ended sessions are swept the next time a choice is made.
//!
//! Unix-only.

use std::path::{Path, PathBuf};

use cipi_core::PhpVersion;
use cipi_platform::PlatformDirs;

/// The terminal this process runs in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Terminal {
    /// The session id: the process id of the session's first process.
    session: i32,
}

impl Terminal {
    /// The current terminal, or `None` when the process has no session of its
    /// own to go by (some containers report session `0`).
    #[must_use]
    pub fn current() -> Option<Self> {
        let session = nix::unistd::getsid(None).ok()?.as_raw();
        (session > 0).then_some(Self { session })
    }

    fn file(self, dirs: &PlatformDirs) -> PathBuf {
        folder(dirs).join(self.session.to_string())
    }

    /// The version chosen for this terminal, if any. Reads one file, and looks at
    /// the session's first process only when that file exists.
    #[must_use]
    pub fn version(self, dirs: &PlatformDirs) -> Option<PhpVersion> {
        let (version, started) = read(&self.file(dirs))?;
        (process_started(self.session)? == started).then_some(version)
    }

    /// Choose `version` for this terminal.
    ///
    /// # Errors
    ///
    /// Returns the I/O error when the choice can't be written, or when the system
    /// won't say when this session started.
    pub fn choose(self, dirs: &PlatformDirs, version: PhpVersion) -> std::io::Result<()> {
        let started = process_started(self.session)
            .ok_or_else(|| std::io::Error::other(crate::t!("cli-php-terminal-unknown-session")))?;
        let folder = folder(dirs);
        std::fs::create_dir_all(&folder)?;
        sweep(&folder);
        std::fs::write(self.file(dirs), format!("{version}\n{started}\n"))
    }

    /// Go back to the folder's site and the global default. Not having chosen a
    /// version is fine.
    ///
    /// # Errors
    ///
    /// Returns the I/O error when an existing choice can't be removed.
    pub fn clear(self, dirs: &PlatformDirs) -> std::io::Result<()> {
        match std::fs::remove_file(self.file(dirs)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }
}

fn folder(dirs: &PlatformDirs) -> PathBuf {
    dirs.state.join("terminals")
}

/// The version and start time in a choice file, or `None` when it is missing or
/// not one of ours.
fn read(file: &Path) -> Option<(PhpVersion, String)> {
    let text = std::fs::read_to_string(file).ok()?;
    let (version, started) = text.split_once('\n')?;
    let started = started.trim();
    if started.is_empty() {
        return None;
    }
    Some((version.trim().parse().ok()?, started.to_owned()))
}

/// Remove the choices of sessions that have ended. Best-effort.
fn sweep(folder: &Path) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(session) = name.to_str().and_then(|n| n.parse::<i32>().ok()) else {
            continue;
        };
        let alive = read(&entry.path())
            .is_some_and(|(_, started)| process_started(session).is_some_and(|s| s == started));
        if !alive {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// When process `pid` started, in a form that only has to compare equal for the
/// same process: the boot and the clock ticks since it.
#[cfg(target_os = "linux")]
fn process_started(pid: i32) -> Option<String> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let ticks = started_ticks(&stat)?;
    let boot = std::fs::read_to_string("/proc/sys/kernel/random/boot_id").ok()?;
    Some(format!("{} {ticks}", boot.trim()))
}

/// Field 22 of `/proc/<pid>/stat`. The second field is the command in
/// parentheses, which may itself hold spaces and parentheses, so counting starts
/// after the last one.
#[cfg(target_os = "linux")]
fn started_ticks(stat: &str) -> Option<&str> {
    let (_, rest) = stat.rsplit_once(')')?;
    rest.split_whitespace().nth(19)
}

/// When process `pid` started, as `ps` prints it. Language and time zone are
/// fixed so that the same process always reads the same.
#[cfg(not(target_os = "linux"))]
fn process_started(pid: i32) -> Option<String> {
    let out = std::process::Command::new("/bin/ps")
        .args(["-o", "lstart=", "-p", &pid.to_string()])
        .env("LC_ALL", "C")
        .env("TZ", "UTC")
        .output()
        .ok()?;
    let started = String::from_utf8(out.stdout).ok()?;
    let started = started.split_whitespace().collect::<Vec<_>>().join(" ");
    (out.status.success() && !started.is_empty()).then_some(started)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic)]
mod tests {
    use super::*;

    fn dirs_at(tmp: &Path) -> PlatformDirs {
        PlatformDirs {
            config: tmp.join("c"),
            data: tmp.join("d"),
            state: tmp.join("s"),
            cache: tmp.join("ca"),
            runtime: tmp.join("r"),
        }
    }

    /// A terminal whose first process is this test, so it is always alive.
    fn alive() -> Terminal {
        Terminal {
            session: i32::try_from(std::process::id()).unwrap(),
        }
    }

    #[test]
    fn a_choice_is_read_back_until_it_is_cleared() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        let terminal = alive();
        assert_eq!(terminal.version(&dirs), None);
        terminal.choose(&dirs, PhpVersion::new(8, 3)).unwrap();
        assert_eq!(terminal.version(&dirs), Some(PhpVersion::new(8, 3)));
        terminal.choose(&dirs, PhpVersion::new(7, 4)).unwrap();
        assert_eq!(terminal.version(&dirs), Some(PhpVersion::new(7, 4)));
        terminal.clear(&dirs).unwrap();
        assert_eq!(terminal.version(&dirs), None);
        terminal.clear(&dirs).unwrap();
    }

    #[test]
    fn a_choice_does_not_reach_another_terminal() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        alive().choose(&dirs, PhpVersion::new(8, 3)).unwrap();
        let parent = Terminal {
            session: nix::unistd::getppid().as_raw(),
        };
        assert_eq!(parent.version(&dirs), None);
    }

    /// The system can give a new session the id of one that ended.
    #[test]
    fn a_choice_left_by_an_earlier_session_with_the_same_id_is_ignored() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        let terminal = alive();
        std::fs::create_dir_all(folder(&dirs)).unwrap();
        for text in ["8.3\nanother time\n", "8.3\n", "8.3", "", "nonsense\nx\n"] {
            std::fs::write(terminal.file(&dirs), text).unwrap();
            assert_eq!(terminal.version(&dirs), None, "{text:?}");
        }
    }

    #[test]
    fn choosing_sweeps_the_choices_of_ended_terminals_only() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        let folder = folder(&dirs);
        std::fs::create_dir_all(&folder).unwrap();
        let ended = folder.join("999999999");
        let foreign = folder.join("notes.txt");
        std::fs::write(&ended, "8.3\nlong ago\n").unwrap();
        std::fs::write(&foreign, "mine").unwrap();
        let other = Terminal {
            session: nix::unistd::getppid().as_raw(),
        };
        other.choose(&dirs, PhpVersion::new(8, 2)).unwrap();
        alive().choose(&dirs, PhpVersion::new(8, 3)).unwrap();
        assert!(!ended.exists());
        assert!(foreign.exists());
        assert_eq!(other.version(&dirs), Some(PhpVersion::new(8, 2)));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn started_ticks_survives_a_command_with_spaces_and_parentheses() {
        let stat = "42 (a) b (c) S 1 42 42 34816 42 4194560 1 2 3 4 5 6 7 8 20 0 1 0 987654 1 2";
        assert_eq!(started_ticks(stat), Some("987654"));
        assert_eq!(started_ticks("42 (cut"), None);
    }
}
