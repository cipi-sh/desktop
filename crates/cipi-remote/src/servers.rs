use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use cipi_secrets::{SecretStore, CLI_SERVICE, DESKTOP_SERVICE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use zeroize::Zeroizing;

use crate::address::{normalize_token, Endpoint};
use crate::client::{Access, Credentials};
use crate::error::{ErrorKind, RemoteError};
use crate::files::{read, trouble, write_private};
use crate::legacy;
use crate::profiles::{check_name, Profile, Profiles};
use crate::reply::Contact;

const VERSION: u32 = 1;

/// How often "last seen" is written while a server keeps answering.
const SEEN_EVERY: u64 = 60;

/// A server of the list. Its token is not here: it is in the secret store.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Server {
    /// Never changes, unlike the name.
    pub id: String,
    /// Also the name of the `cipi-cli` profile.
    pub name: String,
    /// `https://host[:port][/path]`.
    pub url: String,
    /// Marked by the user as one to be careful with.
    #[serde(default)]
    pub production: bool,
    /// Kept in the list, left alone by the app.
    #[serde(default)]
    pub paused: bool,
    /// Already a `cipi-cli` profile when it came into the app.
    #[serde(default)]
    pub from_cli: bool,
    /// Its public address, as it reports it.
    #[serde(default)]
    pub ip: Option<String>,
    /// The machine's own name, as it reports it.
    #[serde(default)]
    pub hostname: Option<String>,
    /// Its version of Cipi, as it reports it.
    #[serde(default)]
    pub cipi: Option<String>,
    /// The client id for Cloudflare Access, when the API is behind it.
    #[serde(default)]
    pub access_client_id: Option<String>,
    /// Unix seconds of the last answer.
    #[serde(default)]
    pub last_seen: Option<u64>,
    /// Why the last call failed; `None` when it worked.
    #[serde(default)]
    pub last_error: Option<String>,
}

/// What the user typed about a server.
#[derive(Clone, Default, Deserialize)]
#[serde(default)]
pub struct Draft {
    /// The name.
    pub name: String,
    /// The address, as pasted.
    pub url: String,
    /// The API token. Empty keeps the one there is.
    pub token: String,
    /// See [`Server::production`].
    pub production: bool,
    /// The client id for Cloudflare Access; empty for none.
    pub access_client_id: String,
    /// Its secret. Empty keeps the one there is.
    pub access_client_secret: String,
}

impl std::fmt::Debug for Draft {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Draft({} at {})", self.name, self.url)
    }
}

/// A `cipi-cli` profile the app does not have yet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Importable {
    /// Its name.
    pub name: String,
    /// Its address.
    pub url: String,
    /// Why it cannot come along, if so.
    pub problem: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
struct File {
    version: u32,
    #[serde(default)]
    servers: Vec<Server>,
}

struct State {
    servers: Vec<Server>,
    /// Read once: on macOS every read starts a process.
    tokens: HashMap<String, Zeroizing<String>>,
}

/// Gives the secret store when a secret is first needed. Listing servers needs
/// none, so it never makes the system ask the user anything.
pub type SecretsOnDemand = Box<dyn Fn() -> Arc<dyn SecretStore> + Send + Sync>;

/// The servers of the app, in `servers.json`, with their tokens in the secret
/// store and a `cipi-cli` profile each. Calls touch files and the secret store,
/// so they block.
pub struct Servers {
    file: PathBuf,
    secrets: SecretsOnDemand,
    profiles: Profiles,
    state: Mutex<State>,
}

fn access_account(id: &str) -> String {
    format!("access-{id}")
}

fn missing() -> RemoteError {
    RemoteError::new(ErrorKind::NotFound, "This server is no longer in the list.")
}

fn check_token(token: &str) -> Result<(), RemoteError> {
    if token.chars().any(|c| c.is_control() || c.is_whitespace()) || !token.is_ascii() {
        return Err(RemoteError::invalid(
            "token",
            "This does not look like an API token. Copy it again, on one line.",
        ));
    }
    Ok(())
}

