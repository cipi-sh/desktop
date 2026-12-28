//! `laravel` multi-call shim.
//!
//! `{data}/bin/laravel` is a symlink to *this* `cipi-local` binary. When invoked under
//! that name (detected from `argv[0]` before clap), cipi execs the managed
//! Laravel installer under the PHP a bare `php` would run here (see
//! [`crate::php_choice`]) - `php …/tools/laravel/bin/laravel <args…>`. Unix-only. The daemon's
//! own site-creation handler does **not** use this shim (it pins a specific PHP
//! per job); this is purely for terminal use of `laravel new`.
//!
//! Like the `php` shim, it points `PHPRC` at that version's CLI ini
//! (`php-cli-<minor>.ini`, else the base `php-cli.ini`), so extensions registered
//! for that version are visible to the installer and its child processes.

use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, ExitCode};

use cipi_platform::{ActivePaths, Paths};

use cipi_i18n::tr;

use crate::i18n::lang;
use crate::shim::{cli_phprc, fail};

/// If `argv[0]` is `laravel`, exec the installer under the PHP of here and return
/// its exit code (on success `exec` replaces the process and never returns);
/// otherwise `None`, so `main` falls through to the next shim / CLI.
#[must_use]
pub fn dispatch() -> Option<ExitCode> {
    let arg0 = std::env::args_os().next()?;
    let name = Path::new(&arg0).file_name()?.to_str()?;
    if name != "laravel" {
        return None;
    }
    Some(run())
}

fn run() -> ExitCode {
    let dirs = match ActivePaths::new().resolve() {
        Ok(d) => d,
        Err(e) => {
            return fail(tr!(
                lang(),
                "cli-shims-dirs-unresolved",
                error = e.to_string()
            ))
        }
    };

    let (php_bin, minor) = match crate::php_choice::for_shim(&dirs) {
        Ok(php) => php,
        Err(msg) => return fail(msg),
    };

    let installer = dirs
        .data
        .join("tools")
        .join("laravel")
        .join("bin")
        .join("laravel");
    if !installer.is_file() {
        return fail(tr!(lang(), "cli-shims-laravel-missing"));
    }

    let mut cmd = Command::new(&php_bin);
    cmd.arg(&installer).args(std::env::args_os().skip(1));
    if let Some(phprc) = cli_phprc(&dirs, &minor) {
        cmd.env("PHPRC", phprc);
    }
    crate::shim::apply_network_env(&mut cmd, &dirs);
    let err = cmd.exec();
    if err.kind() == std::io::ErrorKind::NotFound {
        return fail(tr!(
            lang(),
            "cli-shims-php-binary-missing",
            path = php_bin.display().to_string(),
            error = err.to_string()
        ));
    }
    fail(tr!(
        lang(),
        "cli-shims-exec-failed",
        path = php_bin.display().to_string(),
        error = err.to_string()
    ))
}
