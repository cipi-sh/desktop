//! Exports, imports and copies, on real servers.
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::too_many_lines
)]

mod common;

use std::io::Read;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use cipi_dbclient::browse::{all_rows, page, Query};
use cipi_dbclient::schema::{objects, table};
use cipi_dbclient::transfer::{
    copy, dump, export, inspect, load, load_csv, preview_csv, CsvOptions, DumpOptions, Format,
    LoadOptions, NullText, Reporter, TableName,
};
use cipi_dbclient::{execute, fetch, Client, DbError, Engine, Row};
use common::{fresh, shop, SQL};

fn file(engine: Engine, name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("{engine:?}-{name}"))
}

fn schema(engine: Engine, own: &str) -> &str {
    if engine == Engine::Postgres {
        own
    } else {
        ""
    }
}

fn whole() -> DumpOptions {
    DumpOptions {
        tables: vec![],
        structure: true,
        data: true,
        drop: true,
        ..DumpOptions::default()
    }
}

const AS_IS: LoadOptions = LoadOptions {
    transaction: false,
    keep_going: false,
    stay: true,
};

/// Everything there is to compare about a database.
async fn everything(client: &Client, engine: Engine) -> (Vec<String>, Vec<Vec<Row>>) {
    let d = client.dialect();
    let mut lane = client.lane("compare", "").await.unwrap();
    let found = objects(&mut lane, d).await.unwrap();
    let mut about = Vec::new();
    for entry in &found.tables {
        let mut described = table(&mut lane, d, &entry.schema, &entry.name)
            .await
            .unwrap();
        described.checks.sort();
        about.push(format!("{described:?}"));
    }
    about.push(format!(
        "{:?} {:?} {:?}",
        found.schemas, found.routines, found.triggers
    ));
    let mut rows = Vec::new();
    for name in ["customers", "orders", "log", "paid"] {
        let name = if name == "log" {
            d.table(schema(engine, "audit"), "log")
        } else {
            name.to_owned()
        };
        rows.push(
            fetch(&mut lane, &format!("SELECT * FROM {name} ORDER BY 1"), &[])
                .await
                .unwrap(),
        );
    }
    (about, rows)
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_dump_makes_the_same_database_again() {
    for engine in SQL {
        let (client, _) = shop(engine, "dump").await;
        let before = everything(&client, engine).await;
        for name in ["dump.sql", "dump.sql.gz"] {
            let path = file(engine, name);
            let heard = Arc::new(Mutex::new(Vec::new()));
            let copy_of = Arc::clone(&heard);
            let mut reporter = Reporter::new(move |p| copy_of.lock().unwrap().push(p));
            let mut lane = client.lane("job", "").await.unwrap();
            let rows = dump(&mut lane, client.dialect(), &whole(), &path, &mut reporter)
                .await
                .unwrap();
            assert_eq!((rows.rows, rows.masked), (8, 0), "{engine:?}");
            assert!(heard.lock().unwrap().iter().any(|p| p.item == "orders"));

            let (other, _) = fresh(engine, "dump_again").await;
            // Twice: the second time there is something to drop.
            for _ in 0..2 {
                let mut lane = other.lane("job", "").await.unwrap();
                let loaded = load(
                    &mut lane,
                    other.dialect(),
                    &path,
                    AS_IS,
                    &mut Reporter::silent(),
                )
                .await
                .unwrap_or_else(|e| {
                    panic!(
                        "{engine:?}: {e}\n{}",
                        std::fs::read_to_string(file(engine, "dump.sql")).unwrap()
                    )
                });
                assert!(loaded.statements > 10 && loaded.failed == 0);
                drop(lane);
                other.close("job").await;
            }
            let after = everything(&other, engine).await;
            assert_eq!(after.1, before.1, "{engine:?}: the rows");
            for (a, b) in after.0.iter().zip(&before.0) {
                assert_eq!(a, b, "{engine:?}");
            }
            // Numbering goes on where it was.
            let mut lane = other.lane("t", "").await.unwrap();
            execute(
                &mut lane,
                "INSERT INTO customers (email) VALUES ('new@example.com')",
                &[],
            )
            .await
            .unwrap();
            let id = fetch(&mut lane, "SELECT max(id) FROM customers", &[])
                .await
                .unwrap();
            assert_eq!(id[0][0].to_text().unwrap(), "3", "{engine:?}");
        }
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn some_tables_can_be_picked_and_copied() {
    for engine in SQL {
        let (client, _) = shop(engine, "pick").await;
        let (other, _) = fresh(engine, "pick_copy").await;
        let options = DumpOptions {
            tables: vec![TableName {
                schema: schema(engine, "public").into(),
                name: "customers".into(),
            }],
            ..whole()
        };
        let mut from = client.lane("job", "").await.unwrap();
        let mut to = other.lane("job", "").await.unwrap();
        let rows = copy(
            &mut from,
            &mut to,
            client.dialect(),
            &options,
            &mut Reporter::silent(),
        )
        .await
        .unwrap();
        assert_eq!(rows.rows, 2, "{engine:?}");
        drop(to);
        let mut lane = other.lane("t", "").await.unwrap();
        let found = objects(&mut lane, other.dialect()).await.unwrap();
        assert_eq!(found.tables.len(), 1, "{engine:?}");
        assert_eq!(
            fetch(&mut lane, "SELECT name FROM customers ORDER BY id", &[])
                .await
                .unwrap()[1][0],
            "Béa; 'the' \"b\\\"".into(),
            "{engine:?}"
        );
        // The whole of it, over what is there.
        let mut to = other.lane("job2", "").await.unwrap();
        copy(
            &mut from,
            &mut to,
            client.dialect(),
            &whole(),
            &mut Reporter::silent(),
        )
        .await
        .unwrap_or_else(|e| panic!("{engine:?}: {e:?}"));
        drop((from, to));
        assert_eq!(
            everything(&other, engine).await.1,
            everything(&client, engine).await.1,
            "{engine:?}"
        );
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn an_import_stops_at_the_line_that_fails() {
    for engine in SQL {
        let (client, _) = fresh(engine, "stops").await;
        let d = client.dialect();
        let path = file(engine, "bad.sql");
        std::fs::write(&path, "CREATE TABLE a (id INT);\nINSERT INTO a\n  VALUES (1);\n\n-- why\nINSERT INTO nope VALUES (2);\nINSERT INTO a VALUES (3);\n").unwrap();
        let mut lane = client.lane("t", "").await.unwrap();
        let options = LoadOptions {
            transaction: true,
            ..AS_IS
        };
        let error = load(&mut lane, d, &path, options, &mut Reporter::silent())
            .await
            .unwrap_err();
        let DbError::Import {
            line, statement, ..
        } = &error
        else {
            panic!("{error:?}")
        };
        assert_eq!(
            (*line, statement.as_str()),
            (6, "INSERT INTO nope VALUES (2)"),
            "{engine:?}"
        );
        let left = fetch(&mut lane, "SELECT * FROM a", &[]).await;
        if matches!(engine, Engine::Mysql | Engine::Mariadb) {
            assert_eq!(left.unwrap().len(), 1, "{engine:?} keeps what ran");
            execute(&mut lane, "DROP TABLE a", &[]).await.unwrap();
        } else {
            assert!(left.is_err(), "{engine:?} takes it all back");
        }
        let options = LoadOptions {
            keep_going: true,
            ..AS_IS
        };
        let loaded = load(&mut lane, d, &path, options, &mut Reporter::silent())
            .await
            .unwrap();
        assert_eq!(
            (loaded.statements, loaded.failed, loaded.problems[0].line),
            (3, 1, 6),
            "{engine:?}"
        );
        assert_eq!(
            fetch(&mut lane, "SELECT * FROM a", &[])
                .await
                .unwrap()
                .len(),
            2
        );
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn what_other_tools_write_is_read() {
    for engine in [Engine::Mysql, Engine::Mariadb, Engine::Postgres] {
        let (client, database) = shop(engine, "other_tool").await;
        let before = everything(&client, engine).await;
        let path = file(engine, "other_tool.sql");
        let options = client.options();
        let port = options.port.to_string();
        let mut tool = std::process::Command::new(match engine {
            Engine::Mysql => "mysqldump",
            Engine::Mariadb => "mariadb-dump",
            _ => "pg_dump",
        });
        if engine == Engine::Postgres {
            tool.env("PGPASSWORD", options.password.as_str())
                .args([
                    "-h",
                    &options.host,
                    "-p",
                    &port,
                    "-U",
                    &options.username,
                    "--create",
                ])
                .args(["-f", path.to_str().unwrap(), &database]);
        } else {
            tool.args([
                "--no-defaults",
                "-h",
                &options.host,
                "-P",
                &port,
                "-u",
                &options.username,
            ])
            .args([
                "--routines",
                "--triggers",
                "-r",
                path.to_str().unwrap(),
                "--databases",
                &database,
            ]);
        }
        if !tool.status().is_ok_and(|s| s.success()) {
            println!("{engine:?}: its dump tool is not here, or too old: skipped");
            continue;
        }
        let seen = inspect(client.dialect(), &path).await.unwrap();
        assert_eq!(
            seen.database.as_deref(),
            Some(database.as_str()),
            "{engine:?}"
        );
        let (other, _) = fresh(engine, "other_tool_again").await;
        let mut lane = other.lane("job", "").await.unwrap();
        let options = LoadOptions {
            transaction: true,
            ..AS_IS
        };
        let loaded = load(
            &mut lane,
            other.dialect(),
            &path,
            options,
            &mut Reporter::silent(),
        )
        .await
        .unwrap_or_else(|e| panic!("{engine:?}: {e:?}"));
        assert!(!loaded.skipped.is_empty());
        drop(lane);
        other.close("job").await;
        assert_eq!(everything(&other, engine).await, before, "{engine:?}");
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn csv_goes_out_and_comes_back() {
    for engine in SQL {
        let (client, _) = shop(engine, "csv").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let orders = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        let all = Query {
            limit: 100,
            ..Query::default()
        };
        let before = page(&mut lane, d, &orders, &all).await.unwrap();
        let path = file(engine, "orders.csv");
        let format = Format::Csv {
            delimiter: ';',
            header: true,
            null: NullText::Backslash,
            excel_safe: false,
        };
        let (sql, params) = all_rows(d, &orders, &all).unwrap().bound(d);
        let rows = export(
            &mut lane,
            d,
            &sql,
            &params,
            &format,
            &path,
            &mut Reporter::silent(),
        )
        .await
        .unwrap();
        assert_eq!(rows, 3, "{engine:?}");
        let preview = preview_csv(&path, None).await.unwrap();
        assert_eq!(
            (preview.delimiter, preview.rows.len()),
            (';', 4),
            "{engine:?}"
        );
        let columns = preview.rows[0]
            .iter()
            .cloned()
            .enumerate()
            .filter(|(_, name)| name != "net")
            .collect();
        let options = CsvOptions {
            delimiter: ';',
            header: true,
            null: NullText::Backslash,
            columns,
            replace: true,
        };
        execute(
            &mut lane,
            match engine {
                Engine::Postgres => "ALTER TABLE orders DISABLE TRIGGER USER",
                _ => "DROP TRIGGER orders_note",
            },
            &[],
        )
        .await
        .unwrap();
        let loaded = load_csv(
            &mut lane,
            d,
            &orders,
            &path,
            &options,
            &mut Reporter::silent(),
        )
        .await
        .unwrap();
        assert_eq!(loaded, 3);
        assert_eq!(
            page(&mut lane, d, &orders, &all).await.unwrap().rows,
            before.rows,
            "{engine:?}"
        );

        std::fs::write(&path, "id;customer_id;total\n10;1;5\n11;1;-3\n12;1;4\n").unwrap();
        let columns = [(0, "id"), (1, "customer_id"), (2, "total")]
            .map(|(i, n)| (i, n.to_owned()))
            .to_vec();
        let options = CsvOptions {
            columns,
            replace: false,
            ..options
        };
        let error = load_csv(
            &mut lane,
            d,
            &orders,
            &path,
            &options,
            &mut Reporter::silent(),
        )
        .await
        .unwrap_err();
        assert!(
            matches!(error, DbError::Import { line: 3, .. }),
            "{engine:?}: {error:?}"
        );
        assert_eq!(
            page(&mut lane, d, &orders, &all).await.unwrap().rows.len(),
            3,
            "{engine:?}: none was added"
        );
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_million_rows_stream_and_stop() {
    for engine in SQL {
        let (client, _) = fresh(engine, "million").await;
        let client = Arc::new(client);
        let mut lane = client.lane("job", "").await.unwrap();
        execute(
            &mut lane,
            "CREATE TABLE n (i INT PRIMARY KEY, t VARCHAR(100))",
            &[],
        )
        .await
        .unwrap();
        let many = match engine {
            Engine::Postgres => "INSERT INTO n SELECT i, repeat('x', 90) FROM generate_series(1, 300000) i".to_owned(),
            Engine::Sqlite => "INSERT INTO n WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 300000) SELECT i, printf('%090d', i) FROM s".to_owned(),
            _ => {
                let digits = "(SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)";
                format!("INSERT INTO n SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 + f.d * 10000 + g.d * 100000, REPEAT('x', 90) FROM {digits} a, {digits} b, {digits} c, {digits} e, {digits} f, {digits} g WHERE g.d < 3")
            }
        };
        execute(&mut lane, &many, &[]).await.unwrap();
        let path = file(engine, "million.sql.gz");
        let rows = dump(
            &mut lane,
            client.dialect(),
            &whole(),
            &path,
            &mut Reporter::silent(),
        )
        .await
        .unwrap();
        assert_eq!(rows.rows, 300_000, "{engine:?}");
        let mut text = String::new();
        flate2::read::GzDecoder::new(std::fs::File::open(&path).unwrap())
            .read_to_string(&mut text)
            .unwrap();
        assert!(text.len() > 25_000_000);
        std::fs::remove_file(&path).unwrap();

        // Stopped half way, nothing is left.
        let stop = Arc::clone(&client);
        let told = Mutex::new(false);
        let handle = tokio::runtime::Handle::current();
        let mut reporter = Reporter::new(move |p| {
            if p.done > 1000 && !std::mem::replace(&mut *told.lock().unwrap(), true) {
                let stop = Arc::clone(&stop);
                handle.spawn(async move { stop.cancel("job").await });
            }
        });
        let result = dump(&mut lane, client.dialect(), &whole(), &path, &mut reporter).await;
        assert!(
            matches!(result, Err(DbError::Cancelled)),
            "{engine:?}: {result:?}"
        );
        assert!(!path.exists());
    }
}
