//! Databases for the UI: a workspace over a vault item, or over a database
//! service of this computer. The passwords are read here, from the vault, and
//! never go through the webview; the exception is the form being edited, which
//! has them anyway and can be tested before it is saved.

pub mod jobs;
pub mod redis;
pub mod sql;
mod tunnel;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use cipi_dbclient::redis::RedisClient;
use cipi_dbclient::schema::Table;
use cipi_dbclient::{expand_home, Client, DbError, Dialer, Options, Report, Server, Tls};
use cipi_vault::{
    DatabaseConnection, Engine, Environment, Id, Item, ItemData, SavedQuery, TlsMode, VaultError,
};
use serde::Serialize;
use tauri::{AppHandle, Listener, Manager, State};

use super::{blocking, now, Areas, VAULT_CHANGED};
use crate::error::GuiError;

/// What connects a workspace: the id of a vault item, or for what is on this
/// computer `local:<engine>:<port>`, with `:<site>` when it is one site's, and
/// `local:sqlite:<path>`.
type Connection = String;

/// Everything open on a database.
#[derive(Default)]
pub struct Databases {
    sessions: Mutex<HashMap<Connection, Arc<Session>>>,
    jobs: Mutex<Vec<jobs::Job>>,
}

/// A connection being used.
struct Session {
    /// What it was made from: once that changes, so does the session.
    data: DatabaseConnection,
    name: String,
    engine: Kind,
    /// The tables described so far, by database, schema and name.
    tables: Mutex<HashMap<[String; 3], Arc<Table>>>,
}

enum Kind {
    Sql(Client),
    Redis(Box<RedisClient>),
}

fn held<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The state, made on first use so it costs nothing to who has no databases.
/// Locking the vault closes what was opened with its passwords.
fn databases(app: &AppHandle) -> State<'_, Databases> {
    if app.try_state::<Databases>().is_none() && app.manage(Databases::default()) {
        let handle = app.clone();
        app.listen(VAULT_CHANGED, move |_| {
            let vault = handle.state::<Areas>().with_vault(|v| v.data().map(|_| ()));
            if vault.is_err() {
                held(&handle.state::<Databases>().sessions).retain(|id, _| local(id).is_some());
            }
        });
    }
    app.state::<Databases>()
}

/// A failure with what to do about it, when that is known.
fn explained(error: &DbError, through_ssh: bool) -> GuiError {
    let mut message = error.to_string();
    if let Some(advice) = error.advice(through_ssh) {
        let stop = if message.ends_with(['.', '?', '!']) {
            ""
        } else {
            "."
        };
        message = format!("{message}{stop} {advice}");
    }
    GuiError::daemon(error.ssh_code().unwrap_or(error.code()), message)
}

impl From<DbError> for GuiError {
    fn from(error: DbError) -> Self {
        explained(&error, false)
    }
}

/// A database service of this computer, as it is set up: the usual
/// administrator, without a password. Or a file of it.
fn local(id: &str) -> Option<DatabaseConnection> {
    let (engine, rest) = id.strip_prefix("local:")?.split_once(':')?;
    if engine == "sqlite" {
        return std::path::Path::new(rest)
            .is_absolute()
            .then(|| DatabaseConnection {
                engine: Engine::Sqlite,
                path: rest.to_owned(),
                environment: Environment::Development,
                ..DatabaseConnection::default()
            });
    }
    let port = rest.split_once(':').map_or(rest, |(port, _site)| port);
    let (engine, username) = match engine {
        "mysql" => (Engine::Mysql, "root"),
        "mariadb" => (Engine::Mariadb, "root"),
        "postgres" => (Engine::Postgres, "postgres"),
        "redis" => (Engine::Redis, ""),
        _ => return None,
    };
    Some(DatabaseConnection {
        engine,
        host: "127.0.0.1".to_owned(),
        port: port.parse().ok()?,
        username: username.to_owned(),
        tls: TlsMode::Off,
        environment: Environment::Development,
        ..DatabaseConnection::default()
    })
}

