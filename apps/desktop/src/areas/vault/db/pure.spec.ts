import { beforeEach, describe, expect, it } from "vitest";

import type { ItemSummary, Project } from "../api";
import type { Column, Found, Job, Objects, SavedQuery } from "./api";
import { questionFor } from "./ask";
import { dropsText } from "./changes";
import { groups, lastUsed } from "./connections";
import { localDatabases } from "./local";
import { complete } from "./filters";
import { clearHistory, readHistory, remember, type Past } from "./history";
import { jobTitle, progressShare, progressText } from "./jobs";
import { recall } from "./remember";
import { shortCount, treeRows } from "./tree";

beforeEach(() => localStorage.clear());

const statement = (sql: string, effect: Found["effect"], danger: string | null = null) => ({ sql, effect, danger });

describe("questions before statements", () => {
  const staging = { name: "Shop staging", environment: "staging" as const };
  const production = { name: "Shop", environment: "production" as const };

  it.each([
    ["a read anywhere", production, [statement("SELECT 1", "read")]],
    ["a write outside production", staging, [statement("UPDATE a SET b = 1 WHERE id = 1", "write")]],
  ])("asks nothing for %s", (_, subject, statements) => {
    expect(questionFor(subject, statements)).toBeNull();
  });

  it("asks for what cannot be undone, and wants the name typed in production", () => {
    const drop = [statement("SELECT 1", "read"), statement("DROP TABLE a", "schema", "drops the table a")];
    expect(questionFor(staging, drop)).toMatchObject({ tone: "danger", lines: ["This drops the table a"] });
    expect(questionFor(staging, drop)).not.toHaveProperty("typeName");
    expect(questionFor(production, drop)).toMatchObject({ title: "Run this on Shop, in production?", typeName: "Shop" });
  });

  it("asks for every write in production, showing only the writes", () => {
    const asked = questionFor(production, [statement("SELECT 1", "read"), statement("UPDATE a SET b = 1 WHERE id = 1", "write")])!;
    expect(asked.title).toBe("Change Shop, in production?");
    expect(asked.lines).toEqual(["UPDATE a SET b = 1 WHERE id = 1"]);
  });
});

describe("what a script takes away", () => {
  it.each([
    [["drops the table a"], "drops the table a"],
    [["drops the table a", "drops the table b"], "drops the tables a and b"],
    [["a", "b", "c", "d", "e"].map((t) => `drops the table ${t}`), "drops the tables a, b, c and 2 more"],
    [["drops the table a", "empties the table b"], "drops the table a and empties the table b"],
  ])("%j", (drops, text) => expect(dropsText(drops)).toBe(text));
});

describe("history", () => {
  const past = (sql: string, database = "shop"): Past => ({ sql, database, at: 1, took_ms: 2, rows: 3 });

  it("is newest first, with each statement once for its database", () => {
    remember("c", [past("SELECT 1"), past("SELECT 2")]);
    remember("c", [past("SELECT 1"), past("SELECT 1", "other")]);
    expect(readHistory("c").map((p) => `${p.database} ${p.sql}`)).toEqual(["other SELECT 1", "shop SELECT 1", "shop SELECT 2"]);
    expect(readHistory("another")).toEqual([]);
    clearHistory("c");
    expect(readHistory("c")).toEqual([]);
  });

  it.each(["CREATE USER a IDENTIFIED BY 'x'", "ALTER ROLE a WITH PASSWORD 'x'", "SET PASSWORD FOR a = 'x'", "auth x", "CONFIG SET requirepass x"])(
    "never keeps %s",
    (sql) => expect(remember("c", [past(sql)])).toEqual([]),
  );

  it("stays short", () => {
    remember("c", Array.from({ length: 300 }, (_, i) => past(`SELECT ${i}`)));
    expect(readHistory("c")).toHaveLength(200);
    expect(readHistory("c")[0]!.sql).toBe("SELECT 299");
  });
});

it("forgets what was kept when it cannot be read", () => {
  localStorage.setItem("a", "{");
  localStorage.setItem("b", '{"width":3}');
  expect(recall(localStorage, "a")).toBeNull();
  expect(recall(localStorage, "none")).toBeNull();
  expect(recall(localStorage, "b")).toEqual({ width: 3 });
});

describe("filters", () => {
  const columns = [{ name: "id" }, { name: "status" }] as Column[];
  it("counts those that say something, for columns that are there", () => {
    const said = complete(
      [
        { column: "id", op: "is", value: "" },
        { column: "id", op: "is", value: "0" },
        { column: "status", op: "null", value: "" },
        { column: "status", op: "empty", value: "" },
        { column: "gone", op: "is", value: "1" },
      ],
      columns,
    );
    expect(said.map((f) => `${f.column} ${f.op} ${f.value}`.trim())).toEqual(["id is 0", "status null", "status empty"]);
  });
});

