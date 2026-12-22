use std::path::PathBuf;

use serde_json::{json, Map, Value};
use zeroize::Zeroizing;

use crate::address::Endpoint;
use crate::error::{ErrorKind, RemoteError};
use crate::files::{read, trouble, write_private};

const KEYCHAIN: &str = "keychain";

/// The servers `cipi-cli` knows, in `~/.cipi/config.json`. A server of the app
/// is a profile there under the same name, so either tool sees what the other
/// added. Fields this app does not know are kept as they are.
#[derive(Debug, Clone)]
pub struct Profiles {
    file: PathBuf,
    /// `cipi-cli` can read the tokens of the secret store (macOS). Elsewhere it
    /// only reads them from its own file, so they are written there too, in the
    /// way it writes them itself.
    shares_secrets: bool,
}

/// One server as `cipi-cli` keeps it.
#[derive(Clone)]
pub struct Profile {
    /// Its name.
    pub name: String,
    /// Its address, as written in the file.
    pub endpoint: String,
    /// Its token, when the file has it.
    pub(crate) token: Option<Zeroizing<String>>,
}

impl Profile {
    /// Whether this profile is for the server at `url`.
    pub(crate) fn is_at(&self, url: &str) -> bool {
        self.endpoint == url || Endpoint::parse(&self.endpoint).is_ok_and(|e| e.as_str() == url)
    }
}

impl std::fmt::Debug for Profile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Profile({} at {})", self.name, self.endpoint)
    }
}

/// The names `cipi-cli` takes; `local` is one of its commands.
pub(crate) fn check_name(name: &str) -> Result<(), RemoteError> {
    let bad = |message: &str| Err(RemoteError::invalid("name", message));
    let mut chars = name.chars();
    match chars.next() {
        None => return bad("Give the server a name."),
        Some(first) if !first.is_ascii_alphanumeric() => {
            return bad("Start the name with a letter or a number.")
        }
        Some(_) => {}
    }
    if chars.any(|c| !c.is_ascii_alphanumeric() && c != '-' && c != '_') {
        return bad("Use letters, numbers, dashes and underscores only.");
    }
    if name.len() > 64 {
        return bad("Use at most 64 characters.");
    }
    if name.eq_ignore_ascii_case("local") {
        return bad("\"local\" is a command of cipi-cli. Choose another name.");
    }
    Ok(())
}

fn text<'a>(object: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    object
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

impl Profiles {
    /// The profiles in `file`. `shares_secrets` says whether `cipi-cli` reads
    /// the same secret store as this app.
    #[must_use]
    pub fn new(file: PathBuf, shares_secrets: bool) -> Self {
        Self {
            file,
            shares_secrets,
        }
    }

    fn load(&self) -> Result<Map<String, Value>, RemoteError> {
        let Some(bytes) = read(&self.file)? else {
            return Ok(Map::new());
        };
        let mut config = match serde_json::from_slice(&bytes) {
            Ok(Value::Object(config)) => config,
            Ok(_) => return Err(trouble(&self.file, "this is not cipi-cli's configuration")),
            Err(e) => return Err(trouble(&self.file, &e.to_string())),
        };
        let empty = config
            .get("profiles")
            .and_then(Value::as_object)
            .is_none_or(Map::is_empty);
        if empty {
            let single = text(&config, "endpoint").zip(text(&config, "token"));
            let profiles = match single {
                Some((endpoint, token)) => {
                    json!({"default": {"endpoint": endpoint, "token": token}})
                }
                None => json!({}),
            };
            if single.is_some() {
                config.remove("endpoint");
                config.remove("token");
                config.insert("default".to_owned(), json!("default"));
            }
            config.insert("profiles".to_owned(), profiles);
        }
        Ok(config)
    }

    fn store(&self, config: &Map<String, Value>) -> Result<(), RemoteError> {
        let bytes = serde_json::to_vec_pretty(config)
            .map_err(|e| RemoteError::new(ErrorKind::Local, e.to_string()))?;
        write_private(&self.file, &bytes)
    }

