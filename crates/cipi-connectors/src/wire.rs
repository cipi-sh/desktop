use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use crate::error::ConnectorsError;
use crate::php::Php;

/// The host, passed to PHP as code: see the file.
const HOST: &str = include_str!("../host/host.php");

/// How much of what PHP says on standard error is kept.
const KEPT: usize = 4096;

/// Why there is no answer.
#[derive(Debug, PartialEq, Eq)]
pub enum Broken {
    /// The host ended, with what it said last.
    Ended(String),
    /// It is still at it.
    TimedOut,
}

/// A running host: a line goes in, a line comes out.
pub trait Wire: Send {
    /// Sends one line, without its end.
    fn send(&mut self, line: String) -> Result<(), Broken>;

    /// The next line that comes out.
    fn receive(&mut self, timeout: Duration) -> Result<String, Broken>;
}

/// Starts hosts. Tests put a fake one here.
pub trait Launcher: Send + Sync {
    /// Starts one more host.
    fn launch(&self) -> Result<Box<dyn Wire>, ConnectorsError>;
}

/// Runs the package with PHP.
pub struct PhpLauncher {
    /// The package `cipi/connectors`, with its dependencies.
    pub package: PathBuf,
    /// Finds the PHP each time: one may be installed, or go, while the app runs.
    pub php: Box<dyn Fn() -> Option<Php> + Send + Sync>,
    /// Where the certificate authorities may be that PHP trusts, the first one
    /// there is taken. Cipi's PHP knows none itself.
    pub authorities: Vec<PathBuf>,
}

/// What of the app's environment PHP gets to see.
const ENVIRONMENT: [&str; 13] = [
    "PATH",
    "HOME",
    "TMPDIR",
    "LANG",
    "SSL_CERT_FILE",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
];

impl PhpLauncher {
    fn arguments(&self, php: &Php) -> Vec<OsString> {
        let mut out: Vec<OsString> = Vec::new();
        if php.built_in {
            out.push("-n".into());
        }
        let mut settings = vec![
            "memory_limit=512M".to_owned(),
            "display_errors=stderr".to_owned(),
            "log_errors=0".to_owned(),
            "html_errors=0".to_owned(),
            // An error says where it happened, never with which values.
            "zend.exception_ignore_args=1".to_owned(),
        ];
        let authorities = self.authorities.iter().find(|file| file.is_file());
        if let (true, Some(file)) = (php.built_in, authorities) {
            let file = file.display();
            settings.push(format!("openssl.cafile=\"{file}\""));
            settings.push(format!("curl.cainfo=\"{file}\""));
        }
        for setting in settings {
            out.push("-d".into());
            out.push(setting.into());
        }
        out.push("-r".into());
        out.push(HOST.trim_start_matches("<?php").into());
        out.push("--".into());
        out.push(self.package.clone().into());
        out
    }
}

impl Launcher for PhpLauncher {
    fn launch(&self) -> Result<Box<dyn Wire>, ConnectorsError> {
        if !crate::php::is_package(&self.package) {
            return Err(ConnectorsError::NotBundled);
        }
        let php = (self.php)().ok_or(ConnectorsError::NoPhp)?;
        let mut command = Command::new(&php.binary);
        command
            .args(self.arguments(&php))
            .current_dir(&self.package)
            .env_clear();
        for name in ENVIRONMENT {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        let process = Process::start(command).map_err(|e| ConnectorsError::Start(e.to_string()))?;
        Ok(Box::new(process))
    }
}

/// A PHP process. Its pipes have a thread each, so that no write and no read
/// can hold the app longer than it wants to wait.
struct Process {
    child: Child,
    to: Sender<String>,
    from: Receiver<String>,
    said: Arc<Mutex<Vec<u8>>>,
}

impl Process {
    fn start(mut command: Command) -> std::io::Result<Self> {
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let (to, requests) = channel::<String>();
        let (answers, from) = channel::<String>();
        if let Some(mut stdin) = child.stdin.take() {
            std::thread::spawn(move || {
                for line in requests {
                    if stdin.write_all(line.as_bytes()).is_err()
                        || stdin.write_all(b"\n").is_err()
                        || stdin.flush().is_err()
                    {
                        return;
                    }
                }
            });
        }
        if let Some(stdout) = child.stdout.take() {
            std::thread::spawn(move || {
                let mut lines = BufReader::new(stdout);
                let mut line = Vec::new();
                while matches!(lines.read_until(b'\n', &mut line), Ok(n) if n > 0) {
                    if answers
                        .send(String::from_utf8_lossy(&line).into_owned())
                        .is_err()
                    {
                        return;
                    }
                    line.clear();
                }
            });
        }
        let said = Arc::new(Mutex::new(Vec::new()));
        if let Some(mut stderr) = child.stderr.take() {
            let said = Arc::clone(&said);
            std::thread::spawn(move || {
                let mut chunk = [0_u8; 1024];
                while let Ok(n @ 1..) = stderr.read(&mut chunk) {
                    let mut kept = said.lock().unwrap_or_else(PoisonError::into_inner);
                    let room = KEPT.saturating_sub(kept.len());
                    kept.extend(chunk.iter().take(n.min(room)));
                }
            });
        }
        Ok(Self {
            child,
            to,
            from,
            said,
        })
    }

