//! A local site as the areas need it to work in its folder: where it is, which
//! PHP serves it, and the `PATH` on which `php`, `composer`, `wp` and `node`
//! are the ones Cipi chose for it.

use std::ffi::{OsStr, OsString};
use std::path::{Component, Path, PathBuf};

use cipi_core::{PhpVersion, Site};
use cipi_ipc::{Request, Response, SiteEntry};
use cipi_platform::{ActivePaths, Paths, PlatformDirs};

use crate::error::GuiError;
use crate::ipc::exchange;

/// A site and what its commands run with.
#[derive(Debug, Clone)]
pub struct SiteEnv {
    pub entry: SiteEntry,
    dirs: PlatformDirs,
}

/// Every site, as the daemon lists them.
pub async fn all() -> Result<Vec<SiteEnv>, GuiError> {
    let dirs = ActivePaths::new()
        .resolve()
        .map_err(|e| GuiError::internal(e.to_string()))?;
    match exchange(&Request::ListSites).await? {
        Response::Sites { sites, .. } => Ok(sites
            .into_iter()
            .map(|entry| SiteEnv {
                entry,
                dirs: dirs.clone(),
            })
            .collect()),
        Response::Error { message, .. } => Err(GuiError::internal(message)),
        _ => Err(GuiError::internal("the daemon did not list the sites")),
    }
}

/// What the name of a brief without a project starts with: no site has a `:`.
pub const LOOSE: &str = "brief:";

/// What stands for every project at once where the name of one is expected.
pub const EVERYWHERE: &str = "agent:";

/// Every project of this computer, by the name it goes by here, and its
/// folder. With `among`, only those.
pub async fn everyone(among: &[String]) -> Result<Vec<(String, PathBuf)>, GuiError> {
    let sites = all().await?;
    let loose = std::fs::read_dir(loose_home())
        .into_iter()
        .flatten()
        .flatten()
        .filter(|f| f.path().is_dir())
        .filter_map(|f| Some((f.file_name().into_string().ok()?, f.path())))
        .filter(|(name, _)| is_plain(name))
        .map(|(name, root)| (format!("{LOOSE}{name}"), root));
    let mut found: Vec<(String, PathBuf)> = sites
        .iter()
        .map(|s| (s.name().to_owned(), s.root().to_path_buf()))
        .chain(loose)
        .filter(|(name, root)| (among.is_empty() || among.contains(name)) && root.is_dir())
        .collect();
    found.sort();
    Ok(found)
}

/// Where each of these projects is. One that is not there any more is left out.
pub async fn roots(sites: Vec<String>) -> Result<Vec<(String, PathBuf)>, GuiError> {
    let known = if sites.iter().all(|s| s.starts_with(LOOSE)) {
        Vec::new()
    } else {
        all().await?
    };
    let mut out = Vec::new();
    for site in sites {
        let root = if site.starts_with(LOOSE) {
            find(&site).await.ok().map(|s| s.root().to_path_buf())
        } else {
            known
                .iter()
                .find(|s| s.name() == site)
                .map(|s| s.root().to_path_buf())
        };
        if let Some(root) = root {
            out.push((site, root));
        }
    }
    Ok(out)
}

/// Cipi's own commands, for work that is in no site.
pub fn shims() -> Result<PathBuf, GuiError> {
    let dirs = ActivePaths::new()
        .resolve()
        .map_err(|e| GuiError::internal(e.to_string()))?;
    Ok(dirs.data.join("bin"))
}

/// Where the briefs without a project are.
pub fn loose_home() -> PathBuf {
    crate::daemon::home_dir().unwrap_or_default().join("Briefs")
}

