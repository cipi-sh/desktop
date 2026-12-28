//! Which PHP a bare `php` runs here, and why.
//!
//! One rule for every command that doesn't name a version (`php`, `composer`,
//! `phpcover`, `phpdebug`, `laravel`, `wp`, `cipi-local exec`, `cipi-local which`):
//!
//! 1. the version chosen for this terminal ([`crate::terminal_php`]);
//! 2. the version of the site the current directory belongs to;
//! 3. the global default.
//!
//! The site comes from the saved config, not from the daemon: these commands run
//! many times a minute, from editors and scripts too, and have to give the same
//! answer when Cipi isn't running. The daemon writes that file on every change, so
//! `cipi-local use` takes effect on the next command.
//!
//! A version somebody chose (for the terminal, or pinned to a site) and that isn't
//! installed is an error, never a quiet switch to another one. The global default
//! keeps the fallbacks of [`resolve_default_php`].
//!
//! Unix-only.

use std::path::{Path, PathBuf};

use cipi_config::Config;
use cipi_core::{normalize_site_name, PhpVersion};
use cipi_platform::PlatformDirs;

use crate::shim::{cli_binary, resolve_default_php};
use crate::terminal_php::Terminal;

/// Where a [`PhpChoice`] comes from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PhpSource {
    /// `cipi-local use <version> --terminal`.
    Terminal,
    /// The site the current directory (or `--site`) belongs to, pinned or
    /// following the global default.
    Site(String),
    /// The global default.
    Default,
}

/// The PHP to run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhpChoice {
    /// The PHP CLI binary.
    pub php_bin: PathBuf,
    /// Its `"major.minor"` version, the [`crate::shim::cli_phprc`] key.
    pub minor: String,
    /// Why this one.
    pub source: PhpSource,
}

/// Why there is no PHP to run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ChoiceError {
    /// The version chosen for this terminal isn't installed.
    TerminalPhpMissing(PhpVersion),
    /// The version pinned to the current directory's site isn't installed.
    SitePhpMissing(PhpVersion),
    /// No supported PHP is installed.
    NoDefault,
}

impl ChoiceError {
    /// The message to print, without the `cipi: ` prefix.
    #[must_use]
    pub fn message(&self, dirs: &PlatformDirs) -> String {
        match self {
            Self::TerminalPhpMissing(version) => crate::t!(
                "cli-php-terminal-version-missing",
                version = version.to_string()
            ),
            Self::SitePhpMissing(version) => crate::t!(
                "cli-shims-exec-pinned-php-missing",
                version = version.to_string()
            ),
            Self::NoDefault => crate::shim::no_default_php_message(dirs),
        }
    }
}

/// The site a directory belongs to, as the config knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderSite {
    /// The site's name.
    pub name: String,
    /// Its pinned version, or `None` when it follows the global default.
    pub pinned: Option<PhpVersion>,
}

/// Resolve the PHP for `cwd` (canonicalized) in a terminal that chose `terminal`.
///
/// # Errors
///
/// Returns a [`ChoiceError`] when a chosen version isn't installed, or when no
/// supported PHP is.
pub fn choose(
    dirs: &PlatformDirs,
    cwd: Option<&Path>,
    terminal: Option<PhpVersion>,
) -> Result<PhpChoice, ChoiceError> {
    if let Some(version) = terminal {
        return installed(dirs, version, PhpSource::Terminal)
            .ok_or(ChoiceError::TerminalPhpMissing(version));
    }
    let site = cwd.and_then(|cwd| folder_site(&load_config(dirs)?, cwd));
    let source = match site {
        Some(FolderSite {
            name,
            pinned: Some(version),
        }) => {
            return installed(dirs, version, PhpSource::Site(name))
                .ok_or(ChoiceError::SitePhpMissing(version));
        }
        Some(FolderSite { name, pinned: None }) => PhpSource::Site(name),
        None => PhpSource::Default,
    };
    let (php_bin, minor) = resolve_default_php(dirs).ok_or(ChoiceError::NoDefault)?;
    Ok(PhpChoice {
        php_bin,
        minor,
        source,
    })
}

