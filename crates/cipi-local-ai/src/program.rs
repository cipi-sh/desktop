//! Ollama, the program that runs the models: the one the user has, or one that
//! Cipi gets from its makers and keeps for itself.

use std::fs::File;
use std::io::{BufReader, Read, Write as _};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use sha2::{Digest, Sha256};
use tokio::process::Command;

use crate::Trouble;

/// The version Cipi gets. It and its checksums change together.
pub const VERSION: &str = "0.40.26";
/// Older ones do not know the models Cipi proposes.
const OLDEST: (u32, u32) = (0, 40);
/// Who signs it for macOS: Infra Technologies, the company behind Ollama.
#[cfg(target_os = "macos")]
const SIGNER: &str = "3MU9H2V9Y9";
const ASK: Duration = Duration::from_secs(10);

/// What is downloaded for one kind of computer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pack {
    file: &'static str,
    sha256: &'static str,
    /// Its size, in bytes.
    pub size: u64,
}

/// The one for this computer, if there is one.
#[must_use]
pub fn pack() -> Option<Pack> {
    pack_for(std::env::consts::OS, std::env::consts::ARCH)
}

fn pack_for(system: &str, processor: &str) -> Option<Pack> {
    let (file, sha256, size) = match (system, processor) {
        ("macos", _) => (
            "ollama-darwin.tgz",
            "9398294c675959cbe0e01aa87682dc01efd36a38d307eaa7ce1ba4bae040ab3c",
            199_142_000,
        ),
        ("linux", "x86_64") => (
            "ollama-linux-amd64.tar.zst",
            "af4d3fd9162092b20626fcf1c28903d45fffe4b32a58a10343121467122a802d",
            1_757_318_934,
        ),
        ("linux", "aarch64") => (
            "ollama-linux-arm64.tar.zst",
            "9be76f2e6c315b9d60b4a4bdcf6620e91bb742ab238f0daffb71a4c8e110aaaa",
            1_822_720_000,
        ),
        _ => return None,
    };
    Some(Pack { file, sha256, size })
}

/// Ollama on this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Program {
    /// Where it is.
    pub path: PathBuf,
    /// What it says its version is.
    pub version: String,
    /// Whether it is the one of Cipi, and not the user's.
    pub own: bool,
}

/// Looks for it: the user's own, in `path` or as an app, if it is recent
/// enough, or else the one in `folder`.
pub async fn find(path: &str, folder: &Path) -> Option<Program> {
    let theirs = std::env::split_paths(path)
        .map(|dir| dir.join("ollama"))
        .chain(apps())
        .find(|file| file.is_file());
    if let Some(theirs) = theirs {
        if let Some(version) = version_of(&theirs).await.filter(|v| recent(v)) {
            return Some(Program {
                path: theirs,
                version,
                own: false,
            });
        }
    }
    let own = own(folder);
    own.is_file().then(|| Program {
        path: own,
        version: VERSION.to_owned(),
        own: true,
    })
}

fn apps() -> Vec<PathBuf> {
    if !cfg!(target_os = "macos") {
        return Vec::new();
    }
    let inside = "Ollama.app/Contents/Resources/ollama";
    let mut all = vec![Path::new("/Applications").join(inside)];
    if let Some(home) = std::env::var_os("HOME") {
        all.push(Path::new(&home).join("Applications").join(inside));
    }
    all
}

fn home(folder: &Path) -> PathBuf {
    folder.join(format!("ollama-{VERSION}"))
}

fn own(folder: &Path) -> PathBuf {
    let home = home(folder);
    // On Linux the archive has the folders of a system.
    let inside = home.join("bin/ollama");
    if cfg!(target_os = "macos") {
        home.join("ollama")
    } else {
        inside
    }
}

async fn version_of(program: &Path) -> Option<String> {
    let mut ask = Command::new(program);
    ask.arg("--version").stdin(Stdio::null()).kill_on_drop(true);
    let out = tokio::time::timeout(ASK, ask.output()).await.ok()?.ok()?;
    version_in(&String::from_utf8_lossy(&out.stdout))
}

