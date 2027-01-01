//! The pictures in a folder, with how large they are.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use ignore::WalkBuilder;
use serde::Serialize;

/// What the page can open.
const KINDS: [&str; 11] = [
    "png", "jpg", "jpeg", "webp", "avif", "gif", "svg", "ico", "bmp", "heic", "tiff",
];
/// Folders with pictures nobody here made.
const SKIP: [&str; 8] = [
    "node_modules",
    "vendor",
    "wp-includes",
    "wp-admin",
    "cache",
    "bower_components",
    "framework",
    "coverage",
];
const MOST: usize = 5000;

/// A picture that is there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    /// From the folder, or whole when it was given by itself.
    pub path: String,
    /// Bytes.
    pub size: u64,
    /// Pixels, when the file says.
    pub width: Option<u32>,
    /// The same.
    pub height: Option<u32>,
    /// When it was changed, in seconds since 1970.
    pub at: u64,
}

/// Whether the name is the one of a picture.
#[must_use]
pub fn is_picture(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| KINDS.contains(&e.to_ascii_lowercase().as_str()))
}

/// The pictures under `root`, and whether there are more. Hidden folders and
/// those of packages are left out.
#[must_use]
pub fn look(root: &Path) -> (Vec<Found>, bool) {
    if root.is_file() {
        let found = is_picture(root).then(|| one(root, root.to_string_lossy().into_owned()));
        return (found.flatten().into_iter().collect(), false);
    }
    let walk = WalkBuilder::new(root)
        // What Git does not keep is often what the site shows: its uploads.
        .git_ignore(false)
        .git_exclude(false)
        .git_global(false)
        .ignore(false)
        .filter_entry(|e| {
            !e.file_type().is_some_and(|t| t.is_dir())
                || !e.file_name().to_str().is_some_and(|n| SKIP.contains(&n))
        })
        .build();
    let mut files: Vec<PathBuf> = walk
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()) && is_picture(e.path()))
        .map(ignore::DirEntry::into_path)
        .take(MOST + 1)
        .collect();
    let more = files.len() > MOST;
    files.truncate(MOST);
    let found = files
        .iter()
        .filter_map(|file| {
            let inside = file.strip_prefix(root).ok()?;
            let path: Vec<_> = inside.iter().map(|p| p.to_string_lossy()).collect();
            one(file, path.join("/"))
        })
        .collect();
    (found, more)
}

fn one(file: &Path, path: String) -> Option<Found> {
    let meta = std::fs::metadata(file).ok()?;
    let side = |s: usize| u32::try_from(s).ok();
    let sides = imagesize::size(file).ok();
    Some(Found {
        path,
        size: meta.len(),
        width: sides.and_then(|s| side(s.width)),
        height: sides.and_then(|s| side(s.height)),
        at: meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs()),
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::{encode, Ask, Format, Picture};

    #[test]
    fn finds_what_the_site_shows() {
        let dir = tempfile::tempdir().unwrap();
        let ask = Ask {
            format: Format::Png,
            quality: 100,
            size: None,
            behind: [0; 3],
        };
        let png = encode(&Picture::new(3, 2, vec![9; 24]).unwrap(), &ask).unwrap();
        for path in [
            "public/a.png",
            "storage/app/public/B.PNG",
            "node_modules/x/c.png",
            ".git/d.png",
            "readme.md",
        ] {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, &png).unwrap();
        }
        std::fs::write(dir.path().join(".gitignore"), "storage\n").unwrap();
        std::fs::write(dir.path().join("public/broken.jpg"), "no").unwrap();
        let (mut found, more) = look(dir.path());
        found.sort_by(|a, b| a.path.cmp(&b.path));
        let told: Vec<_> = found
            .iter()
            .map(|f| (f.path.as_str(), f.width, f.height))
            .collect();
        assert_eq!(
            told,
            [
                ("public/a.png", Some(3), Some(2)),
                ("public/broken.jpg", None, None),
                ("storage/app/public/B.PNG", Some(3), Some(2)),
            ]
        );
        assert!(!more);
        let alone = dir.path().join("public/a.png");
        assert_eq!(
            look(&alone).0.first().unwrap().path,
            alone.to_string_lossy()
        );
        assert!(look(&dir.path().join("readme.md")).0.is_empty());
    }
}
