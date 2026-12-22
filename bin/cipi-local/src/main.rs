//! `cipi-local` CLI entry point. Parses args, builds a single-threaded tokio
//! runtime, and delegates to [`cipi_local::run`].

use std::process::ExitCode;

use clap::{CommandFactory, FromArgMatches};

use cipi_local::cli::Cli;

fn main() -> ExitCode {
    #[cfg(unix)]
    if let Some(code) = cipi_local::composer_shim::dispatch() {
        return code;
    }
    #[cfg(unix)]
    if let Some(code) = cipi_local::cover_shim::dispatch() {
        return code;
    }
    #[cfg(unix)]
    if let Some(code) = cipi_local::debug_shim::dispatch() {
        return code;
    }
    #[cfg(unix)]
    if let Some(code) = cipi_local::laravel_shim::dispatch() {
        return code;
    }
    #[cfg(unix)]
    if let Some(code) = cipi_local::cli_shim::dispatch() {
        return code;
    }
    #[cfg(unix)]
    if let Some(code) = cipi_local::wp_shim::dispatch() {
        return code;
    }
    #[cfg(unix)]
    if let Some(code) = cipi_local::tool_shim::dispatch() {
        return code;
    }
    #[cfg(unix)]
    if let Some(code) = cipi_local::service_client_shim::dispatch() {
        return code;
    }
    cipi_local::i18n::ensure_init();
    if let Some(code) = cipi_local::apply::run_from_env() {
        return code;
    }
    if let Some(code) = cipi_local::apply::run_install_deb_from_args() {
        return code;
    }
    if let Some(code) = cipi_local::apply::run_install_pacman_from_args() {
        return code;
    }
    if let Some(code) = cipi_local::apply::run_install_rpm_from_args() {
        return code;
    }

    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    let mut command =
        cipi_local::i18n::localize_command(Cli::command(), cipi_local::i18n::help_language(&args));
    let matches = command
        .try_get_matches_from_mut(args)
        .unwrap_or_else(|e| e.exit());
    let cli = match Cli::from_arg_matches(&matches) {
        Ok(cli) => cli,
        Err(e) => e.format(&mut command).exit(),
    };
    let runtime = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(r) => r,
        Err(e) => {
            eprintln!(
                "cipi: {}",
                cipi_local::t!("cli-main-runtime-failed", cause = e.to_string())
            );
            return ExitCode::from(70);
        }
    };
    runtime.block_on(cipi_local::run(cli))
}