impl Servers {
    /// Opens the list in `file`. `previous` is the file of the app's version
    /// 2.0, whose servers are taken over the first time.
    pub fn open(
        file: PathBuf,
        secrets: SecretsOnDemand,
        profiles: Profiles,
        previous: Option<&Path>,
    ) -> Result<Self, RemoteError> {
        let (servers, first_run) = match read(&file)? {
            Some(bytes) => {
                let kept: File =
                    serde_json::from_slice(&bytes).map_err(|e| trouble(&file, &e.to_string()))?;
                if kept.version > VERSION {
                    return Err(RemoteError::new(
                        ErrorKind::Local,
                        "The list of servers was saved by a newer version of the app. Update Cipi to open it.",
                    ));
                }
                (kept.servers, false)
            }
            None => (Vec::new(), true),
        };
        let this = Self {
            file,
            secrets,
            profiles,
            state: Mutex::new(State {
                servers,
                tokens: HashMap::new(),
            }),
        };
        if first_run {
            if let Some(bytes) = previous.and_then(|p| read(p).ok().flatten()) {
                this.take_over(&bytes)?;
            }
        }
        Ok(this)
    }

    fn take_over(&self, previous: &[u8]) -> Result<(), RemoteError> {
        let mut state = self.guard();
        for old in legacy::servers(previous) {
            let Ok(endpoint) = Endpoint::parse(&old.url) else {
                continue;
            };
            if check_name(&old.name).is_err() || taken(&state.servers, &old.name, None) {
                continue;
            }
            let last_error = (!old.has_token()).then(|| {
                "The token of the previous version cannot be read. Edit the server and paste it again."
                    .to_owned()
            });
            let id = new_id(&state.servers);
            state.servers.push(Server {
                paused: old.is_active == Some(false),
                ip: old.ip,
                last_error,
                ..fresh(id, old.name, endpoint.as_str())
            });
        }
        self.save(&state)
    }

