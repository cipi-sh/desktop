//! A database goes out without the people in it, from the suggestions to what
//! arrives at the other end.
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::too_many_lines
)]

mod common;

use std::path::PathBuf;

use cipi_dbclient::transfer::{
    copy, dump, load, suggest, DumpOptions, LoadOptions, Mask, MaskRule, Reporter, TableName,
};
use cipi_dbclient::{execute, fetch, Client, Engine};
use common::fresh;

/// What must not be found anywhere at the other end.
const PEOPLE: [&str; 16] = [
    "Ermenegilda",
    "ermenegilda@zanzibar.example",
    "Pantaleone",
    "Quaquaraqua",
    "333 7654321",
    "1971-11-23",
    "93.184.216.77",
    "2606:2800:21f::7",
    "zq9SecretHash",
    "zq9RememberMe",
    "zq9SessionData",
    "Vicolo Stretto",
    "ZNZPTL71S63H501X",
    "the blue door",
    "0b0ed9d4-7e0c-4d5c-9df5-7d7f0f6c9a11",
    "Zanzibar Imports",
];

fn sql(engine: Engine) -> String {
    let id = match engine {
        Engine::Postgres => "bigserial PRIMARY KEY",
        Engine::Sqlite => "INTEGER PRIMARY KEY",
        _ => "BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY",
    };
    let user = if engine == Engine::Postgres {
        "bigint"
    } else {
        "BIGINT UNSIGNED"
    };
    let (citext, inet, uuid, json) = if engine == Engine::Postgres {
        ("citext", "inet", "uuid", "jsonb")
    } else {
        ("VARCHAR(190)", "VARCHAR(45)", "CHAR(36)", "JSON")
    };
    let mut all = format!(
        "CREATE TABLE users (id {id}, name VARCHAR(60) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE,
           email_verified_at TIMESTAMP NULL, password VARCHAR(255) NOT NULL, remember_token VARCHAR(100),
           phone VARCHAR(20), birthday DATE, api_token {uuid}, fiscal_code CHAR(16), preferences {json},
           mobile BIGINT);
         CREATE TABLE orders (id {id}, user_id {user} NOT NULL REFERENCES users (id), email {citext},
           ip_address {inet}, billing_address {json}, street VARCHAR(40), note TEXT, total DECIMAL(8,2));
         CREATE TABLE products (id {id}, name VARCHAR(80) NOT NULL);
         CREATE TABLE usermeta (id {id}, user_id {user}, meta_key VARCHAR(190), meta_value TEXT);
         CREATE TABLE sessions (id VARCHAR(40) PRIMARY KEY, ip_address VARCHAR(45), payload TEXT, last_activity INT);
         CREATE TABLE companies (id {id}, name VARCHAR(80) NOT NULL);
         INSERT INTO users (id, name, email, email_verified_at, password, remember_token, phone, birthday, api_token, fiscal_code, preferences, mobile) VALUES
           (1, 'Ermenegilda Quaquaraqua', 'ermenegilda@zanzibar.example', '2024-01-02 03:04:05', 'zq9SecretHash', 'zq9RememberMe', '+39 333 7654321', '1971-11-23', '0b0ed9d4-7e0c-4d5c-9df5-7d7f0f6c9a11', 'ZNZPTL71S63H501X', '{{\"dark\": true}}', 393337654321),
           (2, 'Pantaleone', 'PANTALEONE@zanzibar.example', NULL, 'zq9SecretHash', NULL, '', NULL, NULL, NULL, NULL, NULL);
         INSERT INTO orders (id, user_id, email, ip_address, billing_address, street, note, total) VALUES
           (1, 1, 'ermenegilda@zanzibar.example', '93.184.216.77', '{{\"street\": \"Vicolo Stretto 3\"}}', 'Vicolo Stretto 3', 'Ring at the blue door', 12.50),
           (2, 1, 'ermenegilda@zanzibar.example', '2606:2800:21f::7', NULL, NULL, NULL, 3);
         INSERT INTO products (id, name) VALUES (1, 'Blue door paint');
         INSERT INTO usermeta (id, user_id, meta_key, meta_value) VALUES
           (1, 1, 'billing_first_name', 'Ermenegilda'), (2, 1, 'locale', 'it_IT'), (3, 1, 'billing_company', 'Zanzibar Imports');
         INSERT INTO sessions VALUES ('zq9', '93.184.216.77', 'zq9SessionData', 1);
         INSERT INTO companies (id, name) VALUES (1, 'Zanzibar Imports');"
    );
    if engine == Engine::Postgres {
        all = format!(
            "CREATE EXTENSION citext; {all}
             CREATE TABLE visits (at date NOT NULL, ip_address inet, full_name text) PARTITION BY RANGE (at);
             CREATE TABLE visits_old PARTITION OF visits FOR VALUES FROM ('2000-01-01') TO ('2020-01-01');
             CREATE TABLE visits_new PARTITION OF visits DEFAULT;
             INSERT INTO visits VALUES ('2010-01-01', '93.184.216.77', 'Pantaleone'), ('2023-01-01', NULL, 'Ermenegilda');"
        );
    }
    all
}

