//! `cipi-local exec` and `cipi-local which` - run CLI tools under the PHP that applies
//! here, or under a named site's, and report which binary that is.
//!
//! Without `--site` they follow the same rule as the bare `php` and `composer`
//! shims ([`crate::php_choice`]): this terminal's version, else the current
//! folder's site's, else the global default. `--site <name>` runs under that
//! site's version from anywhere, which the shims can't do, and `cipi-local which
//! php` prints the binary all of them would use.
//!
//! Both commands are local: they `exec` PHP directly rather than routing work
//! through the daemon, exactly as the shims and `cipi-local coverage` do. Only
//! `--site` asks the daemon, to look the name up ([`crate::site_scope`]).
//!
//! Unix-only (`exec` and the whole resolution chain are).

use std::ffi::OsString;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, ExitCode};

use cipi_core::PhpVersion;
use cipi_platform::{ActivePaths, Paths, PlatformDirs};

use crate::cli::{ExecTool, WhichTool};
use crate::php_choice::{choose, current_dir, terminal_version, PhpChoice, PhpSource};
use crate::shim::cli_phprc;
use crate::site_scope::{site_scope_by_name, NamedScopeError};

/// Why `cipi-local exec` / `cipi-local which` couldn't resolve a PHP to run.
///
/// Carries the exit code alongside the message because these are real
/// subcommands, not shims: `docs/reference/cli/index.md` documents `2` for a
/// client-side usage error and `69` for an unreachable daemon, and scripts
/// branch on those. Collapsing everything to `1` (as the shims' `fail` does)
/// would make a typo'd `--site` indistinguishable from a daemon-side failure.
#[derive(Debug, PartialEq, Eq)]
pub struct SelectError {
    /// The ready-to-print message, without the `cipi: ` prefix.
    pub message: String,
    /// The documented process exit code for this class of failure.
    pub code: u8,
}

impl SelectError {
    /// A client-side usage error - a name that doesn't resolve, a version that
    /// isn't installed. Exit code `2`.
    fn usage(message: String) -> Self {
        Self { message, code: 2 }
    }

    /// The daemon was needed but unreachable. Exit code `69`.
    fn daemon(message: String) -> Self {
        Self { message, code: 69 }
    }

    /// Print to stderr and return the documented exit code.
    fn report(&self) -> ExitCode {
        eprintln!("cipi: {}", self.message);
        ExitCode::from(self.code)
    }
}

/// Resolve which PHP to use. `cwd`, `terminal` (the version chosen for this
/// terminal) and `site` are explicit parameters rather than read from the process,
/// so this is fully testable.
///
/// With `site = Some(name)` the named site must resolve: an unknown name, an
/// uninstalled pinned version, and an unreachable daemon are all errors, since
/// the user asked for that site specifically and running something else would
/// be wrong. Without it this is [`choose`], the rule the bare shims follow.
///
/// # Errors
///
/// Returns a [`SelectError`] - message plus documented exit code - for every
/// unresolvable case.
pub fn select_php(
    dirs: &PlatformDirs,
    cwd: Option<&Path>,
    terminal: Option<PhpVersion>,
    site: Option<&str>,
) -> Result<PhpChoice, SelectError> {
    let Some(name) = site else {
        return choose(dirs, cwd, terminal).map_err(|e| SelectError::usage(e.message(dirs)));
    };
    match site_scope_by_name(dirs, name) {
        Ok(scope) => Ok(PhpChoice {
            php_bin: scope.php_bin,
            minor: scope.php_minor,
            source: PhpSource::Site(scope.site_name),
        }),
        Err(NamedScopeError::NotFound) => Err(SelectError::usage(crate::t!(
            "cli-shims-exec-no-site",
            name = name
        ))),
        Err(NamedScopeError::PhpMissing { php_version }) => Err(SelectError::usage(
            missing_php_message(&php_version.to_string()),
        )),
        Err(NamedScopeError::DaemonUnavailable) => Err(SelectError::daemon(crate::t!(
            "cli-shims-exec-daemon-unreachable"
        ))),
    }
}

/// The "pinned version isn't installed" message, worded exactly as the `wp`
/// shim's so the two paths read identically.
fn missing_php_message(version: &str) -> String {
    crate::t!("cli-shims-exec-pinned-php-missing", version = version)
}

/// Resolve dirs and PHP the way both entry points need to.
///
/// The `--site` lookup drives its own one-shot tokio runtime (the
/// shims that share it have none of their own), and `block_on` panics if it
/// runs on a thread already driving a runtime - which the CLI's `run()` is. So
/// the resolution is moved to a blocking-pool thread, exactly as the self-update
/// applier is.
async fn resolve(site: Option<&str>) -> Result<(PlatformDirs, PhpChoice), SelectError> {
    let dirs = ActivePaths::new().resolve().map_err(|e| SelectError {
        message: crate::t!("cli-shims-dirs-unresolved", error = e.to_string()),
        code: 74,
    })?;
    let owned_site = site.map(ToOwned::to_owned);
    let for_lookup = dirs.clone();
    let selection = tokio::task::spawn_blocking(move || {
        let cwd = current_dir();
        let terminal = terminal_version(&for_lookup);
        select_php(&for_lookup, cwd.as_deref(), terminal, owned_site.as_deref())
    })
    .await
    .map_err(|e| SelectError {
        message: crate::t!("cli-shims-exec-resolution-failed", error = e.to_string()),
        code: 74,
    })??;
    Ok((dirs, selection))
}

