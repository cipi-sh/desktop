//! What only the daemon knows about a site: its served folder and its name.
//!
//! Two lookups, both over a short-timeout `Request::ListSites`, with deliberately
//! different failure behaviour:
//!
//! - [`served_root`] finds where the site the current directory belongs to is
//!   served from, for the `wp` shim's `--path=`. Outside any site - or when the
//!   daemon is unreachable or slow - there is none, and `wp` runs unscoped.
//! - [`site_scope_by_name`] resolves a site named with `--site` for `cipi-local
//!   exec` / `cipi-local which` and never falls back: an unknown name, an
//!   uninstalled version, and an unreachable daemon are all errors. The user named
//!   a site, so quietly running something else would be wrong.
//!
//! Which PHP applies to a *directory* is not asked here: that is
//! [`crate::php_choice`], which needs no daemon.
//!
//! Unix-only.

use std::path::{Path, PathBuf};
use std::time::Duration;

use cipi_core::PhpVersion;
use cipi_ipc::{Request, Response};
use cipi_platform::PlatformDirs;

use crate::shim::cli_binary;
use crate::transport;

/// How long to wait for the daemon to answer `ListSites` before giving up - this
/// must stay short since it's on the critical path of every `wp` invocation.
const SITE_LOOKUP_TIMEOUT: Duration = Duration::from_millis(300);

/// A site named explicitly, and the PHP binary it runs on. `pub` (rather than
/// `pub(crate)`) so the end-to-end tests (separate crates) can exercise this
/// against a real daemon - same reason [`crate::resolve_link`] is `pub`.
#[derive(Debug)]
pub struct SiteScope {
    /// The site's name, as stored by the daemon (lowercased).
    pub site_name: String,
    /// The PHP CLI binary of the site's version.
    pub php_bin: PathBuf,
    /// The site's PHP version as `"major.minor"` - the
    /// [`crate::shim::cli_phprc`] key for pointing `PHPRC` at that version's
    /// generated CLI ini.
    pub php_minor: String,
}

/// The daemon didn't answer the `ListSites` lookup within
/// [`SITE_LOOKUP_TIMEOUT`], so the live site list is unknown.
#[derive(Debug, PartialEq, Eq)]
struct DaemonUnavailable;

/// Why [`site_scope_by_name`] could not resolve an explicitly named site.
/// There is no "fall back to the default" variant: naming a site is an explicit
/// instruction, so every failure is an error.
#[derive(Debug, PartialEq, Eq)]
pub enum NamedScopeError {
    /// No registered site has that name.
    NotFound,
    /// The site exists but its pinned PHP version isn't installed.
    PhpMissing {
        /// The site's pinned (but not installed) PHP version.
        php_version: PhpVersion,
    },
    /// The daemon didn't answer in time, so the site list is unknown.
    DaemonUnavailable,
}

/// A registered site reduced to what matching needs.
///
/// The two roots are deliberately distinct. Matching uses `document_root` -
/// the site's project directory - because that's where the work happens: a
/// Laravel site is served from `public/`, but `artisan` and `composer.json`
/// live one level up, so matching on the served root would miss a cwd at the
/// project root (by far the common case). `served_root` is carried through for
/// the `wp` shim, whose `--path=` genuinely needs the directory `WordPress` is
/// served from - `None` if it doesn't exist on disk.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Candidate {
    name: String,
    document_root: PathBuf,
    served_root: Option<PathBuf>,
    php: PhpVersion,
}

/// Where the site containing `cwd` (canonicalized) is served from - its
/// `document_root` joined with `web_subpath`, not necessarily the project's own
/// root. `None` outside every site, when that folder doesn't exist on disk (an
/// unbuilt `public/`, say: a `--path=` at the project root would aim WP-CLI
/// somewhere `WordPress` isn't served from), and when the daemon didn't answer.
/// `pub` for the same testability reason as [`SiteScope`].
#[must_use]
pub fn served_root(dirs: &PlatformDirs, cwd: &Path) -> Option<PathBuf> {
    match_site(cwd, &candidates(dirs).ok()?)?.served_root
}