async fn filled(engine: Engine, name: &str) -> Client {
    let (client, _) = fresh(engine, name).await;
    let mut lane = client.lane("fixture", "").await.unwrap();
    for statement in cipi_dbclient::split(client.dialect(), &sql(engine)) {
        let sql = String::from_utf8(statement.sql).unwrap();
        execute(&mut lane, &sql, &[])
            .await
            .unwrap_or_else(|e| panic!("{engine:?}: {sql}: {e}"));
    }
    drop(lane);
    client
}

fn file(engine: Engine, name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("{engine:?}-{name}"))
}

fn found(text: &str) -> Vec<&'static str> {
    let is_in = |person: &&str| text.to_lowercase().contains(&person.to_lowercase());
    PEOPLE.into_iter().filter(is_in).collect()
}

/// All there is in a database, as the SQL that makes it.
async fn written(client: &Client, path: &PathBuf, options: &DumpOptions) -> String {
    let mut lane = client.lane("job", "").await.unwrap();
    let silent = &mut Reporter::silent();
    dump(&mut lane, client.dialect(), options, path, silent)
        .await
        .unwrap();
    std::fs::read_to_string(path).unwrap()
}

fn whole() -> DumpOptions {
    DumpOptions {
        structure: true,
        data: true,
        drop: true,
        ..DumpOptions::default()
    }
}

/// Follows the suggestions, as the app does, and adds what only a person knows.
async fn without_people(client: &Client, engine: Engine) -> DumpOptions {
    let mut lane = client.lane("look", "").await.unwrap();
    let suggested = suggest(&mut lane, client.dialect()).await.unwrap();
    assert_eq!(suggested.blocked, [], "{engine:?}");
    let skip: Vec<&str> = suggested.skip.iter().map(|s| s.table.as_str()).collect();
    assert_eq!(skip, ["sessions"], "{engine:?}");
    let tables: Vec<&str> = suggested.tables.iter().map(|t| t.name.as_str()).collect();
    assert!(tables.contains(&"products") && !tables.contains(&"visits_old"));
    let mut masks: Vec<MaskRule> = suggested.suggestions.into_iter().map(|s| s.rule).collect();
    assert!(!masks.iter().any(|m| m.table == "products"), "{masks:?}");
    masks.retain(|m| m.table != "companies");
    masks.push(MaskRule {
        schema: None,
        table: "companies".into(),
        column: "name".into(),
        mask: Mask::Company,
        where_column: None,
        in_values: vec![],
    });
    DumpOptions {
        masks,
        skip_data: vec![TableName {
            schema: String::new(),
            name: "sessions".into(),
        }],
        ..whole()
    }
}

async fn is_what_was_promised(client: &Client, engine: Engine) {
    let mut lane = client.lane("check", "").await.unwrap();
    let mut ask = async |sql: &str| -> Vec<Vec<Option<String>>> {
        let rows = fetch(&mut lane, sql, &[]).await;
        let rows = rows.unwrap_or_else(|e| panic!("{engine:?}: {sql}: {e}"));
        rows.iter()
            .map(|row| row.iter().map(cipi_dbclient::Value::to_text).collect())
            .collect()
    };
    let some = |text: &str| Some(text.to_owned());
    // An order is still found by its customer's address.
    let joined = ask("SELECT count(*) FROM orders o JOIN users u ON u.id = o.user_id AND u.email = CAST(o.email AS CHAR(190))").await;
    assert_eq!(joined, [[some("2")]], "{engine:?}");
    let users = ask("SELECT email, password, remember_token, phone, birthday, mobile, api_token FROM users ORDER BY id").await;
    for user in &users {
        assert!(user[0].as_ref().unwrap().ends_with("@example.test"));
        assert!(user[1].as_ref().unwrap().starts_with("$2y$10$92IX"));
        assert_eq!((&user[2], &user[5]), (&None, &None));
    }
    assert!(users[0][3].as_ref().unwrap().starts_with("+999"));
    assert!(users[0][4].as_ref().unwrap().starts_with("1971-"));
    assert_eq!(users[0][6].as_ref().unwrap().len(), 36);
    assert_eq!((&users[1][3], &users[1][4]), (&some(""), &None));
    // What is about nobody is as it was.
    let kept = ask("SELECT name FROM products").await;
    assert_eq!(kept, [[some("Blue door paint")]]);
    let kept = ask("SELECT meta_value FROM usermeta WHERE meta_key = 'locale'").await;
    assert_eq!(kept, [[some("it_IT")]]);
    let kept = ask("SELECT total FROM orders ORDER BY id").await;
    assert!(kept[0][0].as_ref().unwrap().starts_with("12.5"));
    assert_eq!(ask("SELECT count(*) FROM sessions").await, [[some("0")]]);
    if engine == Engine::Postgres {
        let visits = ask("SELECT at, host(ip_address) LIKE '10.%' FROM visits ORDER BY at").await;
        assert_eq!(
            visits,
            [
                [some("2010-01-01"), some("true")],
                [some("2023-01-01"), None]
            ]
        );
    }
}

