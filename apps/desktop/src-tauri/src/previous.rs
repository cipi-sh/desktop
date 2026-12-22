//! What Cipi 2 left on this computer.
//!
//! It ran on macOS only, as a login agent of its own, and kept its local sites
//! in `cipi-desktop.json`. Its servers are read by `cipi-remote`; this is about
//! the local environment: stop the old service, which would hold the ports of
//! the new one, and offer its folders and sites.

use std::path::Path;

use serde::{Deserialize, Serialize};

/// The local sites of Cipi 2 that are still on disk.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct PreviousSetup {
    /// Folders whose every project was a site.
    pub folders: Vec<String>,
    /// The sites with settings of their own, or outside those folders.
    pub sites: Vec<PreviousSite>,
    /// It has databases, which stay where they are.
    pub databases: bool,
}

/// One site of Cipi 2.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct PreviousSite {
    /// The name before `.test`.
    pub name: String,
    /// The project's folder.
    pub path: String,
    /// The PHP version it was pinned to.
    pub php: Option<String>,
    /// Served over HTTPS, as every site was unless told otherwise.
    pub secure: bool,
    /// Its project is in one of the folders: the site comes with the folder.
    pub parked: bool,
}

#[derive(Deserialize)]
struct File {
    #[serde(default)]
    local: Option<Local>,
}

#[derive(Deserialize)]
struct Local {
    #[serde(default)]
    parked: Option<Vec<String>>,
    #[serde(default)]
    sites: Option<Vec<Site>>,
}

#[derive(Deserialize)]
struct Site {
    name: String,
    path: String,
    #[serde(default)]
    php: Option<String>,
    #[serde(default)]
    secure: Option<bool>,
    #[serde(default)]
    parked: bool,
}

/// The sites in Cipi 2's file whose folders pass `exists`. Anything unreadable
/// counts as nothing: a first run must not fail over it.
fn read(bytes: &[u8], databases: bool, exists: impl Fn(&Path) -> bool) -> Option<PreviousSetup> {
    let local = serde_json::from_slice::<File>(bytes).ok()?.local?;
    let present = |path: &str| exists(Path::new(path));
    let folders: Vec<String> = local
        .parked
        .unwrap_or_default()
        .into_iter()
        .filter(|path| present(path))
        .collect();
    let sites: Vec<PreviousSite> = local
        .sites
        .unwrap_or_default()
        .into_iter()
        .filter(|site| present(&site.path))
        .map(|site| PreviousSite {
            name: site.name,
            path: site.path,
            php: site.php.filter(|php| !php.is_empty()),
            secure: site.secure.unwrap_or(true),
            parked: site.parked,
        })
        .collect();
    if folders.is_empty() && sites.is_empty() {
        return None;
    }
    Some(PreviousSetup {
        folders,
        sites,
        databases,
    })
}

/// What Cipi 2 served on this Mac, or `None`.
#[tauri::command]
pub fn previous_setup() -> Option<PreviousSetup> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let base = dirs_home()?.join("Library/Application Support/Cipi");
    let bytes = std::fs::read(base.join("cipi-desktop.json")).ok()?;
    let databases = base.join("local/data.sparseimage").exists();
    read(&bytes, databases, Path::is_dir)
}

fn dirs_home() -> Option<std::path::PathBuf> {
    std::env::var_os("HOME").map(std::path::PathBuf::from)
}

/// Stop Cipi 2's service and forget it. Its agent points at `cipid` inside the
/// app, so left in place it would start this version's service a second time.
#[cfg(target_os = "macos")]
pub(crate) fn retire_agent(uid: u32) {
    const LABEL: &str = "sh.cipi.cipid";
    let Some(home) = dirs_home() else { return };
    let plist = home.join(format!("Library/LaunchAgents/{LABEL}.plist"));
    if !plist.exists() {
        return;
    }
    tracing::info!("stopping the service of Cipi 2");
    if let Err(e) = std::process::Command::new("/bin/launchctl")
        .args(["bootout", &format!("gui/{uid}/{LABEL}")])
        .output()
    {
        tracing::warn!(error = %e, "could not stop the service of Cipi 2");
    }
    if let Err(e) = std::fs::remove_file(&plist) {
        tracing::warn!(error = %e, "could not remove the login agent of Cipi 2");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILE: &str = r#"{"version":1,"servers":[],"local":{
        "tld":"test","default_php":"8.4","setup_done":true,"services":["mariadb"],
        "parked":["/Users/a/Code","/Users/a/Gone"],
        "sites":[
            {"name":"shop","path":"/Users/a/Code/shop","php":"8.3","parked":true},
            {"name":"docs","path":"/Users/a/docs","secure":false,"cipi":{"server":"web","app":"docs"}},
            {"name":"old","path":"/Users/a/Gone/old"}
        ]}}"#;

    fn site(name: &str, path: &str, php: Option<&str>, secure: bool, parked: bool) -> PreviousSite {
        PreviousSite {
            name: name.into(),
            path: path.into(),
            php: php.map(Into::into),
            secure,
            parked,
        }
    }

    #[test]
    fn reads_the_folders_and_sites_still_on_disk() {
        let setup = read(FILE.as_bytes(), true, |path| {
            !path.starts_with("/Users/a/Gone")
        });
        assert_eq!(
            setup,
            Some(PreviousSetup {
                folders: vec!["/Users/a/Code".into()],
                sites: vec![
                    site("shop", "/Users/a/Code/shop", Some("8.3"), true, true),
                    site("docs", "/Users/a/docs", None, false, false),
                ],
                databases: true,
            })
        );
    }

    #[test]
    fn offers_nothing_when_there_is_nothing_to_bring() {
        for (file, exists) in [
            (FILE, false),
            ("nope", true),
            ("{}", true),
            (r#"{"local":null}"#, true),
            (r#"{"local":{"parked":null,"sites":null}}"#, true),
            (r#"{"local":{"parked":[],"sites":[]}}"#, true),
        ] {
            assert_eq!(read(file.as_bytes(), true, |_| exists), None, "{file}");
        }
    }
}
