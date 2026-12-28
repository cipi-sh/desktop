//! cipi-cli installer - the command line of Cipi servers, one static binary
//! from the cipi-sh/cli GitHub releases.
//!
//! It lives at `{data}/tools/cipi-cli/cipi-cli` and runs through the cipi
//! multi-call shim, which adds the outbound proxy environment. It is not
//! `cipi-local`: that one drives this machine, `cipi-cli` drives the servers.
//!
//! The highest stable version wins, as in `cipi-cli update`, and not the
//! release GitHub calls the latest. Integrity is **fail-closed** against the
//! `checksums.txt` published beside the binaries.

use cipi_core::Language;
use cipi_i18n::tr;
use cipi_php::{current_os_arch, Arch, Downloader, Os};
use cipi_platform::PlatformDirs;
use serde::Deserialize;

use super::{
    note, set_mode_755, stage_and_swap, valid_tag, verify_sha256, ProgressTx, TempDownload, Tool,
    ToolError,
};

/// The release list (newest first); one page reaches the newest version.
const RELEASES_API: &str = "https://api.github.com/repos/cipi-sh/cli/releases?per_page=30";

/// Base of the release asset download URLs.
const RELEASE_BASE: &str = "https://github.com/cipi-sh/cli/releases/download";

/// File name of the binary in the tool dir.
const BINARY: &str = "cipi-cli";

#[derive(Debug, Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
}

/// The name of the binary built for `os` and `arch`.
fn asset_name(os: Os, arch: Arch) -> &'static str {
    match (os, arch) {
        (Os::Macos, Arch::X86_64) => "cipi-cli-darwin-amd64",
        (Os::Macos, Arch::Aarch64) => "cipi-cli-darwin-arm64",
        (Os::Linux, Arch::X86_64) => "cipi-cli-linux-amd64",
        (Os::Linux, Arch::Aarch64) => "cipi-cli-linux-arm64",
    }
}

/// The highest stable, non-draft release whose tag is a safe `vX.Y.Z`.
fn pick_latest(releases: &[Release]) -> Option<&str> {
    releases
        .iter()
        .filter(|r| !r.draft && !r.prerelease && valid_tag(&r.tag_name))
        .filter_map(|r| Some((cipi_update::parse_tag(&r.tag_name)?, r.tag_name.as_str())))
        .filter(|(version, _)| version.pre.is_empty())
        .max_by(|a, b| a.0.cmp(&b.0))
        .map(|(_, tag)| tag)
}

