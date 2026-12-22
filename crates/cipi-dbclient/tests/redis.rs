//! Redis and Valkey, for real.
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::too_many_lines
)]

mod common;

use std::path::PathBuf;
use std::sync::Arc;

use cipi_dbclient::redis::{
    export, import, split_words, Edit, Entries, NewValue, Page, RedisClient, Scan,
};
use cipi_dbclient::transfer::Reporter;
use cipi_dbclient::{test, Cell, DbError, Direct, Engine, Input, Options, Stage, Tls};
use common::options;

fn is(text: &str) -> Input {
    Input::Text(text.into())
}

fn at(text: &str) -> Cell {
    Cell::Text(text.into())
}

/// A client, and an empty database of the server for one test alone.
async fn empty(options: Options, database: u32) -> RedisClient {
    let client = RedisClient::new(options, Arc::new(Direct));
    run(&client, database, "FLUSHDB").await;
    client
}

async fn run(client: &RedisClient, database: u32, line: &str) -> Vec<String> {
    let lines = client.console(database, &split_words(line).unwrap()).await;
    lines
        .unwrap()
        .into_iter()
        .map(|l| l.place + &l.text)
        .collect()
}

async fn read(client: &RedisClient, database: u32, name: &str) -> Entries {
    client
        .entries(
            database,
            &is(name),
            &Page {
                count: 100,
                ..Page::default()
            },
        )
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "needs servers"]
async fn keys_are_found_page_by_page() {
    let client = empty(options(Engine::Redis), 1).await;
    run(
        &client,
        1,
        "EVAL \"for i = 1, 5000 do redis.call('SET', 'cache:' .. i, i) end return 1\" 0",
    )
    .await;
    run(&client, 1, "HSET user:1 name Ada").await;
    run(&client, 1, "SET session:x 1 PX 100000").await;
    let mut scan = Scan {
        count: 500,
        ..Scan::default()
    };
    let mut names = Vec::new();
    loop {
        let found = client.scan(1, &scan).await.unwrap();
        names.extend(found.keys.into_iter().map(|k| k.name));
        let Some(cursor) = found.cursor else { break };
        scan.cursor = cursor;
    }
    names.sort_by_key(|n| format!("{n:?}"));
    names.dedup();
    assert_eq!(names.len(), 5002);
    let some = client
        .scan(
            1,
            &Scan {
                pattern: "ser:".into(),
                count: 10,
                ..Scan::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(
        (
            some.keys.len(),
            some.keys[0].kind.as_str(),
            some.keys[0].ttl_ms
        ),
        (1, "hash", None)
    );
    let some = client
        .scan(
            1,
            &Scan {
                kind: "hash".into(),
                count: 10,
                ..Scan::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(some.keys.len(), 1);
    let some = client
        .scan(
            1,
            &Scan {
                pattern: "session:*".into(),
                count: 10,
                ..Scan::default()
            },
        )
        .await
        .unwrap();
    assert!(some.keys[0].ttl_ms.unwrap() > 90_000);
    let all = client.databases().await.unwrap();
    assert_eq!((all.len(), all[1].keys), (16, 5002));
    let info = client.info().await.unwrap();
    assert!(info
        .iter()
        .any(|(name, facts)| name == "Memory" && !facts.is_empty()));
    let server = client.server().await.unwrap();
    assert!(!server.version.is_empty());
}

#[tokio::test]
#[ignore = "needs servers"]
async fn every_type_is_read_and_changed() {
    let client = empty(options(Engine::Redis), 2).await;
    let edit = async |name: &str, change: Edit| client.edit(2, &is(name), &change).await;
    let put = |value| Edit::Put { value };
    let make = |value| Edit::Create {
        value,
        ttl_ms: Some(500_000),
    };

    let text = |value: &str| NewValue::String { value: is(value) };
    edit("s", make(text("one"))).await.unwrap();
    assert!(
        edit("s", make(text("again"))).await.is_err(),
        "it is there already"
    );
    edit("s", put(text("two"))).await.unwrap();
    let s = read(&client, 2, "s").await;
    assert_eq!((s.entries[0].value.clone(), s.length), (at("two"), 3));
    assert!(
        s.key.ttl_ms.is_some_and(|ttl| ttl > 400_000),
        "a new value keeps the time left"
    );
    assert!(s.memory.is_some() && !s.encoding.is_empty());
    edit("s", Edit::Expire { ttl_ms: None }).await.unwrap();
    assert_eq!(read(&client, 2, "s").await.key.ttl_ms, None);
    let bytes = NewValue::String {
        value: Input::Binary { hex: "00ff".into() },
    };
    edit("s", put(bytes)).await.unwrap();
    assert_eq!(
        read(&client, 2, "s").await.entries[0].value,
        Cell::Binary {
            hex: "00ff".into(),
            size: 2
        }
    );

    let field = |f: &str, v: &str| NewValue::Hash {
        field: is(f),
        value: is(v),
    };
    edit("h", make(field("a", "1"))).await.unwrap();
    edit("h", put(field("b", "2"))).await.unwrap();
    edit(
        "h",
        Edit::Replace {
            id: is("a"),
            before: None,
            value: field("c", "1"),
        },
    )
    .await
    .unwrap();
    let h = read(&client, 2, "h").await;
    let mut fields: Vec<_> = h.entries.iter().map(|e| format!("{:?}", e.id)).collect();
    fields.sort();
    assert_eq!(fields, ["Text(\"b\")", "Text(\"c\")"]);
    assert_eq!(
        client.entry(2, &is("h"), "hash", &is("b")).await.unwrap(),
        at("2")
    );
    edit(
        "h",
        Edit::Remove {
            ids: vec![is("b")],
            before: None,
        },
    )
    .await
    .unwrap();
    assert_eq!(read(&client, 2, "h").await.length, 1);

    let element = |v: &str, front| NewValue::List {
        value: is(v),
        front,
    };
    edit("l", make(element("x", false))).await.unwrap();
    for (v, front) in [("x", false), ("x", false), ("first", true)] {
        edit("l", put(element(v, front))).await.unwrap();
    }
    edit(
        "l",
        Edit::Replace {
            id: is("2"),
            before: Some(is("x")),
            value: element("y", false),
        },
    )
    .await
    .unwrap();
    let stale = Edit::Replace {
        id: is("2"),
        before: Some(is("x")),
        value: element("z", false),
    };
    assert!(edit("l", stale).await.is_err(), "it is not x any more");
    edit(
        "l",
        Edit::Remove {
            ids: vec![is("1")],
            before: Some(is("x")),
        },
    )
    .await
    .unwrap();
    let l: Vec<_> = read(&client, 2, "l")
        .await
        .entries
        .into_iter()
        .map(|e| e.value)
        .collect();
    assert_eq!(l, [at("first"), at("y"), at("x")]);

    let member = |m: &str| NewValue::Set { member: is(m) };
    edit("set", make(member("a"))).await.unwrap();
    edit(
        "set",
        Edit::Replace {
            id: is("a"),
            before: None,
            value: member("b"),
        },
    )
    .await
    .unwrap();
    assert_eq!(read(&client, 2, "set").await.entries[0].value, at("b"));

    let scored = |m: &str, score: &str| NewValue::Zset {
        member: is(m),
        score: score.into(),
    };
    edit("z", make(scored("low", "1.5"))).await.unwrap();
    edit("z", put(scored("high", "9"))).await.unwrap();
    edit("z", put(scored("low", "2"))).await.unwrap();
    assert!(edit("z", put(scored("low", "many"))).await.is_err());
    let z = read(&client, 2, "z").await;
    assert_eq!(
        (z.entries[0].value.clone(), z.entries[1].score.as_deref()),
        (at("high"), Some("2"))
    );
    let page = Page {
        pattern: "lo".into(),
        count: 10,
        ..Page::default()
    };
    assert_eq!(
        client
            .entries(2, &is("z"), &page)
            .await
            .unwrap()
            .entries
            .len(),
        1
    );

    let event = NewValue::Stream {
        fields: vec![("kind".into(), "paid".into()), ("id".into(), "7".into())],
    };
    edit("st", make(event.clone())).await.unwrap();
    edit("st", put(event)).await.unwrap();
    let first = client
        .entries(
            2,
            &is("st"),
            &Page {
                count: 1,
                ..Page::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(
        first.entries[0].fields,
        [("kind".into(), at("paid")), ("id".into(), at("7"))]
    );
    let next = Page {
        cursor: first.cursor.unwrap(),
        count: 1,
        ..Page::default()
    };
    let second = client.entries(2, &is("st"), &next).await.unwrap();
    assert!(second.cursor.is_none() && second.entries[0].id != first.entries[0].id);
    edit(
        "st",
        Edit::Remove {
            ids: vec![second.entries[0].id.clone()],
            before: None,
        },
    )
    .await
    .unwrap();
    assert_eq!(read(&client, 2, "st").await.length, 1);

    assert!(edit("s", Edit::Rename { to: is("h") }).await.is_err());
    edit("s", Edit::Rename { to: is("renamed") }).await.unwrap();
    assert_eq!(
        client
            .delete(2, &[is("renamed"), is("s"), is("h")])
            .await
            .unwrap(),
        2
    );
    assert!(client.entries(2, &is("h"), &Page::default()).await.is_err());
}

#[tokio::test]
#[ignore = "needs servers"]
async fn the_console_answers_like_the_tool() {
    let client = empty(options(Engine::Redis), 3).await;
    assert_eq!(run(&client, 3, "SET a \"1 2\"").await, ["OK"]);
    assert_eq!(run(&client, 3, "GET a").await, ["1 2"]);
    assert_eq!(run(&client, 3, "GET nope").await, ["(nil)"]);
    assert_eq!(run(&client, 3, "RPUSH l a b").await, ["2"]);
    assert_eq!(run(&client, 3, "LRANGE l 0 -1").await, ["1) a", "2) b"]);
    assert!(run(&client, 3, "LPUSH a x").await[0].starts_with("WRONGTYPE"));
    let never = client.console(3, &["MONITOR".into()]).await;
    assert!(matches!(never, Err(DbError::Unsupported(_))));

    let mut options = options(Engine::Redis);
    options.read_only = true;
    let guarded = RedisClient::new(options, Arc::new(Direct));
    assert_eq!(run(&guarded, 3, "GET a").await, ["1 2"]);
    for line in ["SET a 2", "FLUSHDB", "CONFIG SET maxmemory 0", "whatever"] {
        let refused = guarded.console(3, &split_words(line).unwrap()).await;
        assert!(matches!(refused, Err(DbError::ReadOnly(_))), "{line}");
    }
    assert!(guarded.delete(3, &[is("a")]).await.is_err());
    assert!(guarded
        .edit(3, &is("a"), &Edit::Expire { ttl_ms: Some(1) })
        .await
        .is_err());
}

#[tokio::test]
#[ignore = "needs servers"]
async fn keys_go_out_and_come_back() {
    let client = empty(options(Engine::Redis), 4).await;
    for line in [
        "SET s \"é \\n\"",
        "HSET h a 1 b 2",
        "RPUSH l x x y",
        "SADD set 1 2 3",
        "ZADD z 1.5 a 2 b",
        "XADD st * a 1",
        "SET gone 1 PX 600000",
        "SET other:1 1",
    ] {
        run(&client, 4, line).await;
    }
    client
        .edit(
            4,
            &Input::Binary { hex: "ff00".into() },
            &Edit::Put {
                value: NewValue::Set { member: is("m") },
            },
        )
        .await
        .unwrap();
    let path = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("keys.jsonl.gz");
    let (_going, stop) = tokio::sync::watch::channel(false);
    let mut silent = Reporter::silent();
    assert_eq!(
        export(&client, 4, "", &path, &mut silent, &stop)
            .await
            .unwrap(),
        9
    );
    let before = client
        .scan(
            4,
            &Scan {
                count: 100,
                ..Scan::default()
            },
        )
        .await
        .unwrap();
    let again = empty(options(Engine::Redis), 5).await;
    let first = import(&again, 5, &path, false, &mut silent, &stop)
        .await
        .unwrap();
    assert_eq!((first.keys, first.kept), (9, 0));
    let second = import(&again, 5, &path, false, &mut silent, &stop)
        .await
        .unwrap();
    assert_eq!((second.keys, second.kept), (0, 9));
    assert_eq!(
        import(&again, 5, &path, true, &mut silent, &stop)
            .await
            .unwrap()
            .keys,
        9
    );
    let after = again
        .scan(
            5,
            &Scan {
                count: 100,
                ..Scan::default()
            },
        )
        .await
        .unwrap();
    let names = |keys: &[cipi_dbclient::redis::KeyInfo]| -> Vec<_> {
        keys.iter()
            .map(|k| (k.name.clone(), k.kind.clone(), k.ttl_ms.is_some()))
            .collect()
    };
    assert_eq!(names(&after.keys), names(&before.keys));
    assert_eq!(
        read(&again, 5, "l").await.entries,
        read(&client, 4, "l").await.entries
    );
    std::fs::write(&path, "{\"key\": 1}\n").unwrap();
    let error = import(&again, 5, &path, true, &mut silent, &stop)
        .await
        .unwrap_err();
    assert!(
        matches!(error, DbError::Import { line: 1, .. }),
        "{error:?}"
    );
    assert_eq!(
        export(&client, 4, "other:*", &path, &mut silent, &stop)
            .await
            .unwrap(),
        1
    );
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_dead_connection_is_replaced() {
    let client = empty(options(Engine::Redis), 6).await;
    run(&client, 6, "SET a 1").await;
    let killer = RedisClient::new(options(Engine::Redis), Arc::new(Direct));
    let id = run(&client, 6, "CLIENT ID").await.remove(0);
    assert_eq!(
        run(&killer, 7, &format!("CLIENT KILL ID {id}")).await,
        ["1"]
    );
    assert_eq!(run(&client, 6, "GET a").await, ["1"]);
}

/// `CIPI_TEST_VALKEY_TLS` only speaks TLS, with a certificate for `localhost`.
#[tokio::test]
#[ignore = "needs servers"]
async fn a_port_that_only_speaks_tls_is_noticed() {
    let address = std::env::var("CIPI_TEST_VALKEY_TLS").unwrap();
    let mut options = Options::new(Engine::Redis);
    options.host = "localhost".into();
    options.port = address.rsplit_once(':').unwrap().1.parse().unwrap();
    let report = test(&options, &Direct, false).await;
    let server = report
        .server
        .unwrap_or_else(|| panic!("{:?}", report.steps));
    assert!(server.encrypted && server.version.starts_with("Valkey"));
    options.tls = Tls::Verify;
    let report = test(&options, &Direct, false).await;
    assert_eq!(report.steps.last().unwrap().stage, Stage::Encrypt);
    options.extra_roots = std::fs::read(std::env::var("CIPI_TEST_TLS_CA").unwrap()).unwrap();
    assert!(test(&options, &Direct, false).await.server.is_some());
    options.tls = Tls::Off;
    assert!(test(&options, &Direct, false).await.server.is_none());
}