/// Resolve an explicitly named site. `name` is lowercased before comparison
/// since site names are stored lowercased. `pub` for the same testability
/// reason as [`SiteScope`].
///
/// # Errors
///
/// Returns [`NamedScopeError`] when the daemon is unreachable, no site has
/// that name, or the named site's pinned PHP version isn't installed.
pub fn site_scope_by_name(dirs: &PlatformDirs, name: &str) -> Result<SiteScope, NamedScopeError> {
    let candidates =
        candidates(dirs).map_err(|DaemonUnavailable| NamedScopeError::DaemonUnavailable)?;
    let wanted = name.to_lowercase();
    let hit = candidates
        .into_iter()
        .find(|c| c.name == wanted)
        .ok_or(NamedScopeError::NotFound)?;
    scope_from(dirs, &hit).map_err(|php_version| NamedScopeError::PhpMissing { php_version })
}

/// The live site list reduced to [`Candidate`]s with canonicalized roots, or
/// [`DaemonUnavailable`] if the daemon didn't answer in time.
///
/// Sites whose document root can't be canonicalized (e.g. deleted from disk)
/// are skipped entirely - without a project root there is nothing to match a
/// cwd against. A served root that can't be canonicalized (an unbuilt
/// `public/`, say) is recorded as `None` rather than dropping the site, which can
/// still be named.
fn candidates(dirs: &PlatformDirs) -> Result<Vec<Candidate>, DaemonUnavailable> {
    let sock = dirs.runtime.join("cipi.sock");
    let sites = list_sites_with_timeout(&sock).ok_or(DaemonUnavailable)?;
    Ok(sites
        .iter()
        .filter_map(|entry| {
            let document_root = std::fs::canonicalize(entry.site.document_root()).ok()?;
            let served_root = std::fs::canonicalize(entry.site.served_root()).ok();
            Some(Candidate {
                name: entry.site.name().to_owned(),
                document_root,
                served_root,
                php: entry.site.php(),
            })
        })
        .collect())
}

/// Turn a matched candidate into a [`SiteScope`], or `Err(version)` if that
/// version's CLI binary isn't installed.
fn scope_from(dirs: &PlatformDirs, hit: &Candidate) -> Result<SiteScope, PhpVersion> {
    let minor = hit.php.to_string();
    let php_bin = cli_binary(dirs, &minor);
    if php_bin.is_file() {
        Ok(SiteScope {
            site_name: hit.name.clone(),
            php_bin,
            php_minor: minor,
        })
    } else {
        Err(hit.php)
    }
}

/// Spin up a one-shot, single-threaded tokio runtime (the shims otherwise
/// have none) to make a single timeout-bounded `ListSites` call against the
/// daemon socket at `sock` (matching [`transport::exchange`]'s own derivation
/// of `<runtime>/cipi.sock` - passed explicitly here so tests can point at an
/// isolated socket instead of the real, active one).
fn list_sites_with_timeout(sock: &Path) -> Option<Vec<cipi_ipc::SiteEntry>> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .ok()?;
    let outcome = rt.block_on(async {
        tokio::time::timeout(
            SITE_LOOKUP_TIMEOUT,
            transport::exchange_at(sock, &Request::ListSites),
        )
        .await
    });
    match outcome {
        Ok(Ok(Response::Sites { sites })) => Some(sites),
        _ => None,
    }
}

/// Pick the site whose (already-canonicalized) document root is `cwd` or an
/// ancestor of it, preferring the most specific (longest) root when more than
/// one contains `cwd` (nested sites are unusual but not disallowed - and a
/// parked root's children are each their own site, so the child must win).
/// Pure: takes already-canonicalized paths, does no I/O itself.
fn match_site(cwd: &Path, candidates: &[Candidate]) -> Option<Candidate> {
    candidates
        .iter()
        .filter(|c| cwd.starts_with(&c.document_root))
        .max_by_key(|c| c.document_root.as_os_str().len())
        .cloned()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic)]
mod tests {
    use super::*;

    fn php(major: u8, minor: u8) -> PhpVersion {
        PhpVersion::new(major, minor)
    }

    fn candidate(name: &str, root: &str, version: PhpVersion) -> Candidate {
        Candidate {
            name: name.to_owned(),
            document_root: PathBuf::from(root),
            served_root: Some(PathBuf::from(root)),
            php: version,
        }
    }

    /// A site served from a subdirectory (`public/`, the Laravel layout).
    fn candidate_with_subpath(
        name: &str,
        document_root: &str,
        served: &str,
        version: PhpVersion,
    ) -> Candidate {
        Candidate {
            name: name.to_owned(),
            document_root: PathBuf::from(document_root),
            served_root: Some(PathBuf::from(served)),
            php: version,
        }
    }