/// [`choose`] for this process: its current directory and its terminal.
///
/// # Errors
///
/// As [`choose`].
pub fn here(dirs: &PlatformDirs) -> Result<PhpChoice, ChoiceError> {
    choose(dirs, current_dir().as_deref(), terminal_version(dirs))
}

/// [`here`] for a shim: the binary and its `"major.minor"`, or the message to
/// fail with.
pub(crate) fn for_shim(dirs: &PlatformDirs) -> Result<(PathBuf, String), String> {
    here(dirs)
        .map(|c| (c.php_bin, c.minor))
        .map_err(|e| e.message(dirs))
}

/// The version chosen for this process's terminal, if any.
#[must_use]
pub fn terminal_version(dirs: &PlatformDirs) -> Option<PhpVersion> {
    Terminal::current()?.version(dirs)
}

/// The canonicalized current directory, or `None` if it can't be read (a deleted
/// one, say) - treated as "not inside any site".
#[must_use]
pub fn current_dir() -> Option<PathBuf> {
    std::fs::canonicalize(std::env::current_dir().ok()?).ok()
}

/// The saved config, or `None` when it is missing or unreadable: a `php` launch
/// must not fail on config trouble.
#[must_use]
pub fn load_config(dirs: &PlatformDirs) -> Option<Config> {
    Config::load(&dirs.config.join("cipi.toml")).ok()
}

fn installed(dirs: &PlatformDirs, version: PhpVersion, source: PhpSource) -> Option<PhpChoice> {
    let minor = version.to_string();
    let php_bin = cli_binary(dirs, &minor);
    php_bin.is_file().then_some(PhpChoice {
        php_bin,
        minor,
        source,
    })
}

/// The site `cwd` (canonicalized) belongs to: the one with the deepest project
/// folder that contains it, a linked site winning over a parked one at the same
/// folder. Folders are matched by where they really are, so a symlinked project
/// counts from either side.
#[must_use]
pub fn folder_site(config: &Config, cwd: &Path) -> Option<FolderSite> {
    let linked = config.linked.iter().filter_map(|site| {
        let root = std::fs::canonicalize(site.document_root()).ok()?;
        let found = FolderSite {
            name: site.name().to_owned(),
            pinned: site.php_pinned().then(|| site.php()),
        };
        cwd.starts_with(&root).then_some((root, 1, found))
    });
    let parked = config.parked.paths.iter().filter_map(|parked| {
        let real = std::fs::canonicalize(parked).ok()?;
        let folder = cwd.strip_prefix(&real).ok()?.components().next()?;
        let found = parked_site(config, &Path::new(parked).join(folder))?;
        Some((real.join(folder), 0, found))
    });
    // A parked folder can be a symlink to a project kept elsewhere, where the
    // lookup above can't see it. Only one with a setting of its own can matter.
    let overridden = config.overrides.keys().filter_map(|key| {
        let root = std::fs::canonicalize(key).ok()?;
        let found = parked_site(config, Path::new(key))?;
        cwd.starts_with(&root).then_some((root, 0, found))
    });
    linked
        .chain(parked)
        .chain(overridden)
        .max_by_key(|(root, rank, _)| (root.as_os_str().len(), *rank))
        .map(|(_, _, site)| site)
}

/// The parked site served from `document_root`, the exact path the daemon stores
/// its settings under. A name that isn't the folder's own (`laravel` for
/// `laravel.com`) is always recorded as a claim.
fn parked_site(config: &Config, document_root: &Path) -> Option<FolderSite> {
    let key = document_root.to_string_lossy();
    let name = match config.parked.claims.get(key.as_ref()) {
        Some(claim) => claim.name.clone(),
        None => normalize_site_name(document_root.file_name()?.to_str()?)?,
    };
    Some(FolderSite {
        name,
        pinned: config.overrides.get(key.as_ref()).and_then(|o| o.php),
    })
}
