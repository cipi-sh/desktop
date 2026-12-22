//! `cipid` entry point. Parses CLI args, installs tracing, runs the
//! tokio runtime, and translates `DaemonError` into a sysexits-style
//! exit code.

use std::process::ExitCode;
use std::time::Duration;

use clap::Parser;

use cipi_platform::{ActivePaths, Paths};
use cipid::args::{Cli, Command, ServeArgs};
use cipid::{error, run, tracing_init, Outcome};

/// How long tearing down the runtime waits for blocking-pool work (a stalled
/// log copy, say) before abandoning it, so shutdown and restart never hang.
const RUNTIME_TEARDOWN: Duration = Duration::from_secs(5);

fn main() -> ExitCode {
    let cli = Cli::parse();
    if cli.pkg_format {
        println!("{}", pkg_format_str());
        return ExitCode::SUCCESS;
    }
    let Command::Serve(args) = cli
        .command
        .unwrap_or_else(|| Command::Serve(ServeArgs::default()));

    let log_dir = resolve_log_dir();
    let log_guard = tracing_init::init(args.verbose, log_dir.as_deref());

    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(r) => r,
        Err(e) => {
            tracing::error!(error = %e, "cipid: cannot build tokio runtime");
            return ExitCode::from(70);
        }
    };

    let outcome = runtime.block_on(run(args));
    runtime.shutdown_timeout(RUNTIME_TEARDOWN);
    match outcome {
        Ok(Outcome::Exit) => ExitCode::SUCCESS,
        Ok(Outcome::Restart) => {
            tracing::info!("restarting daemon (re-exec)");
            drop(log_guard);
            match restart_in_place() {
                Ok(()) => unreachable!("exec replaces the process on success"),
                Err(e) => {
                    eprintln!("cipid: re-exec failed: {e}");
                    ExitCode::from(70)
                }
            }
        }
        Err(e) => {
            tracing::error!(error = %e, "cipid exiting with error");
            ExitCode::from(error::exit_code(&e))
        }
    }
}

/// The build's self-update package format as a stable lowercase string
/// (`"pacman"` under the `pacman` feature, `"rpm"` under the `rpm` feature, else
/// `"deb"`; `"tarball"` is never compiled in and only completes the match). Used by the hidden `--pkg-format` diagnostic the release pipeline
/// asserts on.
fn pkg_format_str() -> &'static str {
    match cipi_update::PkgFormat::current() {
        cipi_update::PkgFormat::Pacman => "pacman",
        cipi_update::PkgFormat::Rpm => "rpm",
        cipi_update::PkgFormat::Deb => "deb",
        cipi_update::PkgFormat::Tarball => "tarball",
    }
}

/// Resolve `{cache}/` for the daemon log and ensure it exists. Returns `None`
/// (→ stderr-only logging) if dirs can't be resolved or the directory can't be
/// created - logging must never be a hard failure for the daemon.
fn resolve_log_dir() -> Option<std::path::PathBuf> {
    let dirs = match ActivePaths::new().resolve() {
        Ok(d) => d,
        Err(e) => {
            eprintln!("cipid: cannot resolve cache dir for logging: {e}");
            return None;
        }
    };
    if let Err(e) = std::fs::create_dir_all(&dirs.cache) {
        eprintln!("cipid: cannot create log dir {}: {e}", dirs.cache.display());
        return None;
    }
    Some(dirs.cache)
}

/// Re-exec this binary in place with the original argv (same PID). On success
/// the process image is replaced and this never returns; an `Err` means the
/// `exec` failed. The path comes from `install_mode::current_exe`, so after an
/// update or package upgrade renamed a new binary over this one, the restart
/// loads the new file rather than failing on Linux's `"<path> (deleted)"`.
/// Unix-only - the daemon refuses `RestartDaemon` elsewhere, so
/// `Outcome::Restart` is unreachable on non-Unix.
#[cfg(unix)]
fn restart_in_place() -> std::io::Result<()> {
    use std::os::unix::process::CommandExt;
    let exe = cipi_platform::install_mode::current_exe()?;
    let args: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
    Err(std::process::Command::new(exe).args(args).exec())
}

#[cfg(not(unix))]
fn restart_in_place() -> std::io::Result<()> {
    Err(std::io::Error::other(
        "daemon restart is not supported on this platform",
    ))
}