/// The last number in what it says: with a server running it says that of the
/// server first.
fn version_in(said: &str) -> Option<String> {
    said.split_whitespace()
        .rfind(|w| w.starts_with(|c: char| c.is_ascii_digit()) && w.contains('.'))
        .map(str::to_owned)
}

fn recent(version: &str) -> bool {
    let mut numbers = version
        .split(['.', '-'])
        .map_while(|n| n.parse::<u32>().ok());
    (numbers.next().unwrap_or(0), numbers.next().unwrap_or(0)) >= OLDEST
}

/// Gets it from its makers into `folder`, checks it is what they published and
/// opens it. `cuda` also takes what graphics cards of NVIDIA need, which is
/// most of it. `on` is told how many bytes came.
pub async fn install(
    client: &reqwest::Client,
    folder: &Path,
    cuda: bool,
    mut on: impl FnMut(u64, u64),
) -> Result<(), Trouble> {
    let pack = pack()
        .ok_or_else(|| Trouble::because("Ollama has no version for this kind of computer."))?;
    std::fs::create_dir_all(folder)?;
    let address = format!(
        "https://github.com/ollama/ollama/releases/download/v{VERSION}/{}",
        pack.file
    );
    let part = Part(folder.join("ollama.part"));
    let mut answer = client
        .get(address)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| Trouble::network("Ollama could not be downloaded", &e))?;
    let total = answer.content_length().unwrap_or(pack.size);
    let mut file = File::create(&part.0)?;
    let (mut hash, mut done) = (Sha256::new(), 0);
    while let Some(bytes) = answer
        .chunk()
        .await
        .map_err(|e| Trouble::network("The download of Ollama stopped", &e))?
    {
        file.write_all(&bytes)?;
        hash.update(&bytes);
        done += bytes.len() as u64;
        on(done, total);
    }
    file.sync_all()?;
    if hex::encode(hash.finalize()) != pack.sha256 {
        return Err(Trouble::because(
            "What was downloaded is not what the makers of Ollama published, so it was thrown away.",
        ));
    }
    let (from, home) = (part.0.clone(), home(folder));
    let zstd = Path::new(pack.file).extension() == Some("zst".as_ref());
    tokio::task::spawn_blocking(move || open(&from, &home, zstd, cuda))
        .await
        .map_err(|e| Trouble::because(e.to_string()))??;
    let program = own(folder);
    if let Err(e) = signed(&program).await {
        let _ = std::fs::remove_dir_all(self::home(folder));
        return Err(e);
    }
    // The versions before this one.
    for entry in std::fs::read_dir(folder)?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with("ollama-") && entry.path() != self::home(folder) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
    Ok(())
}