fn local_name(data: &DatabaseConnection) -> String {
    let file = std::path::Path::new(&data.path).file_name();
    file.map_or_else(
        || format!("Local {}", engine_name(data.engine)),
        |name| name.to_string_lossy().into_owned(),
    )
}

fn engine_name(engine: Engine) -> &'static str {
    match engine {
        Engine::Mysql => "MySQL",
        Engine::Mariadb => "MariaDB",
        Engine::Postgres => "PostgreSQL",
        Engine::Sqlite => "SQLite",
        Engine::Redis => "Redis",
    }
}

fn connection_of(item: &Item) -> Result<&DatabaseConnection, VaultError> {
    match &item.data {
        ItemData::Database(data) => Ok(data),
        _ => Err(VaultError::Invalid("This is not a database".to_owned())),
    }
}

fn options(data: &DatabaseConnection) -> Options {
    let mut options = Options::new(match data.engine {
        Engine::Mysql => cipi_dbclient::Engine::Mysql,
        Engine::Mariadb => cipi_dbclient::Engine::Mariadb,
        Engine::Postgres => cipi_dbclient::Engine::Postgres,
        Engine::Sqlite => cipi_dbclient::Engine::Sqlite,
        Engine::Redis => cipi_dbclient::Engine::Redis,
    });
    data.host.trim().clone_into(&mut options.host);
    options.port = match data.port {
        0 => data.engine.default_port().unwrap_or_default(),
        port => port,
    };
    options.username.clone_from(&data.username);
    data.password.expose().clone_into(&mut options.password);
    data.database.trim().clone_into(&mut options.database);
    options.path = expand_home(data.path.trim());
    options.tls = match data.tls {
        TlsMode::Prefer => Tls::Prefer,
        TlsMode::Off => Tls::Off,
        TlsMode::Verify => Tls::Verify,
    };
    options.read_only = data.read_only;
    options
}

impl Session {
    fn new(app: &AppHandle, name: String, data: DatabaseConnection) -> Result<Self, GuiError> {
        let dialer: Arc<dyn Dialer> = Arc::from(tunnel::dialer(app, data.ssh_id.as_ref()));
        let engine = match data.engine {
            Engine::Redis => Kind::Redis(Box::new(RedisClient::new(options(&data), dialer))),
            _ => Kind::Sql(Client::new(options(&data), dialer)?),
        };
        Ok(Self {
            data,
            name,
            engine,
            tables: Mutex::default(),
        })
    }

    fn sql(&self) -> Result<&Client, GuiError> {
        match &self.engine {
            Kind::Sql(client) => Ok(client),
            Kind::Redis(_) => Err(GuiError::daemon("invalid", "Redis does not speak SQL.")),
        }
    }

    fn redis(&self) -> Result<&RedisClient, GuiError> {
        match &self.engine {
            Kind::Redis(client) => Ok(client),
            Kind::Sql(_) => Err(GuiError::daemon("invalid", "This is not a Redis server.")),
        }
    }

    /// Says what went wrong, knowing how this one connects.
    fn told(&self) -> impl Fn(DbError) -> GuiError + '_ {
        |error| explained(&error, self.data.ssh_id.is_some())
    }
}

/// The session of a connection, new when there is none or when its item was
/// edited since. Nothing connects yet.
async fn session(app: &AppHandle, connection: &str) -> Result<Arc<Session>, GuiError> {
    let (app, id) = (app.clone(), connection.to_owned());
    blocking(move || {
        let (name, data) = match local(&id) {
            Some(data) => (local_name(&data), data),
            None => app.state::<Areas>().with_vault(|v| {
                let item = v.data()?.item(&id)?;
                Ok((item.name.clone(), connection_of(item)?.clone()))
            })?,
        };
        let state = databases(&app);
        let mut sessions = held(&state.sessions);
        if let Some(session) = sessions.get(&id) {
            if session.data == data && session.name == name {
                return Ok(Arc::clone(session));
            }
        }
        let session = Arc::new(Session::new(&app, name, data)?);
        sessions.insert(id, Arc::clone(&session));
        Ok(session)
    })
    .await
}