    fn guard(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn save(&self, state: &State) -> Result<(), RemoteError> {
        let file = File {
            version: VERSION,
            servers: state.servers.clone(),
        };
        let bytes = serde_json::to_vec_pretty(&file)
            .map_err(|e| RemoteError::new(ErrorKind::Local, e.to_string()))?;
        write_private(&self.file, &bytes)
    }

    /// The servers in the user's order.
    pub fn list(&self) -> Vec<Server> {
        self.guard().servers.clone()
    }

    /// One server.
    pub fn get(&self, id: &str) -> Result<Server, RemoteError> {
        let state = self.guard();
        let found = state.servers.iter().find(|s| s.id == id);
        found.cloned().ok_or_else(missing)
    }

    /// What a server that is not saved yet, or its edit, would call with. For
    /// the test before saving.
    pub fn try_out(&self, id: Option<&str>, draft: &Draft) -> Result<Credentials, RemoteError> {
        let endpoint = Endpoint::parse(&draft.url)?;
        let mut token = Zeroizing::new(normalize_token(&draft.token));
        check_token(&token)?;
        let current = id.map(|id| self.get(id)).transpose()?;
        if token.is_empty() {
            let Some(current) = &current else {
                return Err(RemoteError::invalid(
                    "token",
                    "Paste the server's API token.",
                ));
            };
            if current.url != endpoint.as_str() {
                return Err(RemoteError::invalid(
                    "token",
                    "The address changed, so paste the token again: it is only sent where you say.",
                ));
            }
            token = self.token(current)?;
        }
        let access = self.draft_access(current.as_ref(), draft)?;
        Ok(Credentials {
            endpoint,
            token,
            access,
        })
    }

    fn draft_access(
        &self,
        current: Option<&Server>,
        draft: &Draft,
    ) -> Result<Option<Access>, RemoteError> {
        let client_id = draft.access_client_id.trim().to_owned();
        if client_id.is_empty() {
            return Ok(None);
        }
        let header = |s: &str| s.chars().all(|c| c.is_ascii_graphic());
        if !header(&client_id) {
            return Err(RemoteError::invalid(
                "access_client_id",
                "This is the CF-Access-Client-Id value, such as 1a2b3c.access.",
            ));
        }
        let typed = draft.access_client_secret.trim();
        let secret = if typed.is_empty() {
            let kept =
                current.map(|c| (self.secrets)().get(DESKTOP_SERVICE, &access_account(&c.id)));
            kept.transpose()?.flatten()
        } else {
            Some(typed.to_owned()).filter(|s| header(s))
        };
        let Some(secret) = secret else {
            return Err(RemoteError::invalid(
                "access_client_secret",
                "Paste the CF-Access-Client-Secret that goes with this client id.",
            ));
        };
        Ok(Some(Access {
            client_id,
            client_secret: Zeroizing::new(secret),
        }))
    }

    /// Adds a server and makes it a `cipi-cli` profile.
    pub fn add(&self, draft: &Draft) -> Result<Server, RemoteError> {
        let name = draft.name.trim().to_owned();
        check_name(&name)?;
        let credentials = self.try_out(None, draft)?;
        let url = credentials.endpoint.as_str().to_owned();
        let mut state = self.guard();
        if taken(&state.servers, &name, None) {
            return Err(name_taken());
        }
        let from_cli = self.profiles.get(&name)?.is_some();
        let server = Server {
            production: draft.production,
            from_cli,
            access_client_id: credentials.access.as_ref().map(|a| a.client_id.clone()),
            ..fresh(new_id(&state.servers), name, &url)
        };
        self.keep_secrets(&server, None, &credentials)?;
        state
            .tokens
            .insert(server.id.clone(), credentials.token.clone());
        state.servers.push(server.clone());
        self.save(&state)?;
        Ok(server)
    }

    /// Changes a server. A new name or address moves its profile along.
    pub fn edit(&self, id: &str, draft: &Draft) -> Result<Server, RemoteError> {
        let name = draft.name.trim().to_owned();
        check_name(&name)?;
        let credentials = self.try_out(Some(id), draft)?;
        let current = self.get(id)?;
        let mut state = self.guard();
        if taken(&state.servers, &name, Some(id)) {
            return Err(name_taken());
        }
        let server = Server {
            name,
            url: credentials.endpoint.as_str().to_owned(),
            production: draft.production,
            access_client_id: credentials.access.as_ref().map(|a| a.client_id.clone()),
            last_error: None,
            ..current.clone()
        };
        let was = (server.name == current.name).then_some(current.url.as_str());
        self.keep_secrets(&server, was, &credentials)?;
        if server.name != current.name {
            self.forget(&current)?;
        }
        state
            .tokens
            .insert(id.to_owned(), credentials.token.clone());
        if let Some(slot) = state.servers.iter_mut().find(|s| s.id == id) {
            *slot = server.clone();
        }
        self.save(&state)?;
        Ok(server)
    }

    fn keep_secrets(
        &self,
        server: &Server,
        was: Option<&str>,
        credentials: &Credentials,
    ) -> Result<(), RemoteError> {
        self.profiles.check_free(&server.name, &server.url, was)?;
        (self.secrets)().set(CLI_SERVICE, &server.name, &credentials.token)?;
        let account = access_account(&server.id);
        match &credentials.access {
            Some(a) => (self.secrets)().set(DESKTOP_SERVICE, &account, &a.client_secret)?,
            None => (self.secrets)().delete(DESKTOP_SERVICE, &account)?,
        }
        self.profiles
            .save(&server.name, &server.url, was, &credentials.token)
    }

    /// Forgets the token and the profile, unless `cipi-cli` has given the name
    /// to another server since: then both are that one's.
    fn forget(&self, server: &Server) -> Result<(), RemoteError> {
        let profile = self.profiles.get(&server.name)?;
        if profile.is_none_or(|p| p.is_at(&server.url)) {
            self.profiles.remove(&server.name, &server.url)?;
            (self.secrets)().delete(CLI_SERVICE, &server.name)?;
        }
        Ok(())
    }

    /// Takes a server off the list. Nothing changes on the server. With
    /// `keep_profile`, `cipi-cli` keeps it, and its token stays.
    pub fn remove(&self, id: &str, keep_profile: bool) -> Result<(), RemoteError> {
        let server = self.get(id)?;
        if !keep_profile {
            self.forget(&server)?;
        }
        (self.secrets)().delete(DESKTOP_SERVICE, &access_account(id))?;
        let mut state = self.guard();
        state.servers.retain(|s| s.id != id);
        state.tokens.remove(id);
        self.save(&state)
    }

    /// Puts the servers in the order of `ids`; any left out go last.
    pub fn reorder(&self, ids: &[String]) -> Result<(), RemoteError> {
        let mut state = self.guard();
        let place = |s: &Server| ids.iter().position(|id| *id == s.id).unwrap_or(usize::MAX);
        state.servers.sort_by_key(place);
        self.save(&state)
    }

    /// Leaves a server alone, or takes it up again.
    pub fn pause(&self, id: &str, paused: bool) -> Result<(), RemoteError> {
        let mut state = self.guard();
        let server = state.servers.iter_mut().find(|s| s.id == id);
        server.ok_or_else(missing)?.paused = paused;
        self.save(&state)
    }

    /// Everything needed to call a server.
    pub fn credentials(&self, id: &str) -> Result<Credentials, RemoteError> {
        let server = self.get(id)?;
        let token = self.token(&server)?;
        let access = match &server.access_client_id {
            Some(client_id) => {
                let secret = (self.secrets)().get(DESKTOP_SERVICE, &access_account(id))?;
                let secret = secret.ok_or_else(|| {
                    RemoteError::new(
                        ErrorKind::Unauthorized,
                        "The Cloudflare Access secret of this server is gone. Edit the server and paste it again.",
                    )
                })?;
                Some(Access {
                    client_id: client_id.clone(),
                    client_secret: Zeroizing::new(secret),
                })
            }
            None => None,
        };
        Ok(Credentials {
            endpoint: Endpoint::parse(&server.url)?,
            token,
            access,
        })
    }

    /// The token of a server. One that `cipi-cli` renewed is found again after
    /// [`Self::forget_token`].
    fn token(&self, server: &Server) -> Result<Zeroizing<String>, RemoteError> {
        if let Some(token) = self.guard().tokens.get(&server.id) {
            return Ok(token.clone());
        }
        let profile = self.profiles.get(&server.name)?;
        if let Some(p) = profile.as_ref().filter(|p| !p.is_at(&server.url)) {
            return Err(RemoteError::new(
                ErrorKind::Local,
                format!(
                    "cipi-cli now uses the name {} for {}, and its token with it. Edit this server to give it another name and its token.",
                    server.name, p.endpoint
                ),
            ));
        }
        let token = self.token_of(&server.name, profile)?.ok_or_else(|| {
            RemoteError::new(
                ErrorKind::Unauthorized,
                "The token of this server is not on this computer. Edit the server and paste it again.",
            )
        })?;
        self.guard().tokens.insert(server.id.clone(), token.clone());
        Ok(token)
    }

    fn token_of(
        &self,
        name: &str,
        profile: Option<Profile>,
    ) -> Result<Option<Zeroizing<String>>, RemoteError> {
        if let Some(token) = profile.and_then(|p| p.token) {
            return Ok(Some(token));
        }
        Ok((self.secrets)().get(CLI_SERVICE, name)?.map(Zeroizing::new))
    }

    /// Reads the token again next time, after the server refused it.
    pub fn forget_token(&self, id: &str) {
        self.guard().tokens.remove(id);
    }

    /// Notes what a call said about the connection. True when what the list
    /// shows has changed.
    pub fn record(&self, id: &str, contact: &Contact, now: u64) -> bool {
        let mut state = self.guard();
        let Some(server) = state.servers.iter_mut().find(|s| s.id == id) else {
            return false;
        };
        let changed = match contact {
            Contact::Fine => {
                let recent = server
                    .last_seen
                    .is_some_and(|at| now.saturating_sub(at) < SEEN_EVERY);
                if recent && server.last_error.is_none() {
                    return false;
                }
                server.last_seen = Some(now);
                server.last_error.take().is_some()
            }
            Contact::Broken(why) => {
                if server.last_error.as_ref() == Some(why) {
                    return false;
                }
                server.last_error = Some(why.clone());
                true
            }
        };
        let _ = self.save(&state);
        changed
    }

    /// Keeps the machine's name, address and version from `GET /status`. True
    /// when one is new.
    pub fn learn(&self, id: &str, status: &Value) -> bool {
        let system = status.pointer("/data/system");
        let word = |key: &str| {
            let text = system?.get(key).and_then(Value::as_str)?.trim();
            let fine = !text.is_empty() && text.len() <= 253 && !text.contains(char::is_control);
            fine.then(|| text.to_owned())
        };
        let mut state = self.guard();
        let Some(server) = state.servers.iter_mut().find(|s| s.id == id) else {
            return false;
        };
        let before = server.clone();
        server.hostname = word("hostname").or(server.hostname.take());
        server.ip = word("ip").or(server.ip.take());
        server.cipi = word("cipi").or(server.cipi.take());
        let changed = *server != before;
        if changed {
            let _ = self.save(&state);
        }
        changed
    }

    /// The profiles of `cipi-cli` that are not in the app.
    pub fn importable(&self) -> Result<Vec<Importable>, RemoteError> {
        let profiles = self.profiles.list()?;
        let servers = self.list();
        Ok(profiles
            .into_iter()
            .filter(|p| !servers.iter().any(|s| p.is_at(&s.url)))
            .map(|p| {
                let problem = check_name(&p.name)
                    .and_then(|()| Endpoint::parse(&p.endpoint).map(drop))
                    .err()
                    .map(|e| e.message)
                    .or_else(|| {
                        taken(&servers, &p.name, None)
                            .then(|| "The app has another server with this name.".to_owned())
                    });
                Importable {
                    name: p.name,
                    url: p.endpoint,
                    problem,
                }
            })
            .collect())
    }

    /// Adds the named `cipi-cli` profiles to the list, as they are.
    pub fn import(&self, names: &[String]) -> Result<Vec<Server>, RemoteError> {
        let ready = self.importable()?;
        let mut state = self.guard();
        let mut added = Vec::new();
        for profile in ready
            .into_iter()
            .filter(|p| p.problem.is_none() && names.contains(&p.name))
        {
            let endpoint = Endpoint::parse(&profile.url)?;
            let server = Server {
                from_cli: true,
                ..fresh(new_id(&state.servers), profile.name, endpoint.as_str())
            };
            state.servers.push(server.clone());
            added.push(server);
        }
        self.save(&state)?;
        Ok(added)
    }
}

fn fresh(id: String, name: String, url: &str) -> Server {
    Server {
        id,
        name,
        url: url.to_owned(),
        production: false,
        paused: false,
        from_cli: false,
        ip: None,
        hostname: None,
        cipi: None,
        access_client_id: None,
        last_seen: None,
        last_error: None,
    }
}

fn taken(servers: &[Server], name: &str, except: Option<&str>) -> bool {
    servers
        .iter()
        .any(|s| s.name.eq_ignore_ascii_case(name) && Some(s.id.as_str()) != except)
}

fn name_taken() -> RemoteError {
    RemoteError::invalid("name", "There is already a server with this name.")
}

fn new_id(servers: &[Server]) -> String {
    loop {
        let id = format!("{:010x}", rand::random::<u64>() >> 24);
        if !servers.iter().any(|s| s.id == id) {
            return id;
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use cipi_secrets::MemoryStore;
    use serde_json::json;

    use super::*;

    struct Desk {
        dir: tempfile::TempDir,
        secrets: Arc<MemoryStore>,
    }

    impl Desk {
        fn new() -> Self {
            Self {
                dir: tempfile::tempdir().unwrap(),
                secrets: Arc::new(MemoryStore::default()),
            }
        }

        fn profiles(&self) -> Profiles {
            Profiles::new(self.dir.path().join("config.json"), true)
        }

        fn open(&self) -> Servers {
            let previous = self.dir.path().join("cipi-desktop.json");
            Servers::open(
                self.dir.path().join("servers.json"),
                self.on_demand(),
                self.profiles(),
                Some(&previous),
            )
            .unwrap()
        }

        fn on_demand(&self) -> SecretsOnDemand {
            let store: Arc<dyn SecretStore> = self.secrets.clone();
            Box::new(move || Arc::clone(&store))
        }

        fn cli_token(&self, name: &str) -> Option<String> {
            self.secrets.get(CLI_SERVICE, name).unwrap()
        }
    }

    fn draft(name: &str, url: &str, token: &str) -> Draft {
        Draft {
            name: name.to_owned(),
            url: url.to_owned(),
            token: token.to_owned(),
            ..Draft::default()
        }
    }

    #[test]
    fn a_server_is_a_profile_of_cipi_cli_too() {
        let desk = Desk::new();
        let servers = desk.open();
        let added = servers
            .add(&draft(" web ", "vps.example.com/", "Bearer 1|abc"))
            .unwrap();
        assert_eq!(
            (added.name.as_str(), added.url.as_str()),
            ("web", "https://vps.example.com")
        );
        assert_eq!(desk.cli_token("web").as_deref(), Some("1|abc"));
        assert!(desk
            .profiles()
            .get("web")
            .unwrap()
            .unwrap()
            .is_at(&added.url));
        assert!(
            !std::fs::read_to_string(desk.dir.path().join("servers.json"))
                .unwrap()
                .contains("1|abc")
        );

        let again = desk.open();
        assert_eq!(again.list(), servers.list());
        assert_eq!(
            again.credentials(&added.id).unwrap().token.as_str(),
            "1|abc"
        );

        again.remove(&added.id, false).unwrap();
        assert!(again.list().is_empty());
        assert_eq!(desk.cli_token("web"), None);
        assert!(desk.profiles().get("web").unwrap().is_none());
    }

    #[test]
    fn says_what_is_wrong_and_where() {
        let desk = Desk::new();
        let servers = desk.open();
        servers
            .add(&draft("web", "vps.example.com", "1|abc"))
            .unwrap();
        desk.profiles()
            .save("theirs", "https://other.example.com", None, "9|z")
            .unwrap();
        for (name, url, token, field) in [
            ("", "a.example.com", "1|a", "name"),
            ("WEB", "a.example.com", "1|a", "name"),
            ("theirs", "a.example.com", "1|a", "name"),
            ("new", "http://a.example.com", "1|a", "url"),
            ("new", "a.example.com", "", "token"),
            ("new", "a.example.com", "two words", "token"),
        ] {
            let error = servers.add(&draft(name, url, token)).unwrap_err();
            assert!(error.errors.contains_key(field), "{name} {url}: {error:?}");
        }
        assert_eq!(servers.list().len(), 1);
        assert_eq!(desk.cli_token("theirs"), None);
    }

    #[test]
    fn edits_move_the_profile_and_keep_the_token() {
        let desk = Desk::new();
        let servers = desk.open();
        let id = servers
            .add(&draft("web", "vps.example.com", "1|abc"))
            .unwrap()
            .id;

        servers
            .edit(&id, &draft("live", "vps.example.com", ""))
            .unwrap();
        assert_eq!(desk.cli_token("web"), None);
        assert_eq!(desk.cli_token("live").as_deref(), Some("1|abc"));
        assert!(desk.profiles().get("web").unwrap().is_none());

        let error = servers
            .edit(&id, &draft("live", "new.example.com", ""))
            .unwrap_err();
        assert!(error.errors.contains_key("token"));
        servers
            .edit(&id, &draft("live", "new.example.com", "2|new"))
            .unwrap();
        assert!(desk
            .profiles()
            .get("live")
            .unwrap()
            .unwrap()
            .is_at("https://new.example.com"));
        assert_eq!(servers.credentials(&id).unwrap().token.as_str(), "2|new");
    }

    #[test]
    fn a_token_never_goes_to_the_address_of_another_profile() {
        let desk = Desk::new();
        let id = desk
            .open()
            .add(&draft("web", "vps.example.com", "1|abc"))
            .unwrap()
            .id;
        desk.profiles()
            .save(
                "web",
                "https://other.example.com",
                Some("https://vps.example.com"),
                "9|z",
            )
            .unwrap();
        desk.secrets.set(CLI_SERVICE, "web", "9|z").unwrap();
        let servers = desk.open();
        let error = servers.credentials(&id).unwrap_err();
        assert!(error.message.contains("https://other.example.com"));
        servers.remove(&id, false).unwrap();
        assert_eq!(desk.cli_token("web").as_deref(), Some("9|z"));
    }

    #[test]
    fn keeps_the_secret_of_cloudflare_access_apart() {
        let desk = Desk::new();
        let servers = desk.open();
        let mut typed = draft("web", "vps.example.com", "1|abc");
        typed.access_client_id = "abc.access".to_owned();
        assert!(servers
            .add(&typed)
            .unwrap_err()
            .errors
            .contains_key("access_client_secret"));
        typed.access_client_secret = "hush".to_owned();
        let id = servers.add(&typed).unwrap().id;
        typed.access_client_secret.clear();
        typed.token.clear();
        servers.edit(&id, &typed).unwrap();
        let access = desk.open().credentials(&id).unwrap().access.unwrap();
        assert_eq!(access.client_secret.as_str(), "hush");
        typed.access_client_id.clear();
        servers.edit(&id, &typed).unwrap();
        assert!(servers.credentials(&id).unwrap().access.is_none());
        assert!(!format!("{typed:?}").contains("1|abc"));
    }

    #[test]
    fn imports_the_profiles_of_cipi_cli() {
        let desk = Desk::new();
        let profiles = desk.profiles();
        profiles
            .save("known", "https://known.example.com", None, "")
            .unwrap();
        profiles
            .save("web", "https://vps.example.com", None, "")
            .unwrap();
        profiles
            .save("plain", "http://plain.example.com", None, "")
            .unwrap();
        desk.secrets.set(CLI_SERVICE, "web", "1|abc").unwrap();
        let servers = desk.open();
        servers
            .add(&draft("known", "known.example.com", "1|k"))
            .unwrap();

        let ready = servers.importable().unwrap();
        let names: Vec<_> = ready
            .iter()
            .map(|i| (i.name.as_str(), i.problem.is_none()))
            .collect();
        assert_eq!(names, [("plain", false), ("web", true)]);
        let added = servers
            .import(&["web".to_owned(), "plain".to_owned(), "nope".to_owned()])
            .unwrap();
        assert_eq!(added.len(), 1);
        assert!(added[0].from_cli);
        assert_eq!(
            servers.credentials(&added[0].id).unwrap().token.as_str(),
            "1|abc"
        );
        servers.remove(&added[0].id, true).unwrap();
        assert_eq!(desk.cli_token("web").as_deref(), Some("1|abc"));
        assert!(profiles.get("web").unwrap().is_some());
    }

    #[test]
    fn takes_over_the_servers_of_the_previous_version_once() {
        let desk = Desk::new();
        let old = json!({"servers": [
            {"id": 1, "name": "web", "url": "https://vps.example.com", "ip": "203.0.113.10", "token_ref": "keychain"},
            {"id": 2, "name": "old", "url": "https://old.example.com", "is_active": false, "token": "djEw"},
            {"id": 3, "name": "bad name", "url": "https://x.example.com", "token_ref": "keychain"},
        ]});
        std::fs::write(desk.dir.path().join("cipi-desktop.json"), old.to_string()).unwrap();
        desk.secrets.set(CLI_SERVICE, "web", "1|abc").unwrap();
        let servers = desk.open();
        let list = servers.list();
        assert_eq!(list.len(), 2);
        assert!(list[0].paused && list[0].last_error.is_some());
        assert_eq!(
            servers.credentials(&list[1].id).unwrap().token.as_str(),
            "1|abc"
        );
        for server in &list {
            servers.remove(&server.id, true).unwrap();
        }
        assert!(desk.open().list().is_empty());
    }

    #[test]
    fn notes_the_state_of_a_connection_without_writing_all_the_time() {
        let desk = Desk::new();
        let servers = desk.open();
        let id = servers
            .add(&draft("web", "vps.example.com", "1|abc"))
            .unwrap()
            .id;
        let broken = Contact::Broken("down".to_owned());
        assert!(!servers.record(&id, &Contact::Fine, 1000));
        assert!(!servers.record(&id, &Contact::Fine, 1030));
        assert_eq!(servers.get(&id).unwrap().last_seen, Some(1000));
        assert!(servers.record(&id, &broken, 1040));
        assert!(!servers.record(&id, &broken, 1050));
        assert!(servers.record(&id, &Contact::Fine, 1055));
        assert_eq!(servers.get(&id).unwrap().last_seen, Some(1055));
        assert!(!servers.record("gone", &broken, 1));

        let status = json!({"data": {"system": {"hostname": "vmi123", "ip": "203.0.113.10", "cipi": "6.0.0"}}});
        assert!(servers.learn(&id, &status));
        assert!(!servers.learn(&id, &status));
        assert!(!servers.learn(&id, &json!({})));
        assert_eq!(
            servers.get(&id).unwrap().hostname.as_deref(),
            Some("vmi123")
        );
    }

    #[test]
    fn keeps_the_users_order_and_what_is_paused() {
        let desk = Desk::new();
        let servers = desk.open();
        let ids: Vec<String> = ["a", "b", "c"]
            .iter()
            .map(|n| {
                servers
                    .add(&draft(n, &format!("{n}.example.com"), "1|a"))
                    .unwrap()
                    .id
            })
            .collect();
        servers.reorder(&[ids[2].clone(), ids[0].clone()]).unwrap();
        servers.pause(&ids[1], true).unwrap();
        let names: Vec<_> = desk
            .open()
            .list()
            .into_iter()
            .map(|s| (s.name, s.paused))
            .collect();
        assert_eq!(
            names,
            [
                ("c".to_owned(), false),
                ("a".to_owned(), false),
                ("b".to_owned(), true)
            ]
        );
        assert!(servers.pause("gone", true).is_err());
    }

    #[test]
    fn a_list_from_a_newer_app_is_left_alone() {
        let desk = Desk::new();
        let file = desk.dir.path().join("servers.json");
        std::fs::write(&file, r#"{"version":9,"servers":[]}"#).unwrap();
        let opened = Servers::open(file, desk.on_demand(), desk.profiles(), None);
        assert_eq!(opened.err().unwrap().kind, ErrorKind::Local);
    }
}