    /// The first line PHP said, for someone to look up.
    fn ended(&self) -> Broken {
        let said = self.said.lock().unwrap_or_else(PoisonError::into_inner);
        let text = String::from_utf8_lossy(&said);
        let line = text.lines().map(str::trim).find(|l| !l.is_empty());
        Broken::Ended(line.unwrap_or_default().chars().take(300).collect())
    }
}

impl Wire for Process {
    fn send(&mut self, line: String) -> Result<(), Broken> {
        self.to.send(line).map_err(|_| self.ended())
    }

    fn receive(&mut self, timeout: Duration) -> Result<String, Broken> {
        match self.from.recv_timeout(timeout) {
            Ok(line) => Ok(line),
            Err(RecvTimeoutError::Timeout) => Err(Broken::TimedOut),
            Err(RecvTimeoutError::Disconnected) => {
                let _ = self.child.wait();
                Err(self.ended())
            }
        }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn shell(script: &str) -> Process {
        let mut command = Command::new("sh");
        command.args(["-c", script]);
        Process::start(command).unwrap()
    }

    #[test]
    fn lines_go_in_and_come_out() {
        let mut p = shell("while read -r l; do echo \"got $l\"; done");
        for word in ["one", "two"] {
            p.send(word.to_owned()).unwrap();
            assert_eq!(
                p.receive(Duration::from_secs(5)).unwrap(),
                format!("got {word}\n")
            );
        }
    }

    #[test]
    fn an_end_says_why_and_a_wait_ends() {
        let mut p = shell("echo; echo 'PHP Fatal error: no' >&2");
        assert_eq!(p.receive(Duration::from_secs(5)).unwrap(), "\n");
        let ended = p.receive(Duration::from_secs(5)).unwrap_err();
        assert!(
            matches!(ended, Broken::Ended(ref why) if why == "PHP Fatal error: no" || why.is_empty())
        );
        let mut slow = shell("sleep 30");
        assert_eq!(
            slow.receive(Duration::from_millis(50)).unwrap_err(),
            Broken::TimedOut
        );
    }

    #[test]
    fn php_gets_code_and_settings_but_nothing_secret() {
        let dir = tempfile::tempdir().unwrap();
        let authorities = dir.path().join("cacert.pem");
        std::fs::write(&authorities, "").unwrap();
        let launcher = PhpLauncher {
            package: PathBuf::from("/app/connectors"),
            php: Box::new(|| None),
            authorities: vec![dir.path().join("none.pem"), authorities],
        };
        let php = |built_in| Php {
            binary: PathBuf::from("php"),
            version: String::new(),
            built_in,
        };
        let text = |args: Vec<OsString>| -> Vec<String> {
            args.iter()
                .map(|a| a.to_string_lossy().into_owned())
                .collect()
        };
        let ours = text(launcher.arguments(&php(true)));
        assert_eq!(ours.first().unwrap(), "-n");
        assert!(ours.iter().any(|a| a.starts_with("curl.cainfo=\"/")));
        assert_eq!(ours.last().unwrap(), "/app/connectors");
        assert!(!ours.iter().any(|a| a.contains("<?php")));
        let other = text(launcher.arguments(&php(false)));
        assert!(!other
            .iter()
            .any(|a| a == "-n" || a.starts_with("curl.cainfo")));
    }

    #[test]
    fn a_build_without_the_package_says_so() {
        let launcher = PhpLauncher {
            package: PathBuf::from("/nowhere"),
            php: Box::new(|| None),
            authorities: Vec::new(),
        };
        assert!(matches!(
            launcher.launch(),
            Err(ConnectorsError::NotBundled)
        ));
    }
}
