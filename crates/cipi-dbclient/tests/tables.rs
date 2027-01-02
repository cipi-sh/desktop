//! The schema, browsing and editing, on real servers.
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::too_many_lines
)]

mod common;

use cipi_dbclient::browse::{cell, count, page, Filter, Op, Query, Sort};
use cipi_dbclient::ddl::{plan, Action, ColumnDraft};
use cipi_dbclient::edit::{apply, Change};
use cipi_dbclient::schema::{
    databases, definition, diagram, names, objects, table, users, Key, Object, TableKind,
};
use cipi_dbclient::{execute, fetch, script, Cell, Dialect, Engine, Input, Value};
use common::{shop, SQL};

fn is(text: &str) -> Input {
    Input::Text(text.into())
}

fn at(text: &str) -> Cell {
    Cell::Text(text.into())
}

fn schema(engine: Engine, own: &str) -> &str {
    if engine == Engine::Postgres {
        own
    } else {
        ""
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn the_catalog_is_read() {
    for engine in SQL {
        let (client, database) = shop(engine, "catalog").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        for sizes in [false, true] {
            let all = databases(&mut lane, d, sizes).await.unwrap();
            assert!(
                all.iter().any(|x| x.name == database && !x.system),
                "{engine:?}: {all:?}"
            );
        }
        let found = objects(&mut lane, d).await.unwrap();
        let kinds: Vec<_> = found
            .tables
            .iter()
            .map(|t| (t.name.as_str(), t.kind))
            .collect();
        let mut expected = vec![
            ("customers", TableKind::Table),
            ("log", TableKind::Table),
            ("orders", TableKind::Table),
            ("paid", TableKind::View),
        ];
        if engine == Engine::Postgres {
            expected.swap(0, 1);
            expected.push(("totals", TableKind::MaterializedView));
            assert_eq!(found.schemas, ["audit", "public"]);
        }
        assert_eq!(kinds, expected, "{engine:?}");
        let trigger = &found.triggers[0];
        assert_eq!(
            (trigger.name.as_str(), trigger.table.as_str()),
            ("orders_note", "orders")
        );
        let timing = if engine == Engine::Sqlite {
            "AFTER INSERT"
        } else {
            "BEFORE INSERT"
        };
        assert_eq!(trigger.timing, timing);
        let routines: Vec<_> = found
            .routines
            .iter()
            .map(|r| (r.name.as_str(), r.kind.as_str()))
            .collect();
        match engine {
            Engine::Postgres => assert_eq!(routines, [("fill_note", "function")]),
            Engine::Sqlite => assert!(routines.is_empty()),
            _ => assert_eq!(routines, [("totals", "procedure"), ("twice", "function")]),
        }
        let words = names(&mut lane, d).await.unwrap();
        let orders = words.iter().find(|n| n.table == "orders").unwrap();
        assert_eq!(orders.columns[..3], ["id", "customer_id", "status"]);
        if engine != Engine::Sqlite {
            let me = if engine == Engine::Postgres {
                "postgres"
            } else {
                "root"
            };
            let all = users(&mut lane, d).await.unwrap();
            assert!(
                all.iter().any(|u| u.name == me && u.superuser),
                "{engine:?}: {all:?}"
            );
        }
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_whole_database_is_drawn() {
    for engine in SQL {
        let (client, _) = shop(engine, "drawn").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let all = diagram(&mut lane, d).await.unwrap();
        let kinds: Vec<_> = all.tables.iter().map(|t| (&*t.name, t.kind)).collect();
        assert!(kinds.contains(&("orders", TableKind::Table)), "{engine:?}");
        assert!(kinds.contains(&("paid", TableKind::View)), "{engine:?}");
        let of = |name: &str| all.tables.iter().find(|t| t.name == name).unwrap();
        let flags: Vec<_> = of("customers").columns[..3]
            .iter()
            .map(|c| (&*c.name, c.primary, c.unique, c.nullable))
            .collect();
        assert_eq!(
            flags,
            [
                ("id", true, false, false),
                ("email", false, true, false),
                ("name", false, false, false)
            ],
            "{engine:?}"
        );
        assert!(of("orders")
            .columns
            .iter()
            .any(|c| c.name == "note" && c.nullable));
        assert!(!all.cut);
        let [link] = &all.links[..] else {
            panic!("{engine:?}: {:?}", all.links);
        };
        assert_eq!((&*link.table, &*link.to_table), ("orders", "customers"));
        assert_eq!(
            (&link.columns[..], &link.to_columns[..]),
            (&["customer_id".to_owned()][..], &["id".to_owned()][..])
        );
        // The same that its own page says.
        let orders = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        assert_eq!(orders.foreign_keys, all.links, "{engine:?}");
        for (drawn, told) in of("orders").columns.iter().zip(&orders.columns) {
            assert_eq!(
                (&drawn.name, &drawn.type_name, drawn.nullable),
                (&told.name, &told.type_name, told.nullable),
                "{engine:?}"
            );
        }
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_table_is_described() {
    for engine in SQL {
        let (client, _) = shop(engine, "describe").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let orders = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        let column = |name: &str| orders.columns.iter().find(|c| c.name == name).unwrap();
        assert!(column("id").auto, "{engine:?}");
        assert!(
            !column("total").nullable && column("note").nullable,
            "{engine:?}"
        );
        assert!(
            column("net").generated.is_some() && column("net").default.is_none(),
            "{engine:?}"
        );
        assert!(
            column("status")
                .default
                .as_deref()
                .unwrap()
                .starts_with("'new'"),
            "{engine:?}"
        );
        if engine != Engine::Sqlite {
            assert_eq!(
                column("status").options,
                ["new", "paid", "it's gone"],
                "{engine:?}"
            );
            assert_eq!(
                orders.checks.len(),
                if engine == Engine::Mariadb { 2 } else { 1 },
                "{:?}",
                orders.checks
            );
        }
        let key = if engine == Engine::Sqlite {
            Key::Place(vec!["rowid".into()])
        } else {
            Key::Columns(vec!["id".into()])
        };
        assert_eq!(orders.key, key);
        assert!(orders.indexes[0].primary);
        let status = orders
            .indexes
            .iter()
            .find(|i| i.name == "orders_status")
            .unwrap();
        assert!(!status.unique);
        assert_eq!(status.columns[0], "status");
        if engine == Engine::Postgres {
            assert_eq!(status.columns[1], "lower(note)");
        }
        if matches!(engine, Engine::Postgres | Engine::Sqlite) {
            assert!(
                status.condition.as_deref().unwrap().contains("total > "),
                "{status:?}"
            );
        }
        let to_customers = &orders.foreign_keys[0];
        assert_eq!(to_customers.columns, ["customer_id"]);
        assert_eq!(
            (
                to_customers.to_table.as_str(),
                to_customers.on_delete.as_str()
            ),
            ("customers", "CASCADE")
        );
        assert_eq!(to_customers.to_columns, ["id"]);
        assert_eq!(orders.triggers.len(), 1);
        let customers = table(&mut lane, d, schema(engine, "public"), "customers")
            .await
            .unwrap();
        assert_eq!(customers.referenced_by[0].table, "orders", "{engine:?}");
        assert!(
            customers
                .indexes
                .iter()
                .any(|i| i.unique && i.columns == ["email"]),
            "{engine:?}"
        );
        assert!(
            customers.columns[2]
                .default
                .as_deref()
                .unwrap()
                .contains("Someone''s")
                || customers.columns[2]
                    .default
                    .as_deref()
                    .unwrap()
                    .contains(r"Someone\'s"),
            "{engine:?}: {:?}",
            customers.columns[2]
        );
        let log = table(&mut lane, d, schema(engine, "audit"), "log")
            .await
            .unwrap();
        let expected = match engine {
            Engine::Postgres => Key::Place(vec!["ctid".into(), "xmin".into()]),
            Engine::Sqlite => Key::Place(vec!["rowid".into()]),
            _ => Key::None,
        };
        assert_eq!(log.key, expected);
        assert!(table(&mut lane, d, "", "nope").await.is_err());
        let paid = table(&mut lane, d, schema(engine, "public"), "paid")
            .await
            .unwrap();
        assert_eq!((paid.kind, paid.key), (TableKind::View, Key::None));
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn definitions_make_the_same_table_again() {
    for engine in SQL {
        let (client, _) = shop(engine, "definition").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let of = |name: &str| Object::Table {
            schema: schema(engine, "public").into(),
            name: name.into(),
        };
        let sql = definition(&mut lane, d, &of("orders")).await.unwrap();
        assert!(
            sql.contains("CREATE TABLE") && sql.contains("orders_status"),
            "{engine:?}: {sql}"
        );
        assert!(definition(&mut lane, d, &of("paid"))
            .await
            .unwrap()
            .contains("VIEW"));
        let trigger = Object::Trigger {
            schema: schema(engine, "public").into(),
            table: "orders".into(),
            name: "orders_note".into(),
        };
        assert!(definition(&mut lane, d, &trigger)
            .await
            .unwrap()
            .contains("TRIGGER"));
        let routine = |name: &str, kind: &str| Object::Routine {
            schema: schema(engine, "public").into(),
            name: name.into(),
            kind: kind.into(),
            arguments: String::new(),
        };
        match engine {
            Engine::Postgres => {
                let sql = definition(&mut lane, d, &routine("fill_note", "function"))
                    .await
                    .unwrap();
                assert!(sql.contains("RETURNS trigger"));
            }
            Engine::Sqlite => {}
            _ => {
                let sql = definition(&mut lane, d, &routine("totals", "procedure"))
                    .await
                    .unwrap();
                assert!(sql.contains("SUM(total)"));
                let sql = definition(&mut lane, d, &routine("twice", "function"))
                    .await
                    .unwrap();
                assert!(sql.contains("RETURN n * 2"));
            }
        }
        let before = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        execute(
            &mut lane,
            if engine == Engine::Postgres {
                "DROP TABLE orders CASCADE"
            } else {
                "DROP TABLE orders"
            },
            &[],
        )
        .await
        .unwrap();
        for statement in script::read(d, &sql) {
            execute(&mut lane, &statement.sql, &[])
                .await
                .unwrap_or_else(|e| panic!("{engine:?}: {}: {e}", statement.sql));
        }
        let mut after = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        if engine != Engine::Postgres {
            after.triggers.clone_from(&before.triggers);
        }
        assert_eq!(after, before, "{engine:?}");
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn rows_are_browsed() {
    for engine in SQL {
        let (client, _) = shop(engine, "browse").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let orders = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        let all = Query {
            limit: 2,
            ..Query::default()
        };
        let first = page(&mut lane, d, &orders, &all).await.unwrap();
        assert!(first.more && first.rows.len() == 2, "{engine:?}");
        assert_eq!(first.keys[0], [is("1")], "{engine:?}");
        assert_eq!(first.rows[0][0], at("1"));
        assert_eq!(
            first.rows[0][3],
            at(if engine == Engine::Sqlite {
                "12.5"
            } else {
                "12.50"
            })
        );
        assert_eq!(first.rows[0][5], at("first\nsecond"));
        assert_eq!(first.rows[0][6], at("{\"a\": 1}"));
        assert_eq!(
            first.rows[0][7],
            Cell::Binary {
                hex: "00ff10ab".into(),
                size: 4
            }
        );
        assert_eq!(
            (&first.rows[1][5], &first.rows[1][6]),
            (&Cell::Null, &Cell::Null),
            "{engine:?}: loaded before the trigger"
        );
        let second = page(
            &mut lane,
            d,
            &orders,
            &Query {
                offset: 2,
                ..all.clone()
            },
        )
        .await
        .unwrap();
        assert!(!second.more && second.rows.len() == 1);

        let filter = |column: &str, op, value: &str| Filter {
            column: column.into(),
            op,
            value: value.into(),
        };
        for (filters, any, raw, ids) in [
            (vec![filter("status", Op::Is, "paid")], false, "", vec!["1"]),
            (
                vec![filter("total", Op::More, "9.99")],
                false,
                "",
                vec!["1", "3"],
            ),
            (
                vec![filter("id", Op::In, "3, 1")],
                false,
                "",
                vec!["1", "3"],
            ),
            (
                vec![filter("note", Op::Contains, "FIRST")],
                false,
                "",
                vec!["1"],
            ),
            (vec![filter("note", Op::Empty, "")], false, "", vec!["3"]),
            (vec![filter("note", Op::Null, "")], false, "", vec!["2"]),
            (
                vec![
                    filter("status", Op::Is, "it's gone"),
                    filter("id", Op::Is, "2"),
                ],
                true,
                "",
                vec!["2", "3"],
            ),
            (
                vec![filter("status", Op::NotIn, "paid,new")],
                false,
                "",
                vec!["3"],
            ),
            (vec![filter("", Op::Contains, "seco")], false, "", vec!["1"]),
            (
                vec![filter("token", Op::Is, "0xdeadbeef")],
                false,
                "",
                vec!["3"],
            ),
            (
                vec![filter("meta", Op::Contains, "a")],
                false,
                "",
                vec!["1"],
            ),
            (vec![], false, "total > 0 AND id < 3", vec!["1"]),
        ] {
            let query = Query {
                filters,
                any,
                raw: raw.into(),
                limit: 10,
                ..Query::default()
            };
            let page = page(&mut lane, d, &orders, &query)
                .await
                .unwrap_or_else(|e| panic!("{engine:?} {query:?}: {e}"));
            let found: Vec<_> = page.rows.iter().map(|r| r[0].clone()).collect();
            assert_eq!(
                found,
                ids.iter().map(|id| at(id)).collect::<Vec<_>>(),
                "{engine:?} {query:?}"
            );
            let total = count(&mut lane, d, &orders, &query, Some(1)).await.unwrap();
            assert_eq!((total.rows, total.capped), (1, ids.len() > 1), "{engine:?}");
            assert_eq!(
                count(&mut lane, d, &orders, &query, None)
                    .await
                    .unwrap()
                    .rows,
                ids.len() as u64
            );
            // What is shown runs, and finds the same.
            assert_eq!(
                fetch(&mut lane, &page.sql, &[]).await.unwrap().len(),
                ids.len(),
                "{engine:?}: {}",
                page.sql
            );
        }
        let sorted = Query {
            sort: vec![Sort {
                column: "total".into(),
                descending: true,
            }],
            limit: 9,
            ..Query::default()
        };
        let sorted = page(&mut lane, d, &orders, &sorted).await.unwrap();
        assert_eq!(sorted.rows[0][0], at("3"));
        let view = table(&mut lane, d, schema(engine, "public"), "paid")
            .await
            .unwrap();
        let view = page(&mut lane, d, &view, &all).await.unwrap();
        assert_eq!((view.rows.len(), view.keys.len()), (1, 0));
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn long_values_are_cut_and_fetched_whole() {
    for engine in SQL {
        let (client, _) = shop(engine, "long").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let orders = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        let long = "é".repeat(5000);
        let changes = [Change::Update {
            key: vec![is("1")],
            values: vec![("note".into(), is(&long))],
        }];
        apply(&mut lane, d, &orders, &changes).await.unwrap();
        let first = page(
            &mut lane,
            d,
            &orders,
            &Query {
                limit: 1,
                ..Query::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(
            first.rows[0][5],
            Cell::Cut {
                text: "é".repeat(1000),
                size: 10_000
            },
            "{engine:?}"
        );
        let whole = cell(&mut lane, d, &orders, &first.keys[0], "note")
            .await
            .unwrap();
        assert_eq!(whole, Value::Text(long), "{engine:?}");
        assert!(cell(&mut lane, d, &orders, &[is("77")], "note")
            .await
            .is_err());
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn rows_are_changed_all_or_none() {
    for engine in SQL {
        let (client, _) = shop(engine, "edit").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let orders = table(&mut lane, d, schema(engine, "public"), "orders")
            .await
            .unwrap();
        let update = |id: &str, column: &str, value: Input| Change::Update {
            key: vec![is(id)],
            values: vec![(column.into(), value)],
        };
        let good = [
            Change::Insert {
                values: vec![
                    ("customer_id".into(), is("2")),
                    ("status".into(), is("paid")),
                    ("total".into(), is("1234.56")),
                    ("note".into(), Input::Null),
                    ("meta".into(), is("{\"é\": [1]}")),
                    (
                        "token".into(),
                        Input::Binary {
                            hex: "01020304".into(),
                        },
                    ),
                ],
            },
            update("1", "note", Input::Null),
            update("2", "note", is("")),
            update(
                "3",
                "token",
                Input::Binary {
                    hex: "00000000".into(),
                },
            ),
            // The same value again still finds its row.
            update("3", "status", is("it's gone")),
        ];
        apply(&mut lane, d, &orders, &good)
            .await
            .unwrap_or_else(|e| panic!("{engine:?}: {:?} {e}", e.change));
        let all = Query {
            limit: 10,
            ..Query::default()
        };
        let rows = page(&mut lane, d, &orders, &all).await.unwrap().rows;
        assert_eq!(rows.len(), 4, "{engine:?}");
        assert_eq!((&rows[0][5], &rows[1][5]), (&Cell::Null, &at("")));
        assert_eq!(
            rows[2][7],
            Cell::Binary {
                hex: "00000000".into(),
                size: 4
            }
        );
        assert_eq!(rows[3][3], at("1234.56"));
        assert_eq!(rows[3][5], at("from trigger;"));
        assert_eq!(rows[3][6], at("{\"é\": [1]}"), "{engine:?}");
        assert_eq!(
            rows[3][7],
            Cell::Binary {
                hex: "01020304".into(),
                size: 4
            }
        );

        let bad = [
            Change::Delete { key: vec![is("1")] },
            update("99", "note", is("x")),
        ];
        let rejected = apply(&mut lane, d, &orders, &bad).await.unwrap_err();
        assert_eq!(rejected.change, Some(1), "{engine:?}");
        assert_eq!(
            page(&mut lane, d, &orders, &all).await.unwrap().rows.len(),
            4,
            "{engine:?}: nothing was saved"
        );
        let wrong = [update("1", "total", is("-1"))];
        let rejected = apply(&mut lane, d, &orders, &wrong).await.unwrap_err();
        assert_eq!(rejected.error.code(), "server", "{engine:?}");
        apply(&mut lane, d, &orders, &bad[..1]).await.unwrap();
        assert_eq!(
            count(&mut lane, d, &orders, &all, None).await.unwrap().rows,
            3
        );

        // Rows that look the same are still told apart by where they are.
        let log = table(&mut lane, d, schema(engine, "audit"), "log")
            .await
            .unwrap();
        let rows = page(&mut lane, d, &log, &all).await.unwrap();
        if log.key == Key::None {
            assert!(apply(&mut lane, d, &log, &[Change::Delete { key: vec![] }])
                .await
                .is_err());
            continue;
        }
        let change = Change::Update {
            key: rows.keys[1].clone(),
            values: vec![("line".into(), is("two"))],
        };
        apply(&mut lane, d, &log, std::slice::from_ref(&change))
            .await
            .unwrap();
        let lines: Vec<_> = fetch(
            &mut lane,
            "SELECT line FROM log ORDER BY line"
                .replace(
                    "log",
                    if engine == Engine::Postgres {
                        "audit.log"
                    } else {
                        "log"
                    },
                )
                .as_str(),
            &[],
        )
        .await
        .unwrap();
        assert_eq!(
            lines.iter().filter(|r| r[0] == "two".into()).count(),
            1,
            "{engine:?}"
        );
        if engine == Engine::Postgres {
            // The row has another version now: the old one is not touched.
            assert!(apply(&mut lane, d, &log, &[change]).await.is_err());
        }
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn structure_changes_run_as_planned() {
    for engine in SQL {
        let (client, _) = shop(engine, "ddl").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let s = schema(engine, "public").to_owned();
        let text = if engine == Engine::Sqlite {
            "text"
        } else {
            "varchar(50)"
        };
        let id = ColumnDraft {
            name: "id".into(),
            type_name: "bigint".into(),
            auto: true,
            ..ColumnDraft::default()
        };
        let label = ColumnDraft {
            name: "label".into(),
            type_name: text.into(),
            nullable: true,
            default: "'it''s'".into(),
            comment: if engine == Engine::Sqlite {
                String::new()
            } else {
                "What it's called".into()
            },
            ..ColumnDraft::default()
        };
        let size = ColumnDraft {
            name: "size".into(),
            type_name: "int".into(),
            nullable: true,
            ..ColumnDraft::default()
        };
        let mut actions = vec![
            Action::CreateTable {
                schema: s.clone(),
                name: "tags".into(),
                columns: vec![id, label.clone()],
                primary: vec!["id".into()],
            },
            Action::AddColumn {
                schema: s.clone(),
                table: "tags".into(),
                column: size.clone(),
            },
            Action::ChangeColumn {
                schema: s.clone(),
                table: "tags".into(),
                before: label.clone(),
                column: ColumnDraft {
                    name: "title".into(),
                    ..label.clone()
                },
            },
            Action::CreateIndex {
                schema: s.clone(),
                table: "tags".into(),
                name: "tags_title".into(),
                columns: vec!["title".into(), "size".into()],
                unique: true,
            },
        ];
        if engine != Engine::Sqlite {
            actions.push(Action::ChangeColumn {
                schema: s.clone(),
                table: "tags".into(),
                before: size.clone(),
                column: ColumnDraft {
                    type_name: "bigint".into(),
                    nullable: false,
                    default: "7".into(),
                    ..size.clone()
                },
            });
            actions.push(Action::AddColumn {
                schema: s.clone(),
                table: "tags".into(),
                column: ColumnDraft {
                    name: "order_id".into(),
                    type_name: if engine == Engine::Postgres {
                        "bigint"
                    } else {
                        "bigint unsigned"
                    }
                    .into(),
                    nullable: true,
                    ..ColumnDraft::default()
                },
            });
            actions.push(Action::AddForeignKey {
                schema: s.clone(),
                table: "tags".into(),
                columns: vec!["order_id".into()],
                to_schema: s.clone(),
                to_table: "orders".into(),
                to_columns: vec!["id".into()],
                on_update: String::new(),
                on_delete: "set null".into(),
            });
        }
        let run = async |lane: &mut cipi_dbclient::Lane, action: &Action| {
            for sql in plan(d, action).unwrap() {
                execute(lane, &sql, &[])
                    .await
                    .unwrap_or_else(|e| panic!("{engine:?}: {sql}: {e}"));
            }
        };
        for action in &actions {
            run(&mut lane, action).await;
        }
        let tags = table(&mut lane, d, &s, "tags").await.unwrap();
        assert!(tags.columns[0].auto);
        assert_eq!(tags.columns[1].name, "title");
        assert!(
            tags.columns[1].default.as_deref().unwrap().contains("it"),
            "{engine:?}"
        );
        assert!(tags
            .indexes
            .iter()
            .any(|i| i.name == "tags_title" && i.unique && i.columns.len() == 2));
        if engine != Engine::Sqlite {
            assert_eq!(
                (tags.columns[2].type_name.as_str(), tags.columns[2].nullable),
                (
                    if engine == Engine::Mariadb {
                        "bigint(20)"
                    } else {
                        "bigint"
                    },
                    false
                )
            );
            assert_eq!(tags.columns[1].comment, "What it's called");
            assert_eq!(tags.foreign_keys[0].on_delete, "SET NULL");
            run(
                &mut lane,
                &Action::DropForeignKey {
                    schema: s.clone(),
                    table: "tags".into(),
                    name: tags.foreign_keys[0].name.clone(),
                },
            )
            .await;
        }
        for action in [
            Action::DropIndex {
                schema: s.clone(),
                table: "tags".into(),
                name: "tags_title".into(),
            },
            Action::DropColumn {
                schema: s.clone(),
                table: "tags".into(),
                name: "title".into(),
            },
            Action::RenameTable {
                schema: s.clone(),
                name: "tags".into(),
                to: "labels".into(),
            },
            Action::Truncate {
                schema: s.clone(),
                name: "labels".into(),
            },
            Action::Drop {
                schema: s.clone(),
                name: "labels".into(),
                kind: "table".into(),
            },
            Action::Drop {
                schema: s.clone(),
                name: "paid".into(),
                kind: "view".into(),
            },
        ] {
            run(&mut lane, &action).await;
        }
        if engine != Engine::Sqlite {
            run(
                &mut lane,
                &Action::CreateDatabase {
                    name: "cipi_test_x`\"y".into(),
                },
            )
            .await;
            run(
                &mut lane,
                &Action::DropDatabase {
                    name: "cipi_test_x`\"y".into(),
                },
            )
            .await;
        }
        if d == Dialect::Postgres {
            run(
                &mut lane,
                &Action::CreateSchema {
                    name: "extra".into(),
                },
            )
            .await;
            run(
                &mut lane,
                &Action::DropSchema {
                    name: "extra".into(),
                },
            )
            .await;
        }
    }
}

#[tokio::test]
#[ignore = "needs servers"]
async fn a_script_gives_a_result_for_each_statement() {
    for engine in SQL {
        let (client, _) = shop(engine, "script").await;
        let d = client.dialect();
        let mut lane = client.lane("t", "").await.unwrap();
        let text = "SELECT * FROM orders; UPDATE orders SET note = 'x' WHERE id < 3; SELECT nope; SELECT 1";
        let statements: Vec<String> = script::read(d, text).into_iter().map(|s| s.sql).collect();
        let ran = script::run(&mut lane, d, &statements, 2).await;
        assert_eq!(ran.outcomes.len(), 3, "{engine:?}: it stops at the failure");
        assert!(ran.outcomes[0].sets[0].more && ran.outcomes[0].sets[0].rows.len() == 2);
        assert_eq!(ran.outcomes[1].done.affected, Some(2), "{engine:?}");
        assert_eq!(ran.outcomes[2].error.as_ref().unwrap().code, "server");
        for measure in [false, true] {
            let sql =
                script::explain(engine, "SELECT * FROM orders WHERE id = 1", measure).unwrap();
            assert!(
                !fetch(&mut lane, &sql, &[]).await.unwrap().is_empty(),
                "{engine:?}"
            );
        }
        if matches!(engine, Engine::Mysql | Engine::Mariadb) {
            let ran = script::run(
                &mut lane,
                d,
                &["CALL totals(1)".into(), "USE mysql".into()],
                5,
            )
            .await;
            assert_eq!(
                ran.outcomes[0].sets.len(),
                2,
                "{engine:?}: every result of a procedure"
            );
            assert_eq!(ran.database.as_deref(), Some("mysql"));
        }
    }
}
