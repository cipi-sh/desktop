//! Connecting, values, cancelling and limits, on real servers.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::too_many_lines
)]

mod common;

use std::sync::Arc;
use std::time::{Duration, Instant};

use cipi_dbclient::{
    execute, fetch, test, Client, Collect, Connection, DbError, Dialer, Direct, Engine, Options,
    Stage, Tls, Transaction, Value,
};
use common::{fresh, options, SQL};

fn text(value: &str) -> Value {
    value.into()
}

async fn values(engine: Engine, name: &str, table: &str, insert: &str, select: &str) -> Vec<Value> {
    let (client, _) = fresh(engine, name).await;
    let mut lane = client.lane("t", "").await.unwrap();
    execute(&mut lane, table, &[]).await.unwrap();
    execute(&mut lane, insert, &[]).await.unwrap();
    let plain = fetch(&mut lane, select, &[]).await.unwrap().remove(0);
    let mark = client.dialect().placeholder(1);
    let bound = format!("{select} WHERE 1 = {mark}");
    let one = if engine == Engine::Sqlite {
        Value::Int(1)
    } else {
        text("1")
    };
    let same = fetch(&mut lane, &bound, &[one]).await.unwrap().remove(0);
    assert_eq!(plain, same, "{engine:?}: with and without parameters");
    plain
}

