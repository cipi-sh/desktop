//! Composer installer - fetch + verify `composer.phar` into `{data}/tools/composer/`.
//!
//! Composer is a PHP phar run via cipi's managed PHP (the `composer` multi-call
//! shim execs `php composer.phar …`). Integrity uses Composer's published
//! `composer.phar.sha256sum` sidecar (the `/versions` JSON carries no digest).
//! Installed on demand from the Tooling page - not auto-fetched.
//!
//! An install takes the latest release, or an exact one the user chose. The choice
//! is kept beside the phar ([`PINNED_MARKER`]), so that no newer release is offered
//! until they go back to the latest. `composer self-update` replaces the phar behind
//! Cipi's back, which is fine: the version is then read from the phar itself.

use std::path::{Path, PathBuf};

use serde::Deserialize;

use cipi_core::PhpVersion;
use cipi_php::Downloader;
use cipi_platform::PlatformDirs;

use super::{stage_and_swap, verify_sha256, Tool, ToolError, VERSION_MARKER};
use crate::ext_install::installed_versions;

/// Composer's machine-readable version index.
const VERSIONS_URL: &str = "https://getcomposer.org/versions";
/// Per-version download root: `<base>/<version>/composer.phar[.sha256sum]`.
const DOWNLOAD_BASE: &str = "https://getcomposer.org/download";
/// Every published release. `/versions` only names the current ones.
const RELEASES_URL: &str = "https://repo.packagist.org/p2/composer/composer.json";
/// File beside the phar holding the exact version the user chose.
const PINNED_MARKER: &str = ".pinned";