    fn dirs_at(tmp: &Path) -> PlatformDirs {
        PlatformDirs {
            config: tmp.join("c"),
            data: tmp.join("d"),
            state: tmp.join("s"),
            cache: tmp.join("ca"),
            runtime: tmp.join("r"),
        }
    }

    #[test]
    fn match_site_finds_exact_root() {
        let candidates = vec![candidate("blog", "/srv/blog", php(8, 3))];
        let hit = match_site(Path::new("/srv/blog"), &candidates).unwrap();
        assert_eq!(hit.document_root, PathBuf::from("/srv/blog"));
        assert_eq!(hit.name, "blog");
        assert_eq!(hit.php, php(8, 3));
    }

    #[test]
    fn match_site_finds_nested_cwd() {
        let candidates = vec![candidate("blog", "/srv/blog", php(8, 3))];
        let hit = match_site(Path::new("/srv/blog/wp-content/themes"), &candidates).unwrap();
        assert_eq!(hit.document_root, PathBuf::from("/srv/blog"));
    }

    #[test]
    fn match_site_prefers_more_specific_nested_site() {
        let candidates = vec![
            candidate("srv", "/srv", php(8, 1)),
            candidate("blog", "/srv/blog", php(8, 3)),
        ];
        let hit = match_site(Path::new("/srv/blog/wp-admin"), &candidates).unwrap();
        assert_eq!(hit.name, "blog");
        assert_eq!(hit.php, php(8, 3));
    }

    /// The common Laravel layout: served from `public/`, but `artisan` and
    /// `composer.json` live at the project root, which is where the CLI is
    /// actually run from. Matching on the served root would miss it entirely.
    #[test]
    fn match_site_matches_the_project_root_of_a_subpath_served_site() {
        let candidates = vec![candidate_with_subpath(
            "my-app",
            "/srv/my-app",
            "/srv/my-app/public",
            php(8, 3),
        )];
        let hit = match_site(Path::new("/srv/my-app"), &candidates).unwrap();
        assert_eq!(hit.name, "my-app");
        assert_eq!(hit.php, php(8, 3));
        assert_eq!(
            hit.served_root,
            Some(PathBuf::from("/srv/my-app/public")),
            "the served root still travels through for wp's --path="
        );

        // ...and from inside the served directory itself.
        let hit = match_site(Path::new("/srv/my-app/public"), &candidates).unwrap();
        assert_eq!(hit.name, "my-app");
    }

    #[test]
    fn match_site_none_outside_any_site() {
        let candidates = vec![candidate("blog", "/srv/blog", php(8, 3))];
        assert_eq!(match_site(Path::new("/home/dev/other"), &candidates), None);
    }

    #[test]
    fn match_site_resolves_symlinked_cwd_once_canonicalized() {
        let tmp = tempfile::tempdir().unwrap();
        let real_root = tmp.path().join("real-site");
        std::fs::create_dir(&real_root).unwrap();
        let link = tmp.path().join("link-to-site");
        std::os::unix::fs::symlink(&real_root, &link).unwrap();

        let canonical_root = std::fs::canonicalize(&real_root).unwrap();
        let canonical_cwd = std::fs::canonicalize(&link).unwrap();

        let candidates = vec![Candidate {
            name: "real-site".to_owned(),
            document_root: canonical_root.clone(),
            served_root: Some(canonical_root.clone()),
            php: php(8, 4),
        }];
        let hit = match_site(&canonical_cwd, &candidates).unwrap();
        assert_eq!(hit.document_root, canonical_root);
    }

    #[test]
    fn served_root_is_unknown_without_a_daemon() {
        // No socket is ever created at `dirs.runtime`, which exercises the
        // "daemon unreachable" case without a real one.
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        std::fs::create_dir_all(&dirs.runtime).unwrap();
        let cwd = std::fs::canonicalize(tmp.path()).unwrap();
        assert_eq!(served_root(&dirs, &cwd), None);
    }

    /// The by-name lookup never falls back: with no daemon it must report
    /// `DaemonUnavailable`, not "not found" and not a default-PHP fallback.
    #[test]
    fn site_scope_by_name_errors_when_daemon_unreachable() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_at(tmp.path());
        std::fs::create_dir_all(&dirs.runtime).unwrap();
        assert!(matches!(
            site_scope_by_name(&dirs, "blog"),
            Err(NamedScopeError::DaemonUnavailable)
        ));
    }
}