/// Takes away what [`install`] put in `folder`. The models stay.
pub fn remove(folder: &Path) -> Result<(), Trouble> {
    match std::fs::remove_dir_all(home(folder)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// A file that goes when it is no longer of use.
struct Part(PathBuf);

impl Drop for Part {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn open(from: &Path, home: &Path, zstd: bool, cuda: bool) -> Result<(), Trouble> {
    let new = home.with_extension("new");
    let _ = std::fs::remove_dir_all(&new);
    std::fs::create_dir_all(&new)?;
    let file = BufReader::new(File::open(from)?);
    let done = if zstd {
        let reader = ruzstd::decoding::StreamingDecoder::new(file)
            .map_err(|e| Trouble::because(e.to_string()))?;
        unpack(reader, &new, cuda)
    } else {
        unpack(flate2::read::GzDecoder::new(file), &new, cuda)
    };
    if let Err(e) = done {
        let _ = std::fs::remove_dir_all(&new);
        return Err(e);
    }
    let _ = std::fs::remove_dir_all(home);
    std::fs::rename(&new, home)?;
    Ok(())
}

fn unpack(from: impl Read, to: &Path, cuda: bool) -> Result<(), Trouble> {
    for entry in tar::Archive::new(from).entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let mut names = path.components().map(|c| c.as_os_str().to_string_lossy());
        if !cuda && names.any(|n| n.starts_with("cuda")) {
            continue;
        }
        // It never leaves the folder.
        entry.unpack_in(to)?;
    }
    Ok(())
}

/// Whether macOS says it is from the makers of Ollama.
#[cfg(target_os = "macos")]
async fn signed(program: &Path) -> Result<(), Trouble> {
    let rule = format!("=anchor apple generic and certificate leaf[subject.OU] = \"{SIGNER}\"");
    let good = Command::new("/usr/bin/codesign")
        .args(["--verify", "--strict", "-R", &rule])
        .arg(program)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await?
        .success();
    if good {
        return Ok(());
    }
    Err(Trouble::because(
        "macOS says that this Ollama is not signed by its makers, so it was thrown away.",
    ))
}

#[cfg(not(target_os = "macos"))]
#[allow(clippy::unused_async)]
async fn signed(program: &Path) -> Result<(), Trouble> {
    if program.is_file() {
        Ok(())
    } else {
        Err(Trouble::because("The download of Ollama has no program."))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn each_computer_has_its_own() {
        assert!(pack_for("macos", "aarch64").unwrap().size < 250_000_000);
        for kind in [
            ("linux", "x86_64"),
            ("linux", "aarch64"),
            ("macos", "x86_64"),
        ] {
            assert_eq!(pack_for(kind.0, kind.1).unwrap().sha256.len(), 64);
        }
        assert_eq!(pack_for("freebsd", "x86_64"), None);
    }

    #[test]
    fn the_version_is_the_programs_own() {
        let said = "ollama version is 0.20.1\nWarning: client version is 0.40.26\n";
        assert_eq!(version_in(said).as_deref(), Some("0.40.26"));
        assert_eq!(
            version_in("ollama version is 0.41.0-rc1").as_deref(),
            Some("0.41.0-rc1")
        );
        assert_eq!(version_in("command not found"), None);
        assert!(recent("0.40.26") && recent("0.41.0-rc1") && recent("1.0.0"));
        assert!(!recent("0.20.1") && !recent("nothing"));
    }

    fn archive(names: &[&str]) -> Vec<u8> {
        let mut made = tar::Builder::new(Vec::new());
        for name in names {
            let mut header = tar::Header::new_gnu();
            header.set_size(2);
            header.set_mode(0o755);
            made.append_data(&mut header, name, &b"hi"[..]).unwrap();
        }
        made.into_inner().unwrap()
    }

    #[test]
    fn what_cards_need_is_left_out_without_one() {
        let bytes = archive(&["bin/ollama", "lib/ollama/cuda_v13/big.so"]);
        for cuda in [false, true] {
            let to = tempfile::tempdir().unwrap();
            unpack(&bytes[..], to.path(), cuda).unwrap();
            assert!(to.path().join("bin/ollama").is_file());
            assert_eq!(to.path().join("lib/ollama/cuda_v13/big.so").is_file(), cuda);
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_old_one_of_the_user_is_not_used() {
        use std::os::unix::fs::PermissionsExt as _;
        let (bin, folder) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let path = bin.path().to_str().unwrap();
        let program = bin.path().join("ollama");
        let says = |version: &str| {
            std::fs::write(
                &program,
                format!("#!/bin/sh\necho ollama version is {version}\n"),
            )
            .unwrap();
            std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        };
        says("0.12.0");
        assert_eq!(find(path, folder.path()).await, None);
        says("0.50.1");
        let found = find(path, folder.path()).await.unwrap();
        assert_eq!((found.version.as_str(), found.own), ("0.50.1", false));
        says("0.12.0");
        let own = own(folder.path());
        std::fs::create_dir_all(own.parent().unwrap()).unwrap();
        std::fs::write(&own, "").unwrap();
        assert!(find(path, folder.path()).await.unwrap().own);
        remove(folder.path()).unwrap();
        assert_eq!(find(path, folder.path()).await, None);
    }
}
