use std::path::{Path, PathBuf};

/// The oldest PHP the package runs on.
pub const MINIMUM_PHP: (u32, u32) = (8, 3);

/// A PHP to run the connectors with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Php {
    /// Its command line program.
    pub binary: PathBuf,
    /// `8.4`, or empty for one that is not Cipi's.
    pub version: String,
    /// One of Cipi's has every extension built in, so it needs no `php.ini`,
    /// and what the user put in theirs cannot get in the way.
    pub built_in: bool,
}

/// The newest PHP in `root` (`{data}/php`) that can run the connectors.
#[must_use]
pub fn installed(root: &Path) -> Option<Php> {
    let entries = std::fs::read_dir(root).ok()?;
    entries
        .flatten()
        .filter_map(|entry| {
            let version = version_of(&entry.file_name().to_string_lossy())?;
            let binary = entry.path().join("bin/php");
            (version >= MINIMUM_PHP && binary.is_file()).then_some((version, binary))
        })
        .max_by_key(|(version, _)| *version)
        .map(|((major, minor), binary)| Php {
            binary,
            version: format!("{major}.{minor}"),
            built_in: true,
        })
}

/// `php-8.4` as `(8, 4)`.
fn version_of(folder: &str) -> Option<(u32, u32)> {
    let (major, minor) = folder.strip_prefix("php-")?.split_once('.')?;
    Some((major.parse().ok()?, minor.parse().ok()?))
}

/// Whether `dir` holds the package with its dependencies.
#[must_use]
pub fn is_package(dir: &Path) -> bool {
    [
        "bin/bootstrap.php",
        "src/Host/Host.php",
        "vendor/autoload.php",
    ]
    .iter()
    .all(|file| dir.join(file).is_file())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_compared_as_numbers() {
        assert_eq!(version_of("php-8.10"), Some((8, 10)));
        for other in ["php-8", "php-", "8.4", "php-8.x", "php-8.4.partial"] {
            assert_eq!(version_of(other), None, "{other}");
        }
    }

    #[test]
    fn the_newest_php_that_is_complete_is_taken() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(installed(&dir.path().join("none")), None);
        for (folder, complete) in [
            ("php-8.2", true),
            ("php-8.3", true),
            ("php-8.10", true),
            ("php-8.11", false),
        ] {
            let bin = dir.path().join(folder).join("bin");
            std::fs::create_dir_all(&bin).unwrap();
            if complete {
                std::fs::write(bin.join("php"), "").unwrap();
            }
        }
        let found = installed(dir.path()).unwrap();
        assert_eq!(found.version, "8.10");
        assert!(found.binary.ends_with("php-8.10/bin/php"));
    }

    #[test]
    fn an_old_php_alone_is_none() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("php-8.2/bin")).unwrap();
        std::fs::write(dir.path().join("php-8.2/bin/php"), "").unwrap();
        assert_eq!(installed(dir.path()), None);
    }
}