/// What the UI knows about an open connection. Nothing in it is secret.
#[derive(Debug, Serialize)]
pub struct Opened {
    id: Connection,
    name: String,
    engine: Engine,
    environment: Environment,
    read_only: bool,
    through_ssh: bool,
    /// `host:port`, or the file.
    address: String,
    /// The database to start from.
    database: String,
    server: Server,
}

/// Connects, or finds out that the connection still works.
#[tauri::command]
pub async fn db_open(app: AppHandle, connection: Connection) -> Result<Opened, GuiError> {
    let session = session(&app, &connection).await?;
    let server = match &session.engine {
        Kind::Sql(client) => {
            use cipi_dbclient::Connection as _;
            let lane = client.lane(sql::BROWSE, "").await;
            lane.map_err(session.told())?.server().clone()
        }
        Kind::Redis(client) => client.server().await.map_err(session.told())?,
    };
    if local(&connection).is_none() {
        let (app, id) = (app.clone(), connection.clone());
        blocking(move || {
            let touch = |v: &mut cipi_vault::Vault| v.update(|data| data.touch_item(&id, now()));
            app.state::<Areas>().change_vault(&app, touch)
        })
        .await?;
    }
    let data = &session.data;
    Ok(Opened {
        id: connection,
        name: session.name.clone(),
        engine: data.engine,
        environment: data.environment,
        read_only: data.read_only,
        through_ssh: data.ssh_id.is_some(),
        address: match data.engine {
            Engine::Sqlite => data.path.clone(),
            _ => format!("{}:{}", options(data).host, options(data).port),
        },
        database: server.database.clone(),
        server,
    })
}

/// Closes a connection. Exports and imports that use it go on.
#[tauri::command]
pub async fn db_close(app: AppHandle, connection: Connection) -> Result<(), GuiError> {
    held(&databases(&app).sessions).remove(&connection);
    Ok(())
}

/// Tries a connection step by step: the form being edited, or a saved one.
#[tauri::command]
pub async fn db_test(
    app: AppHandle,
    connection: Option<Connection>,
    data: Option<DatabaseConnection>,
) -> Result<Report, GuiError> {
    let data = match (data, connection) {
        (Some(data), _) => data,
        (None, Some(id)) => session(&app, &id).await?.data.clone(),
        (None, None) => return Err(GuiError::daemon("invalid", "There is nothing to test.")),
    };
    let dialer = tunnel::dialer(&app, data.ssh_id.as_ref());
    Ok(cipi_dbclient::test(&options(&data), &*dialer, data.ssh_id.is_some()).await)
}

/// The SSH connection a database is reached through, for the page that shows
/// its host key.
#[tauri::command]
pub async fn db_ssh(app: AppHandle, connection: Connection) -> Result<Option<Id>, GuiError> {
    Ok(session(&app, &connection).await?.data.ssh_id.clone())
}

/// The connection as a URL, without its password.
#[tauri::command]
pub async fn db_link(app: AppHandle, connection: Connection) -> Result<String, GuiError> {
    Ok(options(&session(&app, &connection).await?.data).link(false))
}

/// Copies the connection as a URL with its password, which the webview does
/// not get to see. Returns after how many seconds it leaves the clipboard.
#[tauri::command]
pub async fn db_copy_link(app: AppHandle, connection: Connection) -> Result<Option<u32>, GuiError> {
    let link = options(&session(&app, &connection).await?.data).link(true);
    super::vault::vault_copy_secret(app, link.into()).await
}