    /// Every profile, by name.
    pub fn list(&self) -> Result<Vec<Profile>, RemoteError> {
        let config = self.load()?;
        let profiles = config.get("profiles").and_then(Value::as_object);
        Ok(profiles
            .into_iter()
            .flatten()
            .filter_map(|(name, value)| {
                let value = value.as_object()?;
                Some(Profile {
                    name: name.clone(),
                    endpoint: text(value, "endpoint")?.to_owned(),
                    token: text(value, "token").map(|t| Zeroizing::new(t.to_owned())),
                })
            })
            .collect())
    }

    /// The profile called `name`.
    pub fn get(&self, name: &str) -> Result<Option<Profile>, RemoteError> {
        Ok(self.list()?.into_iter().find(|p| p.name == name))
    }

    /// Makes `name` a profile of `endpoint`. One of the same name that points
    /// elsewhere is the user's, so it is refused and left as it is; `was` is an
    /// address this app itself gave the profile before.
    pub(crate) fn save(
        &self,
        name: &str,
        endpoint: &str,
        was: Option<&str>,
        token: &str,
    ) -> Result<(), RemoteError> {
        self.check_free(name, endpoint, was)?;
        let mut config = self.load()?;
        let Some(profiles) = config
            .entry("profiles")
            .or_insert_with(|| json!({}))
            .as_object_mut()
        else {
            return Err(trouble(
                &self.file,
                "its profiles are not a list of servers",
            ));
        };
        let profile = profiles.entry(name).or_insert_with(|| json!({}));
        if let Some(profile) = profile.as_object_mut() {
            profile.insert("endpoint".to_owned(), json!(endpoint));
            profile.remove("token");
            profile.remove("token_ref");
            if self.shares_secrets {
                profile.insert("token_ref".to_owned(), json!(KEYCHAIN));
            } else {
                profile.insert("token".to_owned(), json!(token));
            }
        }
        let only = profiles.len() == 1;
        if only && text(&config, "default").is_none() {
            config.insert("default".to_owned(), json!(name));
        }
        self.store(&config)
    }

    /// Fails when `name` is a profile of another server.
    pub(crate) fn check_free(
        &self,
        name: &str,
        endpoint: &str,
        was: Option<&str>,
    ) -> Result<(), RemoteError> {
        match self.get(name)? {
            Some(p) if !p.is_at(endpoint) && !was.is_some_and(|was| p.is_at(was)) => {
                Err(RemoteError::invalid(
                    "name",
                    format!(
                        "cipi-cli already uses this name for {}. Choose another name.",
                        p.endpoint
                    ),
                ))
            }
            _ => Ok(()),
        }
    }

