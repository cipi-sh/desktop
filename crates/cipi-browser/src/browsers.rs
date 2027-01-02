//! The browsers of this computer, and the file in which each looks for the
//! program an extension may talk to.

use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::json;

use crate::pair::write_private;

/// The name the extension asks for.
pub const NAME: &str = "sh.cipi.passwords";

/// The extension in Chrome and its kin: what the `key` of its manifest gives.
/// A store gives one of its own, to add here once it is there.
pub const CHROME_IDS: &[&str] = &["pdopmopacaahjcofnbpaajbdnfhmkpih"];

/// The extension in Firefox and its kin.
pub const FIREFOX_ID: &str = "passwords@cipi.sh";

/// The two ways of extending a browser.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Family {
    /// Chrome, and those made from Chromium.
    Chrome,
    /// Firefox, and those made from it.
    Firefox,
}

struct Known {
    id: &'static str,
    name: &'static str,
    family: Family,
    /// Where it looks, from the home: on a Mac, and on Linux.
    mac: &'static str,
    linux: &'static str,
    /// The app on a Mac, and the commands on Linux.
    app: &'static str,
    commands: &'static [&'static str],
    /// Its page of extensions.
    page: &'static str,
}

const fn chrome(
    id: &'static str,
    name: &'static str,
    (mac, linux): (&'static str, &'static str),
    app: &'static str,
    commands: &'static [&'static str],
    page: &'static str,
) -> Known {
    Known {
        id,
        name,
        family: Family::Chrome,
        mac,
        linux,
        app,
        commands,
        page,
    }
}

const fn firefox(
    id: &'static str,
    name: &'static str,
    linux: &'static str,
    app: &'static str,
    commands: &'static [&'static str],
) -> Known {
    Known {
        id,
        name,
        family: Family::Firefox,
        mac: "Mozilla",
        linux,
        app,
        commands,
        page: "about:debugging#/runtime/this-firefox",
    }
}

/// In alphabetical order. Arc, Dia and the like are not on Linux, where they
/// have no folder.
const KNOWN: &[Known] = &[
    chrome(
        "arc",
        "Arc",
        ("Arc/User Data", ""),
        "Arc",
        &[],
        "arc://extensions",
    ),
    chrome(
        "brave",
        "Brave",
        (
            "BraveSoftware/Brave-Browser",
            ".config/BraveSoftware/Brave-Browser",
        ),
        "Brave Browser",
        &["brave-browser", "brave"],
        "brave://extensions",
    ),
    chrome(
        "chrome",
        "Chrome",
        ("Google/Chrome", ".config/google-chrome"),
        "Google Chrome",
        &["google-chrome", "google-chrome-stable"],
        "chrome://extensions",
    ),
    chrome(
        "chromium",
        "Chromium",
        ("Chromium", ".config/chromium"),
        "Chromium",
        &["chromium", "chromium-browser"],
        "chrome://extensions",
    ),
    chrome(
        "edge",
        "Edge",
        ("Microsoft Edge", ".config/microsoft-edge"),
        "Microsoft Edge",
        &["microsoft-edge", "microsoft-edge-stable"],
        "edge://extensions",
    ),
    firefox("firefox", "Firefox", ".mozilla", "Firefox", &["firefox"]),
    firefox(
        "librewolf",
        "LibreWolf",
        ".librewolf",
        "LibreWolf",
        &["librewolf"],
    ),
    chrome(
        "opera",
        "Opera",
        ("com.operasoftware.Opera", ".config/opera"),
        "Opera",
        &["opera"],
        "opera://extensions",
    ),
    chrome(
        "vivaldi",
        "Vivaldi",
        ("Vivaldi", ".config/vivaldi"),
        "Vivaldi",
        &["vivaldi", "vivaldi-stable"],
        "vivaldi://extensions",
    ),
    firefox("zen", "Zen", ".mozilla", "Zen", &["zen-browser", "zen"]),
];

/// A browser that is on this computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Browser {
    /// Its id, e.g. `chrome`.
    pub id: &'static str,
    /// Its name.
    pub name: &'static str,
    /// How it is extended.
    pub family: Family,
    /// Its page of extensions.
    pub page: &'static str,
    /// What opens it: the app on a Mac, the command on Linux.
    pub program: PathBuf,
    /// Where it looks for the programs of its extensions.
    #[serde(skip)]
    hosts: PathBuf,
}