#[tokio::test]
#[ignore = "needs servers"]
async fn mysql_values_come_out_as_they_are() {
    for engine in [Engine::Mysql, Engine::Mariadb] {
        let row = values(
            engine,
            "values",
            "CREATE TABLE v (a BIGINT UNSIGNED, b DECIMAL(40,20), c DATETIME(6), d DATE, e TIME(3), \
             f VARBINARY(4), g JSON, h VARCHAR(9), i VARCHAR(9), j BIT(9), k DOUBLE, l YEAR, \
             m DATE, n FLOAT, o ENUM('a','b'), p TINYINT(1), q TIMESTAMP(6) NULL, r CHAR(4) CHARACTER SET latin1)",
            "INSERT INTO v VALUES (18446744073709551615, 12345678901234567890.12345678901234567890, \
             '2024-02-29 23:59:59.123456', '1000-01-01', '-838:59:58.500', 0x00FF10, '{\"a\": 1.10}', \
             '', NULL, b'100000001', 0.1, 1999, '2024-12-31', 1.5, 'b', 1, '2024-01-01 00:00:00.5', 'é')",
            "SELECT * FROM v",
        )
        .await;
        let expected = [
            text("18446744073709551615"),
            text("12345678901234567890.12345678901234567890"),
            text("2024-02-29 23:59:59.123456"),
            text("1000-01-01"),
            text("-838:59:58.500"),
            Value::Bytes(vec![0, 0xff, 0x10]),
            text(if engine == Engine::Mysql {
                "{\"a\": 1.1}"
            } else {
                "{\"a\": 1.10}"
            }),
            text(""),
            Value::Null,
        ];
        assert_eq!(row[..9], expected, "{engine:?}");
        assert_eq!(
            row[10..],
            [
                text("0.1"),
                text("1999"),
                text("2024-12-31"),
                text("1.5"),
                text("b"),
                text("1"),
                text("2024-01-01 00:00:00.500000"),
                text("é"),
            ],
            "{engine:?}"
        );
        assert_eq!(row[9], Value::Bytes(vec![1, 1]), "{engine:?}: bits");
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn postgres_values_come_out_as_they_are() {
    let row = values(
        Engine::Postgres,
        "values",
        "CREATE TABLE v (a bigint, b numeric, c timestamptz, d date, e interval, f bytea, g json, \
         h jsonb, i text, j text, k double precision, l int[], m uuid, n bool, o inet, p numeric, q bit(3), r date)",
        "INSERT INTO v VALUES (-9223372036854775808, 0.10000000000000000000000000001, \
         '2024-02-29 23:59:59.123456+00', '0044-03-15 BC', '1 year 2 days 03:04:05', '\\x00ff', \
         '{\"a\":  1}', '{\"a\":  1}', '', NULL, 0.1, '{1,NULL,3}', \
         '00000000-0000-0000-0000-000000000001', true, '10.0.0.0/8', 'NaN', B'101', 'infinity')",
        "SELECT * FROM v",
    )
    .await;
    assert_eq!(
        row,
        [
            text("-9223372036854775808"),
            text("0.10000000000000000000000000001"),
            text("2024-02-29 23:59:59.123456+00"),
            text("0044-03-15 BC"),
            text("1 year 2 days 03:04:05"),
            Value::Bytes(vec![0, 0xff]),
            text("{\"a\":  1}"),
            text("{\"a\": 1}"),
            text(""),
            Value::Null,
            text("0.1"),
            text("{1,NULL,3}"),
            text("00000000-0000-0000-0000-000000000001"),
            text("true"),
            text("10.0.0.0/8"),
            text("NaN"),
            text("101"),
            text("infinity"),
        ]
    );
}

#[tokio::test]
async fn sqlite_values_come_out_as_they_are() {
    let row = values(
        Engine::Sqlite,
        "values",
        "CREATE TABLE v (a INTEGER, b REAL, c TEXT, d BLOB, e, f)",
        "INSERT INTO v VALUES (9223372036854775807, 0.1, '', X'00FF', NULL, 'x')",
        "SELECT * FROM v",
    )
    .await;
    assert_eq!(
        row,
        [
            Value::Int(i64::MAX),
            Value::Real(0.1),
            text(""),
            Value::Bytes(vec![0, 0xff]),
            Value::Null,
            text("x"),
        ]
    );
}

/// Every engine takes text for any column, without losing a digit.
#[tokio::test]
#[ignore = "needs servers"]
async fn parameters_keep_every_digit() {
    for engine in SQL {
        let (client, _) = fresh(engine, "params").await;
        let mut lane = client.lane("t", "").await.unwrap();
        execute(
            &mut lane,
            "CREATE TABLE p (id BIGINT PRIMARY KEY, n DECIMAL(30,10), t VARCHAR(20))",
            &[],
        )
        .await
        .unwrap();
        let d = client.dialect();
        let marks = [1, 2, 3].map(|n| d.placeholder(n)).join(", ");
        for id in ["9007199254740993", "9007199254740992"] {
            let params = [text(id), text("12345678901234567890.5"), text("x' OR 1=1")];
            let done = execute(
                &mut lane,
                &format!("INSERT INTO p VALUES ({marks})"),
                &params,
            )
            .await
            .unwrap();
            assert_eq!(done.affected, Some(1), "{engine:?}");
        }
        let sql = format!("SELECT id, t FROM p WHERE id = {}", d.placeholder(1));
        let rows = fetch(&mut lane, &sql, &[text("9007199254740993")])
            .await
            .unwrap();
        assert_eq!(rows.len(), 1, "{engine:?}");
        assert_eq!(rows[0][0].to_text().unwrap(), "9007199254740993");
        assert_eq!(rows[0][1], text("x' OR 1=1"));
        let same = format!(
            "UPDATE p SET t = {} WHERE id = {}",
            d.placeholder(1),
            d.placeholder(2)
        );
        let params = [text("x' OR 1=1"), text("9007199254740993")];
        let done = execute(&mut lane, &same, &params).await.unwrap();
        assert_eq!(
            done.affected,
            Some(1),
            "{engine:?}: a row that stays the same was still found"
        );
    }
}

/// A statement that takes ages, marked so the test finds its own.
fn slow(engine: Engine, mark: &str) -> String {
    let sql = match engine {
        Engine::Postgres => "SELECT pg_sleep(20)",
        Engine::Sqlite => {
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT max(i) FROM n"
        }
        // SLEEP itself returns 1 when killed; the row count makes it an error.
        _ => "SELECT count(*) FROM information_schema.columns a, information_schema.columns b, information_schema.columns c",
    };
    format!("SELECT '{mark}' AS mark, x.* FROM ({sql}) x")
}

async fn still_running(client: &Client, engine: Engine, mark: &str) -> usize {
    let sql = match engine {
        Engine::Postgres => {
            format!("SELECT 1 FROM pg_stat_activity WHERE state = 'active' AND query LIKE 'SELECT ''{mark}''%'")
        }
        Engine::Sqlite => return 0,
        _ => format!(
            "SELECT 1 FROM information_schema.processlist WHERE info LIKE 'SELECT ''{mark}''%'"
        ),
    };
    let mut lane = client.lane("watch", "").await.unwrap();
    fetch(&mut lane, &sql, &[]).await.unwrap().len()
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs servers"]
async fn cancelling_stops_the_statement_on_the_server() {
    for engine in SQL {
        let (client, _) = fresh(engine, "cancel").await;
        let client = Arc::new(client);
        let mut lane = client.lane("tab", "").await.unwrap();
        let sql = slow(engine, "cancel");
        let started = Instant::now();
        let stop = Arc::clone(&client);
        let watcher = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(500)).await;
            let running = still_running(&stop, engine, "cancel").await;
            stop.cancel("tab").await.unwrap();
            running
        });
        let result = execute(&mut lane, &sql, &[]).await;
        assert!(
            matches!(result, Err(DbError::Cancelled)),
            "{engine:?}: {result:?}"
        );
        assert!(started.elapsed() < Duration::from_secs(5), "{engine:?}");
        if engine != Engine::Sqlite {
            assert_eq!(watcher.await.unwrap(), 1, "{engine:?} was running it");
        }
        assert_eq!(
            still_running(&client, engine, "cancel").await,
            0,
            "{engine:?} stopped it"
        );
        // The lane was told to stop, and says so until it is taken again.
        drop(lane);
        let mut lane = client.lane("tab", "").await.unwrap();
        assert_eq!(fetch(&mut lane, "SELECT 1", &[]).await.unwrap().len(), 1);
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs servers"]
async fn a_statement_that_takes_too_long_is_stopped() {
    for engine in SQL {
        let (client, _) = fresh(engine, "timeout").await;
        let mut options = client.options().clone();
        options.statement_timeout = Some(Duration::from_secs(1));
        let client = Client::new(options, Arc::new(Direct)).unwrap();
        let mut lane = client.lane("t", "").await.unwrap();
        let result = execute(&mut lane, &slow(engine, "timeout"), &[]).await;
        assert!(
            matches!(result, Err(DbError::Timeout(_))),
            "{engine:?}: {result:?}"
        );
        assert_eq!(
            still_running(&client, engine, "timeout").await,
            0,
            "{engine:?}"
        );
        assert_eq!(
            fetch(&mut lane, "SELECT 1", &[]).await.unwrap().len(),
            1,
            "{engine:?}"
        );
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_reader_that_has_enough_stops_the_server() {
    for engine in SQL {
        let (client, _) = fresh(engine, "enough").await;
        let mut lane = client.lane("t", "").await.unwrap();
        let many = match engine {
            Engine::Postgres => "SELECT * FROM generate_series(1, 50000000)",
            Engine::Sqlite => {
                "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT i FROM n"
            }
            _ => {
                execute(&mut lane, "CREATE TABLE n (i INT)", &[])
                    .await
                    .unwrap();
                let rows = vec!["(1)"; 1000].join(",");
                execute(&mut lane, &format!("INSERT INTO n VALUES {rows}"), &[])
                    .await
                    .unwrap();
                "SELECT a.i FROM n a, n b, n c"
            }
        };
        let started = Instant::now();
        let mut some = Collect::first(700);
        let done = lane.run(many.as_bytes(), &[], &mut some).await.unwrap();
        assert!(done.stopped && some.sets[0].more, "{engine:?}");
        assert_eq!(some.sets[0].rows.len(), 700, "{engine:?}");
        assert!(started.elapsed() < Duration::from_secs(10), "{engine:?}");
        assert_eq!(
            fetch(&mut lane, "SELECT 1", &[]).await.unwrap().len(),
            1,
            "{engine:?}"
        );
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn read_only_is_refused_here_and_there() {
    for engine in SQL {
        let (client, _) = fresh(engine, "readonly").await;
        let mut lane = client.lane("t", "").await.unwrap();
        execute(&mut lane, "CREATE TABLE r (id INT)", &[])
            .await
            .unwrap();
        let mut options = client.options().clone();
        options.read_only = true;
        let guarded = Client::new(options.clone(), Arc::new(Direct)).unwrap();
        let mut lane = guarded.lane("t", "").await.unwrap();
        let refused = execute(&mut lane, "INSERT INTO r VALUES (1)", &[]).await;
        assert!(
            matches!(refused, Err(DbError::ReadOnly(_))),
            "{engine:?}: {refused:?}"
        );
        assert!(fetch(&mut lane, "SELECT * FROM r", &[])
            .await
            .unwrap()
            .is_empty());
        // What the classifier takes for a read, the server refuses by itself.
        let sneaky = match engine {
            Engine::Postgres => {
                let mut plain = client.lane("t2", "").await.unwrap();
                execute(&mut plain, "CREATE FUNCTION sneak() RETURNS void AS 'INSERT INTO r VALUES (1)' LANGUAGE sql", &[])
                    .await
                    .unwrap();
                "SELECT sneak()"
            }
            Engine::Sqlite => continue,
            _ => {
                let mut plain = client.lane("t2", "").await.unwrap();
                if engine == Engine::Mysql {
                    execute(
                        &mut plain,
                        "SET GLOBAL log_bin_trust_function_creators = 1",
                        &[],
                    )
                    .await
                    .unwrap();
                }
                execute(&mut plain, "CREATE FUNCTION sneak() RETURNS INT BEGIN INSERT INTO r VALUES (1); RETURN 1; END", &[])
                    .await
                    .unwrap();
                "SELECT sneak()"
            }
        };
        let refused = fetch(&mut lane, sneaky, &[]).await;
        assert!(
            matches!(refused, Err(DbError::Server(_))),
            "{engine:?}: {refused:?}"
        );
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn errors_carry_the_servers_words_and_the_place() {
    for (engine, sql, position) in [
        (Engine::Mysql, "SELECT 1\nFORM t", 15),
        (Engine::Mariadb, "SELECT 1\nFORM t", 15),
        (Engine::Postgres, "SELECT é FROM", 14),
        (Engine::Sqlite, "SELECT é FRM t", 14),
    ] {
        let (client, _) = fresh(engine, "errors").await;
        let mut lane = client.lane("t", "").await.unwrap();
        let Err(DbError::Server(error)) = execute(&mut lane, sql, &[]).await else {
            panic!("{engine:?} took {sql}");
        };
        assert_eq!(error.position, Some(position), "{engine:?}: {error:?}");
        assert!(!error.message.is_empty() && !error.code.is_empty());
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn transactions_are_seen() {
    for engine in SQL {
        let (client, _) = fresh(engine, "transactions").await;
        let mut lane = client.lane("t", "").await.unwrap();
        assert_eq!(lane.transaction(), Transaction::None);
        execute(&mut lane, "CREATE TABLE x (id INT)", &[])
            .await
            .unwrap();
        execute(&mut lane, "BEGIN", &[]).await.unwrap();
        execute(&mut lane, "INSERT INTO x VALUES (1)", &[])
            .await
            .unwrap();
        assert_eq!(lane.transaction(), Transaction::Open, "{engine:?}");
        let _ = execute(&mut lane, "SELECT nope", &[]).await;
        let expected = if engine == Engine::Postgres {
            Transaction::Failed
        } else {
            Transaction::Open
        };
        assert_eq!(lane.transaction(), expected, "{engine:?}");
        execute(&mut lane, "ROLLBACK", &[]).await.unwrap();
        assert_eq!(lane.transaction(), Transaction::None, "{engine:?}");
        assert!(fetch(&mut lane, "SELECT * FROM x", &[])
            .await
            .unwrap()
            .is_empty());
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn an_idle_connection_that_died_is_replaced() {
    for engine in [Engine::Mysql, Engine::Mariadb, Engine::Postgres] {
        let (client, _) = fresh(engine, "idle").await;
        let mut lane = client.lane("tab", "").await.unwrap();
        let (id, kill) = if engine == Engine::Postgres {
            ("SELECT pg_backend_pid()", "SELECT pg_terminate_backend")
        } else {
            ("SELECT CONNECTION_ID()", "KILL ")
        };
        let id = fetch(&mut lane, id, &[]).await.unwrap()[0][0]
            .to_text()
            .unwrap();
        let mut other = client.lane("killer", "").await.unwrap();
        let _ = execute(
            &mut other,
            &format!("{kill}({id})")
                .replace("KILL (", "KILL ")
                .replace(')', if engine == Engine::Postgres { ")" } else { "" }),
            &[],
        )
        .await
        .unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;
        let rows = fetch(&mut lane, "SELECT 1", &[]).await;
        assert_eq!(rows.unwrap().len(), 1, "{engine:?}");
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_test_says_how_far_it_got() {
    let stages = |report: &cipi_dbclient::Report| -> Vec<(Stage, bool)> {
        report.steps.iter().map(|s| (s.stage, s.ok)).collect()
    };
    for engine in [
        Engine::Mysql,
        Engine::Mariadb,
        Engine::Postgres,
        Engine::Redis,
    ] {
        let good = options(engine);
        let report = test(&good, &Direct, false).await;
        assert!(report.server.is_some(), "{engine:?}: {report:?}");
        assert_eq!(report.steps.len(), 5);
        assert!(!report.server.unwrap().version.is_empty());

        let mut bad = good.clone();
        bad.password = "wrong".to_owned().into();
        let report = test(&bad, &Direct, false).await;
        assert_eq!(
            stages(&report).last(),
            Some(&(Stage::SignIn, false)),
            "{engine:?}: {report:?}"
        );
        assert!(report.advice.is_some());

        let mut bad = good.clone();
        bad.database = if engine == Engine::Redis {
            "9999"
        } else {
            "nope"
        }
        .into();
        let report = test(&bad, &Direct, false).await;
        assert_eq!(
            stages(&report).last(),
            Some(&(Stage::Database, false)),
            "{engine:?}: {report:?}"
        );

        let mut bad = good.clone();
        bad.port = 1;
        let report = test(&bad, &Direct, false).await;
        assert_eq!(
            stages(&report),
            [(Stage::Find, true), (Stage::Reach, false)],
            "{engine:?}"
        );
    }
    let mut lost = Options::new(Engine::Mysql);
    lost.host = "database.invalid".into();
    let report = test(&lost, &Direct, false).await;
    assert_eq!(stages(&report), [(Stage::Find, false)]);
}

/// The servers of `CIPI_TEST_TLS_CA` have a certificate for `localhost`.
#[tokio::test]
#[ignore = "needs servers"]
async fn tls_is_checked_when_asked() {
    let ca =
        std::fs::read(std::env::var("CIPI_TEST_TLS_CA").expect("set CIPI_TEST_TLS_CA")).unwrap();
    let mut options = options(Engine::Postgres);
    options.host = "localhost".into();
    options.tls = Tls::Prefer;
    let report = test(&options, &Direct, false).await;
    assert!(report.server.unwrap().encrypted);
    options.tls = Tls::Verify;
    let report = test(&options, &Direct, false).await;
    assert_eq!(
        report.steps.last().unwrap().stage,
        Stage::Encrypt,
        "an unknown authority"
    );
    options.extra_roots = ca;
    let report = test(&options, &Direct, false).await;
    assert!(
        report.server.is_some_and(|s| s.encrypted),
        "{:?}",
        report.steps
    );
    options.host = "127.0.0.1".into();
    let report = test(&options, &Direct, false).await;
    assert_eq!(
        report.steps.last().unwrap().stage,
        Stage::Encrypt,
        "another name"
    );
    options.tls = Tls::Off;
    let report = test(&options, &Direct, false).await;
    assert!(!report.server.unwrap().encrypted);
}

/// A way there that is not the host itself, as an SSH tunnel is.
struct Elsewhere(Options);

#[async_trait::async_trait]
impl Dialer for Elsewhere {
    async fn endpoint(&self, host: &str, _: u16) -> Result<cipi_dbclient::Endpoint, DbError> {
        assert_eq!(host, "db.internal");
        Direct.endpoint(&self.0.host, self.0.port).await
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_tunnel_can_stand_in_for_the_host() {
    for engine in [
        Engine::Mysql,
        Engine::Mariadb,
        Engine::Postgres,
        Engine::Redis,
    ] {
        let real = options(engine);
        let mut hidden = real.clone();
        hidden.host = "db.internal".into();
        hidden.port = 1;
        let report = test(&hidden, &Elsewhere(real), true).await;
        assert!(report.server.is_some(), "{engine:?}: {report:?}");
    }
}

/// A tunnel whose other end is not there: it answers, then closes.
struct DeadEnd(std::net::SocketAddr);

struct Reason;

impl cipi_dbclient::Way for Reason {
    fn problem(&self) -> Option<String> {
        Some("web.example.com could not reach 127.0.0.1:3306: nothing answers there.".to_owned())
    }
}

#[async_trait::async_trait]
impl Dialer for DeadEnd {
    async fn endpoint(&self, _: &str, _: u16) -> Result<cipi_dbclient::Endpoint, DbError> {
        Ok(cipi_dbclient::Endpoint {
            addresses: vec![self.0],
            guard: Box::new(Reason),
        })
    }
}

#[tokio::test]
async fn a_tunnel_that_leads_nowhere_says_so() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { while listener.accept().await.is_ok() {} });
    for engine in [
        Engine::Mysql,
        Engine::Mariadb,
        Engine::Postgres,
        Engine::Redis,
    ] {
        let mut options = Options::new(engine);
        options.host = "127.0.0.1".into();
        let report = test(&options, &DeadEnd(address), true).await;
        let last = report.steps.last().unwrap();
        assert_eq!(report.steps.len(), 2, "{engine:?}: {report:?}");
        assert_eq!((last.stage, last.ok), (Stage::Reach, false), "{engine:?}");
        assert!(last.detail.contains("nothing answers there"), "{engine:?}");
        assert!(report.advice.unwrap().contains("the one the server sees"));
        if engine != Engine::Redis {
            let client = Client::new(options, Arc::new(DeadEnd(address))).unwrap();
            let error = client.lane("tab", "").await.err().unwrap();
            assert!(
                error.to_string().contains("nothing answers there"),
                "{error}"
            );
        }
    }
}