/// The lowercase SHA-256 hex of `asset` in a `sha256sum` listing.
fn checksum(listing: &str, asset: &str) -> Option<String> {
    listing.lines().find_map(|line| {
        let (hex, name) = line.split_once(char::is_whitespace)?;
        let name = name.trim_start().trim_start_matches('*').trim_end();
        (name == asset && hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
            .then(|| hex.to_ascii_lowercase())
    })
}

/// The latest release tag (`v1.9.1`), for the update poll.
pub(crate) async fn latest(dl: &dyn Downloader) -> Result<String, ToolError> {
    let body = dl
        .download(RELEASES_API)
        .await
        .map_err(|e| ToolError::Download(format!("{BINARY} releases: {e}")))?;
    let releases: Vec<Release> = serde_json::from_slice(&body)
        .map_err(|e| ToolError::Download(format!("{BINARY} releases parse: {e}")))?;
    pick_latest(&releases)
        .map(str::to_owned)
        .ok_or_else(|| ToolError::Download(format!("{BINARY}: no release found")))
}

/// Install the latest cipi-cli for the host into `{data}/tools/cipi-cli/`.
pub async fn install(
    dirs: &PlatformDirs,
    dl: &dyn Downloader,
    lang: Language,
    progress: Option<&ProgressTx>,
) -> Result<(), ToolError> {
    let (os, arch) = current_os_arch().map_err(|_| ToolError::UnsupportedHost(BINARY))?;
    let asset = asset_name(os, arch);

    note(
        progress,
        tr!(lang, "daemon-tools-fetching-release", tool = BINARY),
    );
    let tag = latest(dl).await?;
    let listing = dl
        .download(&format!("{RELEASE_BASE}/{tag}/checksums.txt"))
        .await
        .map_err(|e| ToolError::Download(format!("{BINARY} checksums: {e}")))?;
    let want_sha = checksum(&String::from_utf8_lossy(&listing), asset).ok_or_else(|| {
        ToolError::Download(format!(
            "{BINARY}: no sha256 checksum published for {asset}"
        ))
    })?;

    note(
        progress,
        tr!(lang, "daemon-tools-downloading", asset = asset),
    );
    let binary = crate::download::fetch(
        dl,
        &crate::download::downloads_dir(dirs),
        &format!("{RELEASE_BASE}/{tag}/{asset}"),
        &crate::download::no_progress,
    )
    .await
    .map_err(|e| ToolError::Download(format!("{asset}: {e}")))?;
    super::go::off_executor(|| verify_and_place(dirs, &tag, asset, &binary, &want_sha))?;
    note(
        progress,
        tr!(
            lang,
            "daemon-tools-installed-version",
            tool = BINARY,
            version = tag.as_str()
        ),
    );
    tracing::info!(version = %tag, "installed cipi-cli");
    Ok(())
}

/// Verify the downloaded binary and stage it as an executable.
fn verify_and_place(
    dirs: &PlatformDirs,
    tag: &str,
    asset: &str,
    binary: &TempDownload,
    want_sha: &str,
) -> Result<(), ToolError> {
    verify_sha256(binary, want_sha, asset)?;
    stage_and_swap(dirs, Tool::CipiCli, tag, |staging| {
        let dest = staging.join(BINARY);
        std::fs::copy(binary.path(), &dest)
            .map_err(|e| ToolError::Io(format!("{}: {e}", dest.display())))?;
        set_mode_755(&dest)
    })
}

/// A release list shaped like GitHub's: a draft, a prerelease, a hostile tag
/// and a patch of an old version published after the newest one.
#[cfg(test)]
pub(crate) const RELEASES_FIXTURE: &str = r#"[
  { "tag_name": "v2.1.0", "draft": true, "prerelease": false },
  { "tag_name": "v2.0.0-rc.1", "draft": false, "prerelease": true },
  { "tag_name": "v9.9.9/../x", "draft": false, "prerelease": false },
  { "tag_name": "v1.8.4", "draft": false, "prerelease": false },
  { "tag_name": "v1.9.1", "draft": false, "prerelease": false },
  { "tag_name": "v1.9.0", "draft": false, "prerelease": false }
]"#;

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::panic, clippy::indexing_slicing)]

    use super::*;
    use crate::test_support::{dirs_in, UrlDl};

    const PROGRAM: &str = "#!/bin/sh\necho cipi-cli\n";

    fn host() -> &'static str {
        let (os, arch) = current_os_arch().unwrap();
        asset_name(os, arch)
    }

    fn served(listing: &str) -> UrlDl {
        UrlDl::default()
            .with(RELEASES_API, RELEASES_FIXTURE)
            .with(&format!("{RELEASE_BASE}/v1.9.1/checksums.txt"), listing)
            .with(&format!("{RELEASE_BASE}/v1.9.1/{}", host()), PROGRAM)
    }

    #[test]
    fn a_checksum_is_read_for_the_exact_name() {
        let sha = "a".repeat(64);
        let listing = format!(
            "{}  cipi-cli-linux-amd64.exe\n{sha}  cipi-cli-linux-amd64\n{} *cipi-cli-linux-arm64\nshort  cipi-cli-darwin-arm64\n",
            "b".repeat(64),
            "C".repeat(64),
        );
        for (asset, want) in [
            ("cipi-cli-linux-amd64", Some(sha)),
            ("cipi-cli-linux-arm64", Some("c".repeat(64))),
            ("cipi-cli-darwin-arm64", None),
            ("cipi-cli-darwin-amd64", None),
        ] {
            assert_eq!(checksum(&listing, asset), want, "{asset}");
        }
    }

    #[tokio::test]
    async fn latest_is_the_highest_stable_version() {
        let dl = UrlDl::default().with(RELEASES_API, RELEASES_FIXTURE);
        assert_eq!(latest(&dl).await.unwrap(), "v1.9.1");
        assert!(latest(&UrlDl::default()).await.is_err());
        let none = UrlDl::default().with(RELEASES_API, "[]");
        assert!(matches!(latest(&none).await, Err(ToolError::Download(_))));
    }

    #[tokio::test]
    async fn install_places_the_program_and_its_version() {
        let tmp = tempfile::tempdir().unwrap();
        let dirs = dirs_in(tmp.path());
        let sha = crate::ext_install::sha256_hex(PROGRAM.as_bytes());
        let dl = served(&format!("{sha}  {}\n", host()));
        install(&dirs, &dl, Language::En, None).await.unwrap();

        let path = super::super::tool_dir(&dirs, Tool::CipiCli).join(BINARY);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), PROGRAM);
        assert_eq!(
            super::super::installed_version(&dirs, Tool::CipiCli, None).as_deref(),
            Some("v1.9.1")
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o755);
        }
    }

    #[tokio::test]
    async fn install_needs_a_checksum_that_matches() {
        for listing in [
            String::new(),
            format!("{}  {}\n", "f".repeat(64), host()),
            format!("{}  cipi-cli-other\n", "f".repeat(64)),
        ] {
            let tmp = tempfile::tempdir().unwrap();
            let dirs = dirs_in(tmp.path());
            assert!(
                install(&dirs, &served(&listing), Language::En, None)
                    .await
                    .is_err(),
                "{listing}"
            );
            assert!(!super::super::tool_dir(&dirs, Tool::CipiCli).exists());
        }
    }
}