/// Where to look for the browsers.
#[derive(Debug, Clone)]
pub struct Computer {
    /// A Mac, or Linux.
    pub mac: bool,
    /// The home of the user.
    pub home: PathBuf,
    /// The folders of the apps on a Mac, those of `PATH` on Linux.
    pub programs: Vec<PathBuf>,
}

impl Computer {
    /// This one.
    #[must_use]
    pub fn this(home: PathBuf) -> Self {
        let mac = cfg!(target_os = "macos");
        let programs = if mac {
            vec![PathBuf::from("/Applications"), home.join("Applications")]
        } else {
            let path = std::env::var_os("PATH").unwrap_or_default();
            let mut all: Vec<PathBuf> = std::env::split_paths(&path).collect();
            all.extend(["/usr/bin", "/usr/local/bin", "/snap/bin"].map(PathBuf::from));
            all
        };
        Self {
            mac,
            home,
            programs,
        }
    }

    fn program(&self, known: &Known) -> Option<PathBuf> {
        let names: Vec<String> = if self.mac {
            vec![format!("{}.app", known.app)]
        } else {
            known.commands.iter().map(|&c| c.to_owned()).collect()
        };
        names
            .iter()
            .flat_map(|name| self.programs.iter().map(move |folder| folder.join(name)))
            .find(|path| path.exists())
    }

    fn hosts(&self, known: &Known) -> Option<PathBuf> {
        if self.mac {
            let support = self.home.join("Library/Application Support");
            return Some(support.join(known.mac).join("NativeMessagingHosts"));
        }
        let folder = match known.family {
            Family::Chrome => "NativeMessagingHosts",
            Family::Firefox => "native-messaging-hosts",
        };
        (!known.linux.is_empty()).then(|| self.home.join(known.linux).join(folder))
    }

    /// The browsers that are here, in alphabetical order.
    #[must_use]
    pub fn browsers(&self) -> Vec<Browser> {
        KNOWN
            .iter()
            .filter_map(|known| {
                Some(Browser {
                    id: known.id,
                    name: known.name,
                    family: known.family,
                    page: known.page,
                    program: self.program(known)?,
                    hosts: self.hosts(known)?,
                })
            })
            .collect()
    }

    /// Tells every browser that is here to start `program`, or, without one, to
    /// forget it. One that cannot be told does not stop the others.
    pub fn tell(&self, program: Option<&Path>) -> Vec<(Browser, io::Result<()>)> {
        self.browsers()
            .into_iter()
            .map(|browser| {
                let file = browser.hosts.join(format!("{NAME}.json"));
                let done = match program {
                    Some(program) => tell(browser.family, &file, program),
                    None => match std::fs::remove_file(&file) {
                        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
                        _ => Ok(()),
                    },
                };
                (browser, done)
            })
            .collect()
    }
}

fn tell(family: Family, file: &Path, program: &Path) -> io::Result<()> {
    let (who, ids): (&str, Vec<String>) = match family {
        Family::Chrome => (
            "allowed_origins",
            CHROME_IDS
                .iter()
                .map(|id| format!("chrome-extension://{id}/"))
                .collect(),
        ),
        Family::Firefox => ("allowed_extensions", vec![FIREFOX_ID.to_owned()]),
    };
    let text = json!({
        "name": NAME,
        "description": "The passwords of Cipi",
        "path": program,
        "type": "stdio",
        who: ids,
    });
    let text = serde_json::to_vec_pretty(&text).map_err(io::Error::other)?;
    if std::fs::read(file).is_ok_and(|old| old == text) {
        return Ok(());
    }
    write_private(file, &text, 0o644)
}

