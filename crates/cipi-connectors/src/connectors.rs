use std::collections::BTreeMap;
use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use cipi_secrets::SecretStore;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::catalog::{redact, secret_fields};
use crate::error::ConnectorsError;
use crate::pool::{Context, Pool};
use crate::registry::{Account, Registry};
use crate::CONNECTOR_SERVICE;

type Fields = Map<String, Value>;

/// The form of an account.
#[derive(Clone, Deserialize)]
pub struct Draft {
    /// The account to change, or none to add one.
    #[serde(default)]
    pub id: Option<String>,
    /// The key of the connector. A change keeps the one the account has.
    pub connector: String,
    /// What the user calls it.
    pub name: String,
    /// The fields. A secret left empty keeps the stored one; `null` forgets it.
    pub values: Fields,
}

/// What of an account can be shown again.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Shown {
    /// The fields that are not secret.
    pub values: Fields,
    /// The names of the secrets that are stored.
    pub stored: Vec<String>,
}

impl fmt::Debug for Draft {
    /// Without the values: some are secret.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Draft")
            .field("id", &self.id)
            .field("connector", &self.connector)
            .field("name", &self.name)
            .finish_non_exhaustive()
    }
}

/// Where in a connector's page an action or a field is.
#[derive(Clone, Default, Deserialize)]
#[serde(default)]
pub struct Place {
    section: String,
    action: String,
    /// The action is above the list, not on a row.
    toolbar: bool,
    row: Value,
    /// What the section was opened with, for one below another.
    context: Value,
}

/// What can be asked of an account's page.
#[derive(Clone, Deserialize)]
#[serde(tag = "method", rename_all = "snake_case")]
pub enum Ask {
    /// The rows of a section, or its facts.
    List {
        /// The section.
        section: String,
        /// What it was opened with.
        #[serde(default)]
        context: Value,
    },
    /// The options of a field that come from the provider.
    Options {
        /// Where the field is.
        #[serde(flatten)]
        place: Place,
        /// Its name.
        field: String,
    },
    /// What a form starts with.
    Defaults {
        /// Where the form is.
        #[serde(flatten)]
        place: Place,
    },
    /// Does something.
    Run {
        /// What.
        #[serde(flatten)]
        place: Place,
        /// The fields of its form.
        #[serde(default)]
        input: Value,
    },
    /// Asks about work the provider does on its own.
    Poll {
        /// What names that work.
        token: String,
    },
}