/// The queries saved for a connection, and those saved for all.
#[tauri::command]
pub async fn db_queries(
    app: AppHandle,
    connection: Connection,
) -> Result<Vec<SavedQuery>, GuiError> {
    blocking(move || {
        app.state::<Areas>().with_vault(|v| {
            let mut found: Vec<_> = v
                .data()?
                .queries
                .iter()
                .filter(|q| q.connection_id.as_ref().is_none_or(|id| *id == connection))
                .cloned()
                .collect();
            found.sort_by_key(|q| q.name.to_lowercase());
            Ok(found)
        })
    })
    .await
}

/// Saves a query, new when its id is empty.
#[tauri::command]
pub async fn db_save_query(app: AppHandle, query: SavedQuery) -> Result<Id, GuiError> {
    blocking(move || {
        app.state::<Areas>().change_vault(&app, |v| {
            v.update(|data| {
                if let Some(id) = &query.connection_id {
                    data.item(id)?;
                }
                data.save_query(query, now())
            })
        })
    })
    .await
}

/// Deletes a saved query.
#[tauri::command]
pub async fn db_delete_query(app: AppHandle, id: Id) -> Result<(), GuiError> {
    blocking(move || {
        app.state::<Areas>().change_vault(&app, |v| {
            v.update(|data| {
                data.queries.retain(|q| q.id != id);
                Ok(())
            })
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_local_service_is_known_by_its_engine_and_port() {
        let mysql = local("local:mysql:3306");
        assert!(mysql.is_some_and(|c| c.username == "root" && c.port == 3306));
        let postgres = local("local:postgres:5432");
        assert!(postgres.is_some_and(|c| c.username == "postgres"));
        let of_a_site = local("local:mysql:3307:shop");
        assert!(of_a_site.is_some_and(|c| c.port == 3307));
        for id in [
            "9f8e",
            "local:oracle:1",
            "local:mysql:",
            "local:mysql:x",
            "local:sqlite:shop.sqlite",
        ] {
            assert!(local(id).is_none(), "{id}");
        }
    }

    #[test]
    fn a_file_of_this_computer_is_known_by_its_path() {
        let here = std::env::temp_dir().join("a:b.sqlite");
        let Some(file) = local(&format!("local:sqlite:{}", here.display())) else {
            unreachable!("an SQLite file is opened by its path")
        };
        assert!(matches!(file.engine, Engine::Sqlite));
        assert_eq!(file.path, here.to_string_lossy());
        assert_eq!(local_name(&file), "a:b.sqlite");
    }

    #[test]
    fn advice_starts_a_new_sentence() {
        for (message, joined) in [
            ("No such host", "No such host. Open "),
            ("No such host.", "No such host. Open "),
            ("Is that the port?", "Is that the port? Open "),
        ] {
            let error = DbError::Connect {
                stage: cipi_dbclient::Stage::Find,
                message: message.to_owned(),
                code: String::new(),
            };
            let told = explained(&error, true).message;
            assert!(told.starts_with(joined), "{told}");
        }
    }

    #[test]
    fn a_host_key_to_check_is_told_apart() {
        let stopped = |code: &str| DbError::Connect {
            stage: cipi_dbclient::Stage::Find,
            message: "The server showed a key nobody has seen before.".to_owned(),
            code: code.to_owned(),
        };
        let error = explained(&stopped("host_key_unknown"), true);
        assert_eq!(error.code, "host_key_unknown");
        assert!(error.message.ends_with("seen before."), "{}", error.message);
        assert_eq!(explained(&stopped("auth_failed"), true).code, "connect");
    }

    #[test]
    fn an_empty_port_is_the_usual_one() {
        let data = DatabaseConnection {
            engine: Engine::Postgres,
            host: " db.example.com ".to_owned(),
            password: "hunter2".into(),
            ..DatabaseConnection::default()
        };
        let options = options(&data);
        assert_eq!(
            (options.host.as_str(), options.port),
            ("db.example.com", 5432)
        );
        assert_eq!(options.password.as_str(), "hunter2");
        assert!(!format!("{options:?}").contains("hunter2"));
    }
}