    /// Removes `name` if it is still a profile of `endpoint`.
    pub(crate) fn remove(&self, name: &str, endpoint: &str) -> Result<(), RemoteError> {
        if !self.get(name)?.is_some_and(|p| p.is_at(endpoint)) {
            return Ok(());
        }
        let mut config = self.load()?;
        let Some(profiles) = config.get_mut("profiles").and_then(Value::as_object_mut) else {
            return Ok(());
        };
        profiles.remove(name);
        let left: Vec<String> = profiles.keys().cloned().collect();
        if left.is_empty() {
            return std::fs::remove_file(&self.file)
                .map_err(|e| trouble(&self.file, &e.to_string()));
        }
        if text(&config, "default") == Some(name) {
            config.remove("default");
            if let [only] = left.as_slice() {
                config.insert("default".to_owned(), json!(only));
            }
        }
        self.store(&config)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    const URL: &str = "https://vps.example.com";

    fn setup(contents: Option<Value>, shares: bool) -> (tempfile::TempDir, Profiles) {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(".cipi/config.json");
        if let Some(contents) = contents {
            write_private(&file, contents.to_string().as_bytes()).unwrap();
        }
        (dir, Profiles::new(file, shares))
    }

    fn raw(profiles: &Profiles) -> Value {
        serde_json::from_slice(&std::fs::read(&profiles.file).unwrap()).unwrap()
    }

    #[test]
    fn names_are_those_of_cipi_cli() {
        for (name, ok) in [
            ("production", true),
            ("web-1_eu", true),
            ("1web", true),
            ("", false),
            ("-web", false),
            ("web 1", false),
            ("web.1", false),
            ("Local", false),
            (&"a".repeat(65), false),
        ] {
            assert_eq!(check_name(name).is_ok(), ok, "{name}");
        }
    }

    #[test]
    fn writes_profiles_the_way_cipi_cli_does() {
        let (_dir, on_mac) = setup(None, true);
        on_mac.save("web", URL, None, "1|abc").unwrap();
        assert_eq!(
            raw(&on_mac),
            json!({"default": "web", "profiles": {"web": {"endpoint": URL, "token_ref": "keychain"}}})
        );
        let (_dir, on_linux) = setup(None, false);
        on_linux.save("web", URL, None, "1|abc").unwrap();
        assert_eq!(
            raw(&on_linux),
            json!({"default": "web", "profiles": {"web": {"endpoint": URL, "token": "1|abc"}}})
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&on_linux.file)
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[test]
    fn never_takes_a_name_that_is_another_servers() {
        let other =
            json!({"profiles": {"web": {"endpoint": "https://other.example.com", "token": "9|z"}}});
        let (_dir, profiles) = setup(Some(other.clone()), true);
        let error = profiles.save("web", URL, None, "1|abc").unwrap_err();
        assert!(error.errors["name"][0].contains("https://other.example.com"));
        profiles.remove("web", URL).unwrap();
        assert_eq!(raw(&profiles), other);
        profiles
            .save("web", URL, Some("https://other.example.com"), "1|abc")
            .unwrap();
        assert_eq!(raw(&profiles)["profiles"]["web"]["endpoint"], URL);
    }

    #[test]
    fn keeps_what_it_does_not_know_and_the_default() {
        let (_dir, profiles) = setup(
            Some(json!({
                "theme": "dark",
                "default": "one",
                "profiles": {
                    "one": {"endpoint": "https://one.example.com/", "token_ref": "keychain", "note": "x"},
                    "two": {"endpoint": "https://two.example.com", "token": "2|two"},
                }
            })),
            true,
        );
        profiles
            .save("one", "https://one.example.com", None, "1|new")
            .unwrap();
        assert_eq!(raw(&profiles)["profiles"]["one"]["note"], "x");
        profiles.remove("one", "https://one.example.com").unwrap();
        assert_eq!(
            raw(&profiles),
            json!({"theme": "dark", "default": "two", "profiles": {"two": {"endpoint": "https://two.example.com", "token": "2|two"}}})
        );
        profiles.remove("two", "https://two.example.com").unwrap();
        assert!(!profiles.file.exists());
    }

    #[test]
    fn reads_the_single_server_of_an_old_cipi_cli() {
        let (_dir, profiles) = setup(
            Some(json!({"endpoint": "https://old.example.com", "token": "1|old"})),
            false,
        );
        let list = profiles.list().unwrap();
        assert_eq!(list[0].name, "default");
        assert_eq!(list[0].token.as_deref().unwrap(), "1|old");
        assert!(!format!("{list:?}").contains("1|old"));
        profiles.save("web", URL, None, "2|b").unwrap();
        assert_eq!(profiles.list().unwrap().len(), 2);
        assert_eq!(raw(&profiles)["default"], "default");
    }

    #[test]
    fn a_damaged_file_is_never_overwritten() {
        let (_dir, profiles) = setup(None, true);
        write_private(&profiles.file, b"{ not json").unwrap();
        assert!(profiles.list().is_err());
        assert!(profiles.save("web", URL, None, "1|a").is_err());
        assert_eq!(std::fs::read(&profiles.file).unwrap(), b"{ not json");
    }
}