/// A name that is a folder of ours and nothing else.
pub fn is_plain(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('-')
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// A brief without a project, as the folder of a site: an assistant works in
/// it before there is any code.
fn loose(name: &str) -> Result<SiteEnv, GuiError> {
    let gone = || GuiError {
        code: "not_found".to_owned(),
        message: "This brief is not here any more.".to_owned(),
    };
    let root = loose_home().join(name);
    if !is_plain(name) || !root.is_dir() {
        return Err(gone());
    }
    let dirs = ActivePaths::new()
        .resolve()
        .map_err(|e| GuiError::internal(e.to_string()))?;
    let site = Site::parked(name, root, PhpVersion::new(8, 4)).map_err(|_| gone())?;
    let entry = serde_json::to_value(site)
        .and_then(serde_json::from_value)
        .map_err(|e| GuiError::internal(e.to_string()))?;
    Ok(SiteEnv { entry, dirs })
}

/// The site called `name`.
pub async fn find(name: &str) -> Result<SiteEnv, GuiError> {
    if let Some(name) = name.strip_prefix(LOOSE) {
        return loose(name);
    }
    all()
        .await?
        .into_iter()
        .find(|s| s.name() == name)
        .ok_or_else(|| GuiError {
            code: "not_found".to_owned(),
            message: format!("There is no site called {name} any more."),
        })
}

impl SiteEnv {
    pub fn name(&self) -> &str {
        self.entry.site.name()
    }

    /// The folder of the project, which holds `composer.json` and `.env`.
    pub fn root(&self) -> &Path {
        self.entry.site.document_root()
    }

    /// The PHP the site is served with. It may not be installed: see
    /// [`SiteEnv::php`].
    fn php_path(&self) -> PathBuf {
        let v = self.entry.site.php();
        self.dirs
            .data
            .join("php")
            .join(format!("php-{}.{}", v.major, v.minor))
            .join("bin")
            .join("php")
    }

    /// The command line PHP of the site.
    pub fn php(&self) -> Result<PathBuf, GuiError> {
        let path = self.php_path();
        if path.is_file() {
            return Ok(path);
        }
        let v = self.entry.site.php();
        Err(GuiError {
            code: "php_missing".to_owned(),
            message: format!("PHP {v} is not installed. Install it in Local, PHP."),
        })
    }

    /// The `PHPRC` that gives a command the PHP settings of Cipi.
    pub fn phprc(&self) -> Option<PathBuf> {
        let v = self.entry.site.php();
        [
            format!("php-cli-{}.{}.ini", v.major, v.minor),
            "php-cli.ini".to_owned(),
        ]
        .into_iter()
        .map(|name| self.dirs.data.join(name))
        .find(|p| p.is_file())
    }

    /// Cipi's own `php`, `composer`, `wp` and `node`: each picks the version
    /// of the site it is started in.
    pub fn shims(&self) -> PathBuf {
        self.dirs.data.join("bin")
    }

    /// `PATH` with Cipi's commands ahead of the computer's.
    pub fn path(&self) -> OsString {
        ahead(&self.shims(), std::env::var_os("PATH").as_deref())
    }

    /// The same with `rest` in place of the `PATH` of the app.
    pub fn path_with(&self, rest: &str) -> OsString {
        ahead(&self.shims(), Some(OsStr::new(rest)))
    }

    /// A program started in the folder of the site, with its `PATH`. Killed
    /// with the handle, so leaving a page cannot strand it.
    pub fn command(&self, program: impl AsRef<OsStr>) -> tokio::process::Command {
        let mut cmd = tokio::process::Command::new(program);
        cmd.current_dir(self.root())
            .env("PATH", self.path())
            .kill_on_drop(true);
        cmd
    }

    /// The site's PHP with `args`, in its folder.
    pub fn php_command<I, S>(&self, args: I) -> Result<tokio::process::Command, GuiError>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        let mut cmd = self.command(self.php()?);
        cmd.args(args);
        if let Some(rc) = self.phprc() {
            cmd.env("PHPRC", rc);
        }
        Ok(cmd)
    }

    /// The absolute path of `relative` in the folder of the site. Nothing
    /// outside it is ever reached: neither with `..` nor through a link. The
    /// file itself may be missing, its folder may not.
    pub fn inside(&self, relative: &str) -> Result<PathBuf, GuiError> {
        inside(self.root(), relative)
    }
}

fn ahead(first: &Path, rest: Option<&OsStr>) -> OsString {
    let usual = OsStr::new("/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin");
    let rest = rest.filter(|r| !r.is_empty()).unwrap_or(usual);
    let paths = std::iter::once(first.to_path_buf()).chain(std::env::split_paths(rest));
    std::env::join_paths(paths).unwrap_or_else(|_| rest.to_owned())
}

fn outside() -> GuiError {
    GuiError {
        code: "invalid".to_owned(),
        message: "That is not in the folder of the site.".to_owned(),
    }
}

/// See [`SiteEnv::inside`].
pub fn inside(root: &Path, relative: &str) -> Result<PathBuf, GuiError> {
    let relative = Path::new(relative);
    let plain = relative
        .components()
        .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    if !plain || relative.to_string_lossy().contains('\0') {
        return Err(outside());
    }
    let gone = |e: std::io::Error| GuiError {
        code: "not_found".to_owned(),
        message: format!("{} cannot be read: {e}", relative.display()),
    };
    let root = root.canonicalize().map_err(gone)?;
    let wanted = root.join(relative);
    let real = match wanted.canonicalize() {
        Ok(real) => real,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let (Some(parent), Some(name)) = (wanted.parent(), wanted.file_name()) else {
                return Err(outside());
            };
            // A link to nowhere is not a missing file: writing would follow it.
            if wanted.symlink_metadata().is_ok() {
                return Err(outside());
            }
            parent.canonicalize().map_err(gone)?.join(name)
        }
        Err(e) => return Err(gone(e)),
    };
    if real.starts_with(&root) {
        Ok(real)
    } else {
        Err(outside())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn stays_in_the_folder_of_the_site() {
        let home = std::env::temp_dir().join(format!("cipi-inside-{}", std::process::id()));
        let root = home.join("shop");
        std::fs::create_dir_all(root.join("app")).unwrap();
        std::fs::write(home.join("secret"), "x").unwrap();
        std::fs::write(root.join("app/User.php"), "x").unwrap();
        let real = root.canonicalize().unwrap();

        assert_eq!(inside(&root, "").unwrap(), real);
        assert_eq!(
            inside(&root, "app/User.php").unwrap(),
            real.join("app/User.php")
        );
        assert_eq!(
            inside(&root, "app/New.php").unwrap(),
            real.join("app/New.php")
        );
        for bad in ["../secret", "app/../../secret", "/etc/passwd"] {
            assert_eq!(inside(&root, bad).unwrap_err().code, "invalid", "{bad}");
        }
        assert_eq!(inside(&root, "gone/New.php").unwrap_err().code, "not_found");

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(home.join("secret"), root.join("link")).unwrap();
            std::os::unix::fs::symlink(home.join("nowhere"), root.join("dangling")).unwrap();
            assert_eq!(inside(&root, "link").unwrap_err().code, "invalid");
            assert_eq!(inside(&root, "dangling").unwrap_err().code, "invalid");
        }
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn cipi_comes_first_on_the_path() {
        let path = ahead(Path::new("/d/bin"), Some(OsStr::new("/usr/bin:/bin")));
        assert_eq!(path, "/d/bin:/usr/bin:/bin");
        assert!(ahead(Path::new("/d/bin"), None)
            .to_string_lossy()
            .starts_with("/d/bin:/usr/local/bin"));
    }
}