/// `cipi-local exec <tool> [args…]`: run `tool` under the resolved PHP, replacing
/// this process. Only returns on failure.
pub async fn run_exec(tool: ExecTool, site: Option<&str>, args: &[OsString]) -> ExitCode {
    if let Some(name) = match tool {
        ExecTool::Node => Some("node"),
        ExecTool::Npm => Some("npm"),
        ExecTool::Npx => Some("npx"),
        _ => None,
    } {
        return crate::node_cmd::run_exec(name, site, args).await;
    }
    let (dirs, selection) = match resolve(site).await {
        Ok(pair) => pair,
        Err(e) => return e.report(),
    };

    let php_bin = selection.php_bin;
    let mut cmd = Command::new(&php_bin);
    if let ExecTool::Composer = tool {
        let phar = crate::shim::composer_phar(&dirs);
        if !phar.is_file() {
            return SelectError::usage(crate::shim::composer_missing_message()).report();
        }
        cmd.arg(&phar);
    }
    cmd.args(args);
    if let Some(phprc) = cli_phprc(&dirs, &selection.minor) {
        cmd.env("PHPRC", phprc);
    }
    crate::shim::apply_network_env(&mut cmd, &dirs);

    let err = cmd.exec();
    if err.kind() == std::io::ErrorKind::NotFound {
        return SelectError::usage(crate::t!(
            "cli-shims-php-binary-missing",
            path = php_bin.display().to_string(),
            error = err.to_string()
        ))
        .report();
    }
    SelectError {
        message: crate::t!(
            "cli-shims-exec-failed",
            path = php_bin.display().to_string(),
            error = err.to_string()
        ),
        code: 74,
    }
    .report()
}

/// `cipi-local which <tool>`: print the binary `cipi-local exec` would use. Resolution and
/// every failure mode match [`run_exec`] exactly - this must never print a path
/// that `exec` wouldn't actually run.
pub async fn run_which(tool: WhichTool, site: Option<&str>, json: bool) -> ExitCode {
    if let Some(name) = match tool {
        WhichTool::Node => Some("node"),
        WhichTool::Npm => Some("npm"),
        WhichTool::Npx => Some("npx"),
        WhichTool::Php => None,
    } {
        return crate::node_cmd::run_which(name, site, json).await;
    }
    let selection = match resolve(site).await {
        Ok((_dirs, selection)) => selection,
        Err(e) => return e.report(),
    };
    println!("{}", which_output(&selection, json));
    ExitCode::SUCCESS
}

/// Render `cipi-local which`'s output: the bare absolute path in human mode, or a
/// `{path, version, site, source}` object under `--json` (`source` is `terminal`,
/// `site` or `default`). Built with
/// `serde_json` rather than `format!` because paths routinely contain
/// characters that need escaping (every macOS data path runs through
/// `Application Support`). Pure.
#[must_use]
pub fn which_output(selection: &PhpChoice, json: bool) -> String {
    if json {
        which_json(selection).to_string()
    } else {
        selection.php_bin.display().to_string()
    }
}