/// The browsers start a file, without saying anything to it: this one starts
/// the app as what passes the messages on. It is written again when the app
/// moved, as an `AppImage` does at every start.
pub fn write_starter(path: &Path, app: &Path) -> io::Result<()> {
    let quoted = app.display().to_string().replace('\'', r"'\''");
    let text = format!("#!/bin/sh\nexec '{quoted}' \"$@\"\n");
    if std::fs::read(path).is_ok_and(|old| old == text.as_bytes()) {
        return Ok(());
    }
    write_private(path, text.as_bytes(), 0o755)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn computer(root: &Path, mac: bool, programs: &[&str]) -> Computer {
        let folder = root.join("programs");
        for program in programs {
            std::fs::create_dir_all(folder.join(program)).unwrap();
        }
        Computer {
            mac,
            home: root.join("home"),
            programs: vec![folder],
        }
    }

    fn read(path: PathBuf) -> serde_json::Value {
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
    }

    #[test]
    fn each_browser_here_is_told_in_its_own_place() {
        let dir = tempfile::tempdir().unwrap();
        let mac = computer(dir.path(), true, &["Google Chrome.app", "Firefox.app"]);
        let program = Path::new("/Users/a/Library/Application Support/sh.cipi.Cipi/browser/cipi");
        let told = mac.tell(Some(program));
        assert_eq!(
            told.iter().map(|(b, _)| b.id).collect::<Vec<_>>(),
            ["chrome", "firefox"]
        );
        let support = dir.path().join("home/Library/Application Support");
        let chrome =
            read(support.join("Google/Chrome/NativeMessagingHosts/sh.cipi.passwords.json"));
        assert_eq!(chrome["path"], program.to_str().unwrap());
        assert_eq!(
            chrome["allowed_origins"][0],
            "chrome-extension://pdopmopacaahjcofnbpaajbdnfhmkpih/"
        );
        let firefox = read(support.join("Mozilla/NativeMessagingHosts/sh.cipi.passwords.json"));
        assert_eq!(firefox["allowed_extensions"][0], "passwords@cipi.sh");
        assert!(firefox.get("allowed_origins").is_none());
        for _ in 0..2 {
            assert!(mac.tell(None).iter().all(|(_, done)| done.is_ok()));
        }
        assert!(!support
            .join("Google/Chrome/NativeMessagingHosts/sh.cipi.passwords.json")
            .exists());
    }

    #[test]
    fn linux_has_its_own_folders() {
        let dir = tempfile::tempdir().unwrap();
        let linux = computer(dir.path(), false, &["brave-browser", "firefox"]);
        linux.tell(Some(Path::new("/opt/cipi")));
        let home = dir.path().join("home");
        assert!(home
            .join(".config/BraveSoftware/Brave-Browser/NativeMessagingHosts/sh.cipi.passwords.json")
            .exists());
        assert!(home
            .join(".mozilla/native-messaging-hosts/sh.cipi.passwords.json")
            .exists());
        assert!(!home.join(".config/google-chrome").exists());
    }

    #[test]
    fn they_are_in_alphabetical_order_and_named_once() {
        let names: Vec<_> = KNOWN.iter().map(|k| k.name.to_lowercase()).collect();
        let mut sorted = names.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(names, sorted);
    }

    #[test]
    fn the_id_is_the_one_of_the_key_in_the_manifest() {
        use sha2::{Digest, Sha256};
        let manifest =
            read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/browser/manifest.json"));
        let key = decode(manifest["key"].as_str().unwrap());
        let id: String = hex::encode(Sha256::digest(key))[..32]
            .chars()
            .map(|c| char::from(b'a' + u8::try_from(c.to_digit(16).unwrap()).unwrap()))
            .collect();
        assert_eq!(CHROME_IDS[0], id);
        assert_eq!(
            manifest["browser_specific_settings"]["gecko"]["id"],
            FIREFOX_ID
        );
    }

    /// Base64, which only this test needs.
    fn decode(text: &str) -> Vec<u8> {
        const SIGNS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let bits: Vec<u32> = text
            .bytes()
            .filter_map(|c| SIGNS.iter().position(|&s| s == c))
            .map(|n| u32::try_from(n).unwrap())
            .collect();
        bits.chunks(4)
            .flat_map(|four| {
                let n = four.iter().fold(0, |n, v| (n << 6) | v) << (6 * (4 - four.len()));
                n.to_be_bytes()[1..four.len()].to_vec()
            })
            .collect()
    }

    #[test]
    fn the_starter_takes_any_path() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let app = dir.path().join("it's here");
        std::fs::write(&app, "#!/bin/sh\necho \"got $1\"\n").unwrap();
        std::fs::set_permissions(&app, std::fs::Permissions::from_mode(0o755)).unwrap();
        let starter = dir.path().join("browser/cipi");
        write_starter(&starter, &app).unwrap();
        let said = std::process::Command::new(&starter)
            .arg("a b")
            .output()
            .unwrap();
        assert_eq!(said.stdout, b"got a b\n");
    }
}