#[derive(Debug, Deserialize)]
struct VersionEntry {
    version: String,
    /// `PHP_VERSION_ID` integer (e.g. `70205` = 7.2.5). Absent on some entries.
    #[serde(rename = "min-php")]
    min_php: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct Versions {
    stable: Vec<VersionEntry>,
}

/// `{data}/tools/composer/composer.phar` - the path the `composer` shim execs.
/// Kept in sync with `bin/cipi/src/composer_shim.rs`.
#[must_use]
pub fn phar_path(dirs: &PlatformDirs) -> PathBuf {
    super::tool_dir(dirs, Tool::Composer).join("composer.phar")
}

/// `PHP_VERSION_ID` for `v` with patch 0 (`major*10000 + minor*100`).
fn version_id(v: PhpVersion) -> u32 {
    u32::from(v.major) * 10_000 + u32::from(v.minor) * 100
}

/// Digits-and-dots only, so a hostile `/versions` payload can't inject `../`.
fn valid_version(s: &str) -> bool {
    !s.is_empty()
        && s.bytes().all(|b| b.is_ascii_digit() || b == b'.')
        && !s.contains("..")
        && s.bytes().next().is_some_and(|b| b.is_ascii_digit())
}

/// Newest `stable` entry the host PHP can run (`min-php`), else newest overall.
fn choose_version(versions: &Versions, host_id: Option<u32>) -> Option<String> {
    let fits = |e: &VersionEntry| match (host_id, e.min_php) {
        (Some(h), Some(min)) => h >= min,
        _ => true,
    };
    versions
        .stable
        .iter()
        .find(|e| fits(e) && valid_version(&e.version))
        .map(|e| e.version.clone())
}

/// The version of the installed phar. `marker` is what Cipi installed, and is right
/// unless the phar was replaced since, by `composer self-update`.
pub(crate) fn phar_version(dirs: &PlatformDirs, marker: &str) -> String {
    let phar = phar_path(dirs);
    let written = |p: &Path| p.metadata().and_then(|m| m.modified()).ok();
    let replaced = written(&phar)
        .zip(written(
            &super::tool_dir(dirs, Tool::Composer).join(VERSION_MARKER),
        ))
        .is_some_and(|(phar, marker)| phar > marker);
    if !replaced {
        return marker.to_owned();
    }
    std::fs::read(&phar)
        .ok()
        .and_then(|bytes| version_in_phar(&bytes))
        .unwrap_or_else(|| marker.to_owned())
}

/// `Composer\\Composer::VERSION`, which a release phar holds as plain text.
fn version_in_phar(phar: &[u8]) -> Option<String> {
    const BEFORE: &[u8] = b"const VERSION = '";
    let start = phar.windows(BEFORE.len()).position(|w| w == BEFORE)? + BEFORE.len();
    let rest = phar.get(start..)?;
    let end = rest.iter().take(32).position(|b| *b == b'\'')?;
    let version = std::str::from_utf8(rest.get(..end)?).ok()?;
    valid_version(version).then(|| version.to_owned())
}

/// Whether the user chose exactly `installed`, so that no other is offered.
pub(crate) fn is_pinned(dirs: &PlatformDirs, installed: &str) -> bool {
    std::fs::read_to_string(super::tool_dir(dirs, Tool::Composer).join(PINNED_MARKER))
        .is_ok_and(|chosen| chosen.trim() == installed)
}

/// Every stable `2.x` release in a Packagist document, newest first. Composer 1 is
/// left out: Packagist no longer serves it.
fn stable_releases(packagist: &[u8]) -> Option<Vec<semver::Version>> {
    let doc: serde_json::Value = serde_json::from_slice(packagist).ok()?;
    let mut releases: Vec<semver::Version> = doc
        .get("packages")?
        .get("composer/composer")?
        .as_array()?
        .iter()
        .filter_map(|entry| cipi_update::parse_tag(entry.get("version")?.as_str()?))
        .filter(|v| v.pre.is_empty() && v.major >= 2)
        .collect();
    releases.sort_unstable_by(|a, b| b.cmp(a));
    Some(releases)
}

async fn fetch_releases(dl: &dyn Downloader) -> Result<Vec<semver::Version>, ToolError> {
    let bytes = dl
        .download(RELEASES_URL)
        .await
        .map_err(|e| ToolError::Download(format!("composer releases: {e}")))?;
    stable_releases(&bytes)
        .filter(|releases| !releases.is_empty())
        .ok_or_else(|| ToolError::Download("composer releases: bad format".to_owned()))
}

/// What there is to choose from: the release an install without a version picks,
/// and the newest one of each `2.x` line, newest first.
pub(crate) async fn choices(
    dirs: &PlatformDirs,
    dl: &dyn Downloader,
) -> Result<(String, Vec<String>), ToolError> {
    let latest = latest(dirs, dl).await?;
    let mut releases = fetch_releases(dl).await?;
    releases.dedup_by_key(|v| (v.major, v.minor));
    Ok((latest, releases.iter().map(ToString::to_string).collect()))
}

/// Download, verify, and install Composer: the exact `chosen` release, or the
/// latest one the installed PHP can run.
pub async fn install(
    dirs: &PlatformDirs,
    dl: &dyn Downloader,
    chosen: Option<&str>,
) -> Result<(), ToolError> {
    let version = match chosen {
        None => latest(dirs, dl).await?,
        Some(_) if installed_versions(dirs).is_empty() => return Err(NEEDS_PHP),
        Some(chosen) => fetch_releases(dl)
            .await?
            .iter()
            .map(ToString::to_string)
            .find(|v| v == chosen)
            .ok_or_else(|| ToolError::UnknownVersion {
                tool: Tool::Composer.display_name(),
                version: chosen.to_owned(),
            })?,
    };

    let phar_url = format!("{DOWNLOAD_BASE}/{version}/composer.phar");
    let sha_url = format!("{phar_url}.sha256sum");

    let want_sha = fetch_sha256sum(dl, &sha_url).await?;
    let phar = crate::download::fetch(
        dl,
        &crate::download::downloads_dir(dirs),
        &phar_url,
        &crate::download::no_progress,
    )
    .await
    .map_err(|e| ToolError::Download(format!("composer.phar: {e}")))?;
    super::go::off_executor(|| {
        verify_sha256(&phar, &want_sha, "composer.phar")?;
        stage_and_swap(dirs, Tool::Composer, &version, |staging| {
            let dest = staging.join("composer.phar");
            std::fs::copy(phar.path(), &dest)
                .map_err(|e| ToolError::Io(format!("{}: {e}", dest.display())))?;
            if chosen.is_some() {
                let pinned = staging.join(PINNED_MARKER);
                std::fs::write(&pinned, &version)
                    .map_err(|e| ToolError::Io(format!("{}: {e}", pinned.display())))?;
            }
            Ok(())
        })
    })?;
    tracing::info!(version = %version, "installed Composer");
    Ok(())
}

/// A phar needs a PHP to run it.
const NEEDS_PHP: ToolError = ToolError::UnsupportedHost("Composer (requires an installed PHP)");

/// The Composer version an install without a choice would pick today, also for the
/// update poll. Fails when no managed PHP is installed.
pub(crate) async fn latest(dirs: &PlatformDirs, dl: &dyn Downloader) -> Result<String, ToolError> {
    let Some(host_id) = installed_versions(dirs).into_iter().map(version_id).max() else {
        return Err(NEEDS_PHP);
    };
    let versions = fetch_versions(dl).await?;
    choose_version(&versions, Some(host_id)).ok_or(ToolError::Download(
        "composer /versions: no stable version".to_owned(),
    ))
}

async fn fetch_versions(dl: &dyn Downloader) -> Result<Versions, ToolError> {
    let bytes = dl
        .download(VERSIONS_URL)
        .await
        .map_err(|e| ToolError::Download(format!("composer /versions: {e}")))?;
    serde_json::from_slice::<Versions>(&bytes)
        .map_err(|e| ToolError::Download(format!("composer /versions parse: {e}")))
}

/// Parse a `composer.phar.sha256sum` sidecar (a single `<hex>  composer.phar` line).
async fn fetch_sha256sum(dl: &dyn Downloader, url: &str) -> Result<String, ToolError> {
    let bytes = dl
        .download(url)
        .await
        .map_err(|e| ToolError::Download(format!("composer sha256sum: {e}")))?;
    let text = String::from_utf8_lossy(&bytes);
    let token = text.split_whitespace().next().unwrap_or("");
    if token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(token.to_ascii_lowercase())
    } else {
        Err(ToolError::Download(
            "composer sha256sum: bad format".to_owned(),
        ))
    }
}