/// The `{path, version, site, source}` object of [`which_output`]. Pure.
#[must_use]
pub fn which_json(selection: &PhpChoice) -> serde_json::Value {
    let (site, source) = match &selection.source {
        PhpSource::Terminal => (serde_json::Value::Null, "terminal"),
        PhpSource::Site(name) => (serde_json::Value::String(name.clone()), "site"),
        PhpSource::Default => (serde_json::Value::Null, "default"),
    };
    serde_json::json!({
        "path": selection.php_bin.to_string_lossy(),
        "version": selection.minor,
        "site": site,
        "source": source,
    })
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::match_wildcard_for_single_variants
)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn dirs_at(tmp: &Path) -> PlatformDirs {
        PlatformDirs {
            config: tmp.join("c"),
            data: tmp.join("d"),
            state: tmp.join("s"),
            cache: tmp.join("ca"),
            runtime: tmp.join("r"),
        }
    }

    fn fake_cli(dirs: &PlatformDirs, minor: &str) -> PathBuf {
        let base = dirs
            .data
            .join("php")
            .join(format!("php-{minor}"))
            .join("bin");
        std::fs::create_dir_all(&base).unwrap();
        let php = base.join("php");
        std::fs::write(&php, b"#!/bin/sh\n").unwrap();
        php
    }

    fn selection(minor: &str, source: PhpSource) -> PhpChoice {
        PhpChoice {
            php_bin: PathBuf::from(format!("/d/php/php-{minor}/bin/php")),
            minor: minor.to_owned(),
            source,
        }
    }

    #[test]
    fn which_output_human_is_the_bare_path() {
        let selection = selection("8.3", PhpSource::Site("blog".to_owned()));
        assert_eq!(which_output(&selection, false), "/d/php/php-8.3/bin/php");
    }

    #[test]
    fn which_output_json_reports_the_site_as_the_source() {
        let selection = selection("8.3", PhpSource::Site("blog".to_owned()));
        let value: serde_json::Value =
            serde_json::from_str(&which_output(&selection, true)).unwrap();
        assert_eq!(value["path"], "/d/php/php-8.3/bin/php");
        assert_eq!(value["version"], "8.3");
        assert_eq!(value["site"], "blog");
        assert_eq!(value["source"], "site");
    }

    /// On the default path there is no site, so `site` must be JSON `null`
    /// rather than an empty string.
    #[test]
    fn which_output_json_reports_a_null_site_for_the_default() {
        for (source, want) in [
            (PhpSource::Default, "default"),
            (PhpSource::Terminal, "terminal"),
        ] {
            let selection = selection("8.4", source);
            let value: serde_json::Value =
                serde_json::from_str(&which_output(&selection, true)).unwrap();
            assert_eq!(value["site"], serde_json::Value::Null);
            assert_eq!(value["source"], want);
            assert_eq!(value["version"], "8.4");
        }
    }

    /// Every macOS data path contains a space (`Application Support`), so the
    /// JSON must be built by a real serializer, not `format!`.
    #[test]
    fn which_output_json_escapes_a_space_containing_path() {
        let mut selection = selection("8.4", PhpSource::Default);
        selection.php_bin =
            PathBuf::from("/Users/x/Library/Application Support/sh.cipi.Cipi/php/php-8.4/bin/php");
        let rendered = which_output(&selection, true);
        let value: serde_json::Value = serde_json::from_str(&rendered).unwrap();
        assert_eq!(
            value["path"],
            "/Users/x/Library/Application Support/sh.cipi.Cipi/php/php-8.4/bin/php"
        );
    }

    /// With a cwd outside any site, resolution falls back to the global default
    /// rather than erroring.
    #[test]
    fn select_php_falls_back_to_the_global_default() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        std::fs::create_dir_all(&dirs.runtime).unwrap();
        let php = fake_cli(&dirs, "8.3");
        let cwd = std::fs::canonicalize(tmp.path()).unwrap();

        let choice = select_php(&dirs, Some(&cwd), None, None).unwrap();
        assert_eq!(choice.php_bin, php);
        assert_eq!(choice.minor, "8.3");
        assert_eq!(choice.source, PhpSource::Default);
    }

    /// An explicit `--site` never falls back: with no daemon it must fail, not
    /// resolve to the default PHP - and with `69`, the documented "daemon
    /// unreachable" code, rather than a generic failure.
    #[test]
    fn select_php_named_site_errors_without_a_daemon() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        std::fs::create_dir_all(&dirs.runtime).unwrap();
        fake_cli(&dirs, "8.3");
        let err = select_php(&dirs, None, Some(PhpVersion::new(8, 3)), Some("blog")).unwrap_err();
        assert!(
            err.message.contains("cannot reach the Cipi daemon"),
            "got: {}",
            err.message
        );
        assert_eq!(err.code, 69, "an unreachable daemon is exit 69");
    }

    #[test]
    fn select_php_reports_no_installed_php() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        std::fs::create_dir_all(&dirs.runtime).unwrap();
        let err = select_php(&dirs, None, None, None).unwrap_err();
        assert!(
            err.message.contains("no PHP installed"),
            "got: {}",
            err.message
        );
        assert_eq!(err.code, 2, "a client-side resolution failure is exit 2");
    }

    /// The two failure classes must not collapse onto one code: a bad `--site`
    /// is a usage error (`2`), an unreachable daemon is `69`. Scripts branch on
    /// the difference, and `docs/reference/cli/index.md` documents both.
    #[test]
    fn select_error_codes_match_the_documented_table() {
        assert_eq!(SelectError::usage("x".to_owned()).code, 2);
        assert_eq!(SelectError::daemon("x".to_owned()).code, 69);
    }

    #[test]
    fn composer_phar_sits_under_the_tools_directory() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        assert_eq!(
            crate::shim::composer_phar(&dirs),
            dirs.data
                .join("tools")
                .join("composer")
                .join("composer.phar")
        );
    }

    #[test]
    fn missing_php_message_names_the_install_command() {
        let msg = missing_php_message("8.1");
        assert!(msg.contains("pinned to PHP 8.1"));
        assert!(msg.contains("cipi-local install php 8.1"));
    }
}