describe("the schema tree", () => {
  const table = (name: string, kind = "table", schema = "public") => ({ schema, name, kind, rows: 1, size: 1, comment: "" });
  const objects = {
    schemas: ["public"],
    tables: [table("orders"), table("order_10"), table("order_9"), table("sales", "view")],
    routines: [{ schema: "public", name: "next_order", kind: "function", arguments: "" }],
    triggers: [],
  } as unknown as Objects;
  const queries = [{ id: "q", name: "Late orders" }] as SavedQuery[];
  const lines = (...args: Parameters<typeof treeRows>): string[] =>
    treeRows(...args).map((r) => (r.kind === "group" ? `${r.label} ${r.count}${r.folded ? " folded" : ""}` : r.id));

  it("groups tables and views, in the order one counts, with the quiet groups folded", () => {
    expect(lines(objects, queries, "", [])).toEqual([
      "Tables 3", "table:public.order_9", "table:public.order_10", "table:public.orders",
      "Views 1", "table:public.sales",
      "Routines 1 folded",
      "Saved queries 1", "query:q",
    ]);
    expect(lines(objects, [], "", ["tables", "routines"])).toEqual(["Tables 3 folded", "Views 1", "table:public.sales", "Routines 1", "routine:public.next_order()"]);
  });

  it("shows everything found while filtering, folded or not", () => {
    expect(lines(objects, queries, "order", ["tables"])).toEqual([
      "Tables 3", "table:public.order_9", "table:public.order_10", "table:public.orders",
      "Routines 1", "routine:public.next_order()",
      "Saved queries 1", "query:q",
    ]);
  });

  it("has a group for each schema when there are several", () => {
    const two = { ...objects, schemas: ["billing", "public"], tables: [table("payments", "table", "billing"), table("orders")] } as Objects;
    expect(lines(two, [], "", [])).toEqual(["billing 1", "table:billing.payments", "public 1", "table:public.orders", "Routines 1 folded"]);
    expect(lines(two, [], "billing.pay", [])).toEqual(["billing 1", "table:billing.payments"]);
  });

  it.each([[0, "0"], [999, "999"], [1000, "1k"], [3214, "3.2k"], [28_934, "28k"], [2_500_000, "2.5M"]])("writes %i as %s", (n, text) =>
    expect(shortCount(n)).toBe(text),
  );
});

describe("the list of connections", () => {
  const item = (name: string, more: Partial<ItemSummary> = {}): ItemSummary =>
    ({ id: name, kind: "database", name, detail: "db.example.com", engine: "mysql", environment: "none", folder: "", tags: [], favorite: false, project_id: null, last_used_at: null, ...more }) as ItemSummary;
  const projects = [{ id: "p2", name: "Meadow" }, { id: "p1", name: "Harbour" }] as Project[];
  const items = [
    item("b", { project_id: "p1", environment: "staging" }),
    item("a", { project_id: "p1", environment: "production", engine: "postgres" }),
    item("star", { project_id: "p2", favorite: true }),
    item("loose", { tags: ["old"] }),
    item("a password", { kind: "login" as ItemSummary["kind"] }),
  ];
  const shown = (text = "", environment = ""): string[] => groups(items, projects, { text, environment }).map((g) => `${g.label}: ${g.items.map((i) => i.name).join(" ")}`);

  it("puts favourites first, then projects by name, production before staging", () => {
    expect(shown()).toEqual(["Favourites: star", "Harbour: a b", "No project: loose"]);
  });

  it.each([
    ["harbour postgres", "", ["Harbour: a"]],
    ["", "staging", ["Harbour: b"]],
    ["old", "", ["No project: loose"]],
    ["nothing like it", "", []],
  ])("finds %j in %j", (text, environment, expected) => expect(shown(text, environment)).toEqual(expected));

  it("has those used last, the latest first, and not those never used", () => {
    expect(lastUsed(items)).toEqual([]);
    const many = Array.from({ length: 8 }, (_, i) => item(`c${i}`, { last_used_at: i || null }));
    expect(lastUsed(many, 4).map((i) => i.name)).toEqual(["c7", "c6", "c5", "c4"]);
  });
});

it("knows which services of this computer are databases", () => {
  const service = (service: string, port: number, state = "running", selected_version: string | null = "8.4.5") => ({ service, port, state, selected_version });
  const found = localDatabases([service("mysql", 3306), service("redis", 6379, "stopped"), service("mailpit", 1025), service("postgres", 5432, "stopped", null)] as unknown as Parameters<typeof localDatabases>[0]);
  expect(found.map((d) => `${d.id} ${d.running}`)).toEqual(["local:mysql:3306 true", "local:redis:6379 false"]);
});

it("says how far a transfer is", () => {
  const job = (done: number, total: number | null, state = "running") => ({ id: "1", kind: "export", title: "orders", state, progress: { done, total, item: "orders" } }) as unknown as Job;
  expect(progressText(job(12_480, 40_000))).toBe("12,480 of about 40,000 · orders");
  expect(progressText(job(500, 400))).toBe("500 · orders");
  expect(progressShare(job(200, 400))).toBe(0.5);
  expect(progressShare(job(200, null))).toBeNull();
  expect(jobTitle(job(1, 1, "done"))).toBe("Exported orders");
});