/// Unused locally (the `composer` shim target is the `cipi-local` binary, resolved in
/// `tools::shim_links`), but kept for symmetry with the other tools' modules.
#[cfg(unix)]
#[allow(dead_code)]
pub(crate) fn shim_source(_dirs: &PlatformDirs) -> Option<&'static Path> {
    None
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic)]
mod tests {
    use super::*;

    fn versions_json() -> &'static str {
        r#"{"stable":[
            {"path":"/download/2.10.1/composer.phar","version":"2.10.1","min-php":70205},
            {"path":"/download/2.2.22/composer.phar","version":"2.2.22","min-php":50302}
        ]}"#
    }

    #[test]
    fn version_id_encodes_php() {
        assert_eq!(version_id(PhpVersion::new(8, 4)), 80_400);
    }

    #[test]
    fn valid_version_rejects_injection() {
        assert!(valid_version("2.10.1"));
        assert!(!valid_version("../evil"));
        assert!(!valid_version("v2.0"));
    }

    #[test]
    fn choose_version_honours_min_php() {
        let v: Versions = serde_json::from_str(versions_json()).unwrap();
        assert_eq!(choose_version(&v, Some(80_400)).as_deref(), Some("2.10.1"));
        assert_eq!(choose_version(&v, Some(70_000)).as_deref(), Some("2.2.22"));
        assert_eq!(choose_version(&v, None).as_deref(), Some("2.10.1"));
    }

    #[test]
    fn choose_version_none_when_host_too_old() {
        let v: Versions = serde_json::from_str(versions_json()).unwrap();
        assert_eq!(choose_version(&v, Some(50_000)), None);
    }

    #[test]
    fn choose_version_skips_invalid_version_strings() {
        let v: Versions = serde_json::from_str(
            r#"{"stable":[
                {"path":"x","version":"../evil","min-php":50302},
                {"path":"y","version":"2.7.9","min-php":50302}
            ]}"#,
        )
        .unwrap();
        assert_eq!(choose_version(&v, Some(80_000)).as_deref(), Some("2.7.9"));
    }

    #[test]
    fn version_id_minor_offsets() {
        assert_eq!(version_id(PhpVersion::new(7, 2)), 70_200);
        assert_eq!(version_id(PhpVersion::new(8, 0)), 80_000);
    }

    #[test]
    fn valid_version_edge_cases() {
        assert!(valid_version("8"));
        assert!(!valid_version(""));
        assert!(!valid_version(".5"));
        assert!(!valid_version("1..2"));
        assert!(!valid_version("1.2-rc"));
    }

    const PACKAGIST: &str = r#"{"packages":{"composer/composer":[
        {"version":"2.8.11"},{"version":"2.10.1"},{"version":"2.10.0"},
        {"version":"2.11.0-RC1"},{"version":"dev-main"},{"version":"2.8.12"},
        {"version":"2.2.22"},{"version":"1.10.27"},{"name":"no version"}
    ]}}"#;

    /// Serves the lists and, for each version, a phar with its checksum.
    fn upstream(versions: &[&str]) -> crate::test_support::UrlDl {
        use sha2::Digest as _;
        versions.iter().fold(
            crate::test_support::UrlDl::default()
                .with(VERSIONS_URL, versions_json())
                .with(RELEASES_URL, PACKAGIST),
            |dl, v| {
                let phar = phar(v);
                let sum = hex::encode(sha2::Sha256::digest(phar.as_bytes()));
                let url = format!("{DOWNLOAD_BASE}/{v}/composer.phar");
                dl.with(&url, &phar).with(
                    &format!("{url}.sha256sum"),
                    &format!("{sum}  composer.phar\n"),
                )
            },
        )
    }

    fn phar(version: &str) -> String {
        format!("<?php class Composer {{ const VERSION = '{version}'; }}")
    }

    fn status(dirs: &PlatformDirs) -> (Option<String>, bool) {
        let s = crate::tools::status(dirs, Tool::Composer, None);
        (s.version, s.pinned)
    }

    #[tokio::test]
    async fn a_chosen_version_stays_until_the_latest_is_installed() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = crate::test_support::dirs_in(tmp.path());
        crate::test_support::fake_php(&dirs, "8.4");
        let dl = upstream(&["2.8.12", "2.10.1"]);

        install(&dirs, &dl, Some("2.8.12")).await.unwrap();
        assert_eq!(status(&dirs), (Some("2.8.12".into()), true));

        install(&dirs, &dl, None).await.unwrap();
        assert_eq!(status(&dirs), (Some("2.10.1".into()), false));
    }

    #[tokio::test]
    async fn an_unknown_version_changes_nothing() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = crate::test_support::dirs_in(tmp.path());
        crate::test_support::fake_php(&dirs, "8.4");
        let dl = upstream(&["2.10.1"]);
        install(&dirs, &dl, None).await.unwrap();
        for wanted in ["2.99.0", "1.10.27", "2.11.0-RC1", "../evil", ""] {
            assert!(
                matches!(
                    install(&dirs, &dl, Some(wanted)).await,
                    Err(ToolError::UnknownVersion { .. })
                ),
                "{wanted}"
            );
        }
        assert_eq!(status(&dirs), (Some("2.10.1".into()), false));
    }

    #[tokio::test]
    async fn choices_hold_the_newest_release_of_each_line() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = crate::test_support::dirs_in(tmp.path());
        crate::test_support::fake_php(&dirs, "8.4");
        let (latest, versions) = choices(&dirs, &upstream(&[])).await.unwrap();
        assert_eq!(latest, "2.10.1");
        assert_eq!(versions, ["2.10.1", "2.8.12", "2.2.22"]);
    }

    #[tokio::test]
    async fn a_phar_that_updated_itself_reports_its_own_version() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = crate::test_support::dirs_in(tmp.path());
        crate::test_support::fake_php(&dirs, "8.4");
        install(&dirs, &upstream(&["2.8.12"]), Some("2.8.12"))
            .await
            .unwrap();
        let phar_file = phar_path(&dirs);
        std::fs::write(&phar_file, phar("2.10.1")).unwrap();
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(1);
        std::fs::File::options()
            .write(true)
            .open(&phar_file)
            .unwrap()
            .set_modified(later)
            .unwrap();
        assert_eq!(status(&dirs), (Some("2.10.1".into()), false));
    }

    #[test]
    fn version_in_phar_reads_the_constant_only() {
        assert_eq!(
            version_in_phar(phar("2.8.12").as_bytes()).as_deref(),
            Some("2.8.12")
        );
        for other in [
            "",
            "const VERSION = '",
            "const VERSION = '@package_version@';",
        ] {
            assert_eq!(version_in_phar(other.as_bytes()), None, "{other}");
        }
    }

    struct ShaDownloader(Vec<u8>);

    #[async_trait::async_trait]
    impl Downloader for ShaDownloader {
        async fn download(&self, _url: &str) -> Result<Vec<u8>, cipi_php::DownloadError> {
            Ok(self.0.clone())
        }
    }

    #[tokio::test]
    async fn fetch_sha256sum_parses_sidecar() {
        let hex = "a".repeat(64);
        let body = format!("{hex}  composer.phar\n");
        let dl = ShaDownloader(body.into_bytes());
        assert_eq!(fetch_sha256sum(&dl, "url").await.unwrap(), hex);
    }

    #[tokio::test]
    async fn fetch_sha256sum_rejects_bad_format() {
        let dl = ShaDownloader(b"deadbeef  composer.phar\n".to_vec());
        assert!(fetch_sha256sum(&dl, "url").await.is_err());
        let hex = "A".repeat(64);
        let dl2 = ShaDownloader(format!("{hex}  composer.phar").into_bytes());
        assert_eq!(fetch_sha256sum(&dl2, "url").await.unwrap(), "a".repeat(64));
    }
}
