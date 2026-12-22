//! Servers to test against, from the environment. The tests that need them are
//! ignored by default:
//!
//! ```sh
//! CIPI_TEST_MYSQL=root@127.0.0.1:3306 CIPI_TEST_MARIADB=… \
//! CIPI_TEST_POSTGRES=postgres:secret@localhost:5432 CIPI_TEST_REDIS=:secret@127.0.0.1:6379 \
//!   cargo test -p cipi-dbclient -- --ignored
//! ```
//!
//! They create databases called `cipi_test_…` and drop them.
#![allow(dead_code)]

use std::sync::Arc;

use cipi_dbclient::{execute, Client, Direct, Engine, Options};

pub fn options(engine: Engine) -> Options {
    let name = match engine {
        Engine::Mysql => "CIPI_TEST_MYSQL",
        Engine::Mariadb => "CIPI_TEST_MARIADB",
        Engine::Postgres => "CIPI_TEST_POSTGRES",
        Engine::Redis => "CIPI_TEST_REDIS",
        Engine::Sqlite => unreachable!("SQLite needs no server"),
    };
    let url = std::env::var(name).unwrap_or_else(|_| panic!("set {name}"));
    let (login, address) = url.rsplit_once('@').unwrap_or(("", &url));
    let (user, password) = login.split_once(':').unwrap_or((login, ""));
    let (host, port) = address.rsplit_once(':').unwrap();
    let mut options = Options::new(engine);
    options.host = host.to_owned();
    options.port = port.parse().unwrap();
    options.username = user.to_owned();
    options.password = password.to_owned().into();
    options
}

/// A client on a new, empty database of its own.
pub async fn fresh(engine: Engine, name: &str) -> (Client, String) {
    if engine == Engine::Sqlite {
        let path = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("{name}.sqlite"));
        std::fs::File::create(&path).unwrap();
        let mut options = Options::new(engine);
        options.path = path;
        return (
            Client::new(options, Arc::new(Direct)).unwrap(),
            "main".into(),
        );
    }
    let mut options = options(engine);
    let database = format!("cipi_test_{name}");
    let admin = Client::new(options.clone(), Arc::new(Direct)).unwrap();
    let mut lane = admin.lane("admin", "").await.unwrap();
    for sql in ["DROP DATABASE IF EXISTS", "CREATE DATABASE"] {
        execute(&mut lane, &format!("{sql} {database}"), &[])
            .await
            .unwrap();
    }
    options.database.clone_from(&database);
    (Client::new(options, Arc::new(Direct)).unwrap(), database)
}

pub const SQL: [Engine; 4] = [
    Engine::Mysql,
    Engine::Mariadb,
    Engine::Postgres,
    Engine::Sqlite,
];