/// The accounts, and what their providers answer.
pub struct Connectors {
    pool: Pool,
    registry: Registry,
    secrets: Arc<dyn SecretStore>,
    catalog: Mutex<Option<Arc<Vec<Value>>>>,
    servers: Mutex<BTreeMap<String, String>>,
    /// Goes up when the servers or the accounts change.
    revision: AtomicU64,
    /// One change of the accounts at a time.
    writing: Mutex<()>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether a field was left empty. The connectors take a missing one the same.
fn blank(value: &Value) -> bool {
    value.is_null() || value.as_str() == Some("")
}

fn new_id() -> String {
    let mut bytes = [0_u8; 8];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

impl Connectors {
    /// The accounts in `registry`, with their credentials in `secrets`.
    #[must_use]
    pub fn new(pool: Pool, registry: Registry, secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            pool,
            registry,
            secrets,
            catalog: Mutex::default(),
            servers: Mutex::default(),
            revision: AtomicU64::new(1),
            writing: Mutex::default(),
        }
    }

    /// Stops the hosts that had nothing to do for `idle`; says how many are
    /// left.
    pub fn reap(&self, idle: Duration) -> usize {
        self.pool.reap(idle)
    }

    /// The servers of the app, name and address: the value of a DNS record may
    /// be the name of one.
    pub fn set_servers(&self, servers: BTreeMap<String, String>) {
        let mut known = lock(&self.servers);
        if *known != servers {
            *known = servers;
            self.changed();
        }
    }

    fn changed(&self) {
        self.revision.fetch_add(1, Ordering::Relaxed);
    }

    /// Every connector there is, as the package describes them.
    pub fn catalog(&self) -> Result<Arc<Vec<Value>>, ConnectorsError> {
        if let Some(known) = lock(&self.catalog).as_ref() {
            return Ok(Arc::clone(known));
        }
        let answer = self.call("catalog", &json!({}), &Fields::new())?;
        let Value::Array(list) = answer else {
            return Err(ConnectorsError::Unexpected(
                "The connectors gave an answer that makes no sense.".to_owned(),
            ));
        };
        let list = Arc::new(list);
        *lock(&self.catalog) = Some(Arc::clone(&list));
        Ok(list)
    }

    /// The accounts. Reads no credentials.
    pub fn accounts(&self) -> Result<Vec<Account>, ConnectorsError> {
        Ok(self.registry.accounts()?)
    }

    /// The fields of an account, to edit it. Of its secrets only which there are.
    pub fn values(&self, id: &str) -> Result<Shown, ConnectorsError> {
        let account = self.account(id)?;
        let mut values = match self.credentials(id) {
            Ok(values) => values,
            Err(ConnectorsError::NoCredentials) => Fields::new(),
            Err(error) => return Err(error),
        };
        let mut stored = Vec::new();
        for name in secret_fields(&self.catalog()?, &account.connector) {
            if values.remove(&name).is_some_and(|v| !blank(&v)) {
                stored.push(name);
            }
        }
        Ok(Shown { values, stored })
    }

    /// Adds or changes an account, once its provider accepts the credentials.
    pub fn save(&self, draft: Draft, now: u64) -> Result<Account, ConnectorsError> {
        let name = draft.name.trim();
        if name.is_empty() {
            return Err(ConnectorsError::NoName);
        }
        let known = draft.id.as_deref().map(|id| self.account(id)).transpose()?;
        let connector = known
            .as_ref()
            .map_or(draft.connector.as_str(), |a| a.connector.as_str())
            .to_owned();
        let secret = secret_fields(&self.catalog()?, &connector);
        let stored = match &known {
            Some(account) => match self.credentials(&account.id) {
                Err(ConnectorsError::NoCredentials) => Fields::new(),
                other => other?,
            },
            None => Fields::new(),
        };
        let mut credentials = draft.values;
        for (field, value) in stored {
            let empty = credentials
                .get(&field)
                .is_none_or(|v| v.as_str() == Some(""));
            if empty && secret.contains(&field) {
                credentials.insert(field, value);
            }
        }

        credentials.retain(|_, value| !blank(value));

        let status = self.verified(&connector, &credentials)?;
        let account = Account {
            id: known.map_or_else(new_id, |a| a.id),
            connector,
            name: name.to_owned(),
            status,
            healthy: true,
            checked_at: Some(now),
        };
        let _writing = lock(&self.writing);
        let text = Value::Object(credentials).to_string();
        self.secrets.set(CONNECTOR_SERVICE, &account.id, &text)?;
        self.registry.put(&account)?;
        self.changed();
        Ok(account)
    }

    /// Checks an account again, and keeps what came out.
    pub fn verify(&self, id: &str, now: u64) -> Result<Account, ConnectorsError> {
        let mut account = self.account(id)?;
        let checked = self
            .credentials(id)
            .and_then(|credentials| self.verified(&account.connector, &credentials));
        match checked {
            Ok(status) => {
                account.status = status;
                account.healthy = true;
            }
            Err(
                error @ (ConnectorsError::Provider(_)
                | ConnectorsError::Refused(_)
                | ConnectorsError::NoCredentials),
            ) => {
                account.status = error.to_string();
                account.healthy = false;
            }
            // Nothing was learnt about the account.
            Err(error) => return Err(error),
        }
        account.checked_at = Some(now);
        let _writing = lock(&self.writing);
        self.account(id)?;
        self.registry.put(&account)?;
        Ok(account)
    }

    fn verified(&self, connector: &str, credentials: &Fields) -> Result<String, ConnectorsError> {
        let params = json!({ "connector": connector, "credentials": credentials });
        let answer = self.call("verify", &params, credentials)?;
        Ok(answer.as_str().unwrap_or_default().to_owned())
    }

    /// Forgets an account and its credentials. Nothing changes at the provider.
    pub fn remove(&self, id: &str) -> Result<(), ConnectorsError> {
        let account = self.account(id)?;
        let _writing = lock(&self.writing);
        self.secrets.delete(CONNECTOR_SERVICE, &account.id)?;
        self.registry.remove(&account.id)?;
        self.changed();
        Ok(())
    }

    /// The sections of a connector's page.
    pub fn sections(&self, connector: &str) -> Result<Value, ConnectorsError> {
        let params = json!({ "connector": connector });
        self.call("sections", &params, &Fields::new())
    }

    /// Asks about an account, or does something with it.
    pub fn ask(&self, id: &str, ask: Ask) -> Result<Value, ConnectorsError> {
        let account = self.account(id)?;
        let place = |p: Place| {
            json!({
                "section": p.section, "action": p.action, "toolbar": p.toolbar,
                "row": p.row, "context": p.context,
            })
        };
        let (method, mut params) = match ask {
            Ask::List { section, context } => {
                ("list", json!({ "section": section, "context": context }))
            }
            Ask::Options { place: at, field } => {
                let mut params = place(at);
                insert(&mut params, "field", field.into());
                ("options", params)
            }
            Ask::Defaults { place: at } => ("defaults", place(at)),
            Ask::Run { place: at, input } => {
                let mut params = place(at);
                insert(&mut params, "input", input);
                ("run", params)
            }
            Ask::Poll { token } => ("poll", json!({ "token": token })),
        };
        insert(&mut params, "connector", account.connector.into());
        let credentials = if method == "defaults" {
            Fields::new()
        } else {
            self.credentials(id)?
        };
        insert(
            &mut params,
            "credentials",
            Value::Object(credentials.clone()),
        );
        let answer = self.call(method, &params, &credentials);
        if method == "run" {
            // It may have added a zone or a server the hosts remember not to have.
            self.changed();
        }
        answer
    }

    fn call(
        &self,
        method: &str,
        params: &Value,
        credentials: &Fields,
    ) -> Result<Value, ConnectorsError> {
        let secrets = || {
            credentials
                .values()
                .filter_map(|v| v.as_str().map(str::to_owned))
        };
        let clean = |message: &str| redact(message, secrets());
        self.pool
            .call(method, params, self)
            .map_err(|error| match error {
                ConnectorsError::Provider(m) => ConnectorsError::Provider(clean(&m)),
                ConnectorsError::Refused(m) => ConnectorsError::Refused(clean(&m)),
                ConnectorsError::Unexpected(m) => ConnectorsError::Unexpected(clean(&m)),
                ConnectorsError::Stopped(m) => ConnectorsError::Stopped(clean(&m)),
                other => other,
            })
    }

    fn account(&self, id: &str) -> Result<Account, ConnectorsError> {
        self.registry
            .accounts()?
            .into_iter()
            .find(|a| a.id == id)
            .ok_or(ConnectorsError::NoAccount)
    }

    fn credentials(&self, id: &str) -> Result<Fields, ConnectorsError> {
        let text = self
            .secrets
            .get(CONNECTOR_SERVICE, id)?
            .ok_or(ConnectorsError::NoCredentials)?;
        serde_json::from_str(&text).map_err(|_| ConnectorsError::NoCredentials)
    }
}

impl Context for Connectors {
    fn revision(&self) -> u64 {
        self.revision.load(Ordering::Relaxed)
    }

    /// The servers, and the credentials of every account, as one connector may
    /// work with another one (a mail provider publishes its records on
    /// Cloudflare). An account whose credentials cannot be read is left out.
    fn params(&self) -> Value {
        let mut accounts: BTreeMap<String, Vec<Value>> = BTreeMap::new();
        for account in self.registry.accounts().unwrap_or_default() {
            if let Ok(credentials) = self.credentials(&account.id) {
                accounts
                    .entry(account.connector)
                    .or_default()
                    .push(Value::Object(credentials));
            }
        }
        json!({ "servers": *lock(&self.servers), "accounts": accounts })
    }
}

fn insert(params: &mut Value, name: &str, value: Value) {
    if let Value::Object(fields) = params {
        fields.insert(name.to_owned(), value);
    }
}