async fn nobody_gets_through(engine: Engine) {
    let client = filled(engine, "people").await;
    let plain = written(&client, &file(engine, "people.sql"), &whole()).await;
    assert_eq!(found(&plain), PEOPLE, "{engine:?}: they are all there");

    let options = without_people(&client, engine).await;
    let path = file(engine, "nobody.sql");
    let text = written(&client, &path, &options).await;
    assert_eq!(found(&text), Vec::<&str>::new(), "{engine:?}\n{text}");
    let (other, _) = fresh(engine, "people_loaded").await;
    let mut lane = other.lane("job", "").await.unwrap();
    let as_is = LoadOptions {
        transaction: false,
        keep_going: false,
        stay: true,
    };
    let silent = &mut Reporter::silent();
    load(&mut lane, other.dialect(), &path, as_is, silent)
        .await
        .unwrap_or_else(|e| panic!("{engine:?}: {e:?}\n{text}"));
    drop(lane);
    is_what_was_promised(&other, engine).await;

    let (other, _) = fresh(engine, "people_copied").await;
    let mut from = client.lane("job", "").await.unwrap();
    let mut to = other.lane("job", "").await.unwrap();
    let silent = &mut Reporter::silent();
    let done = copy(&mut from, &mut to, client.dialect(), &options, silent)
        .await
        .unwrap_or_else(|e| panic!("{engine:?}: {e:?}"));
    drop((from, to));
    println!("{engine:?}: {done:?}");
    assert!(done.masked > 20 && done.notes.is_empty(), "{done:?}");
    is_what_was_promised(&other, engine).await;
    let arrived = written(&other, &file(engine, "arrived.sql"), &whole()).await;
    assert_eq!(found(&arrived), Vec::<&str>::new(), "{engine:?}");
    // And the one they came from is as it was.
    let after = written(&client, &file(engine, "people.sql"), &whole()).await;
    assert!(after == plain, "{engine:?}");
}

/// A rule that cannot be followed stops everything before it starts.
async fn a_wrong_rule_writes_nothing(engine: Engine) {
    let client = filled(engine, "people_wrong").await;
    let (other, _) = fresh(engine, "people_nothing").await;
    let rule = |table: &str, column: &str| MaskRule {
        schema: None,
        table: table.into(),
        column: column.into(),
        mask: Mask::Email,
        where_column: None,
        in_values: vec![],
    };
    let with = |masks: Vec<MaskRule>, skip: &str| DumpOptions {
        masks,
        skip_data: if skip.is_empty() {
            vec![]
        } else {
            vec![TableName {
                schema: String::new(),
                name: skip.into(),
            }]
        },
        ..whole()
    };
    for (options, said) in [
        (with(vec![rule("user", "email")], ""), "no table user"),
        (with(vec![rule("users", "e-mail")], ""), "no column e-mail"),
        (with(vec![rule("users", "id")], ""), "users.id tells"),
        (with(vec![], "session"), "no table session"),
    ] {
        let path = file(engine, "wrong.sql");
        let mut from = client.lane("job", "").await.unwrap();
        let silent = &mut Reporter::silent();
        let error = dump(&mut from, client.dialect(), &options, &path, silent)
            .await
            .unwrap_err();
        assert!(error.to_string().contains(said), "{engine:?}: {error}");
        assert!(!path.exists());
        let mut to = other.lane("job", "").await.unwrap();
        let silent = &mut Reporter::silent();
        assert!(copy(&mut from, &mut to, client.dialect(), &options, silent)
            .await
            .is_err());
        drop(to);
        let mut lane = other.lane("job", "").await.unwrap();
        let left = cipi_dbclient::schema::objects(&mut lane, other.dialect());
        assert!(left.await.unwrap().tables.is_empty(), "{engine:?}");
    }
}

#[tokio::test]
async fn nobody_gets_through_in_a_file() {
    nobody_gets_through(Engine::Sqlite).await;
    a_wrong_rule_writes_nothing(Engine::Sqlite).await;
}

#[tokio::test]
#[ignore = "needs servers"]
async fn nobody_gets_through_on_servers() {
    let engines = [
        (Engine::Mysql, "CIPI_TEST_MYSQL"),
        (Engine::Mariadb, "CIPI_TEST_MARIADB"),
        (Engine::Postgres, "CIPI_TEST_POSTGRES"),
    ];
    for (engine, variable) in engines {
        if std::env::var_os(variable).is_none() {
            println!("{engine:?}: {variable} is not set: skipped");
            continue;
        }
        nobody_gets_through(engine).await;
        a_wrong_rule_writes_nothing(engine).await;
    }
}
