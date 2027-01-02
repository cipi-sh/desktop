import { describe, expect, it } from "vitest";

import type { DiagramColumn, DiagramTable, ForeignKey } from "../api";
import { toPdf, toSvg, within } from "./files";
import { guessed, prefixOf } from "./guess";
import { layout } from "./layout";
import { picture } from "./marks";
import { around, cardOf, chosen, shortType, tiesOf, usual } from "./model";
import { toDbml, toMermaid } from "./words";

const col = (name: string, type_name = "bigint", more: Partial<DiagramColumn> = {}): DiagramColumn => ({ name, type_name, nullable: false, primary: name === "id" || name === "ID", unique: false, comment: "", ...more });
const table = (name: string, ...columns: (string | DiagramColumn)[]): DiagramTable => ({ schema: "", name, kind: "table", comment: "", columns: columns.map((c) => (typeof c === "string" ? col(c) : c)) });
const key = (from: string, column: string, to: string): ForeignKey => ({ name: "", schema: "", table: from, columns: [column], to_schema: "", to_table: to, to_columns: ["id"], on_update: "NO ACTION", on_delete: "CASCADE" });
const said = (links: ForeignKey[]): string[] => links.map((l) => `${l.table}.${l.columns.join()} > ${l.to_table}.${l.to_columns.join()}`);

describe("ties nobody declared", () => {
  it("come from the names, when the types agree", () => {
    const tables = [
      table("users", "id"),
      table("addresses", "id"),
      table("categories", "id", "parent_id"),
      table("orders", "id", "user_id", "billing_address_id", "created_by", col("category_id", "varchar(40)")),
      table("comments", "id", "commentable_id", col("commentable_type", "text"), "authorId"),
      table("authors", col("id", "char(26)")),
      table("profiles", col("user_id", "bigint", { primary: true })),
    ];
    expect(said(guessed(tables, []))).toEqual(["categories.parent_id > categories.id", "orders.user_id > users.id", "orders.billing_address_id > addresses.id", "orders.created_by > users.id"]);
    expect(said(guessed(tables, [key("orders", "user_id", "users")]))).not.toContain("orders.user_id > users.id");
  });
  it("of WordPress are those of its documentation", () => {
    const tables = [
      table("wp_posts", "ID", "post_author", "post_parent"), table("wp_postmeta", col("meta_id", "bigint", { primary: true }), "post_id"),
      table("wp_users", "ID"), table("wp_usermeta", col("umeta_id", "bigint", { primary: true }), "user_id"), table("wp_terms", col("term_id", "bigint", { primary: true })),
      table("wp_comments", col("comment_ID", "bigint", { primary: true }), "comment_post_ID", "user_id", "comment_parent"),
    ];
    expect(prefixOf(tables.map((t) => t.name))).toBe("wp_");
    expect(said(guessed(tables, []))).toEqual([
      "wp_posts.post_author > wp_users.ID", "wp_posts.post_parent > wp_posts.ID", "wp_postmeta.post_id > wp_posts.ID", "wp_usermeta.user_id > wp_users.ID",
      "wp_comments.comment_post_ID > wp_posts.ID", "wp_comments.user_id > wp_users.ID", "wp_comments.comment_parent > wp_comments.comment_ID",
    ]);
  });
});

const shop = { tables: [table("customers", "id", col("email", "varchar(190)", { unique: true })), table("orders", "id", col("customer_id", "bigint", { nullable: true })), table("lines", "id", "order_id"), table("log", "line"), { ...table("paid", "id"), kind: "view" as const }], links: [key("orders", "customer_id", "customers"), key("lines", "order_id", "orders")], cut: false };

describe("the drawing", () => {
  const ties = tiesOf(shop, true);
  const names = (o: Partial<ReturnType<typeof usual>>): string[] => chosen(shop, ties, { ...usual(), ...o }).map((t) => t.name);

  it("has what was chosen", () => {
    expect(names({})).toEqual(["customers", "orders", "lines", "log"]);
    expect(names({ loose: false, views: true })).toEqual(["customers", "orders", "lines", "paid"]);
    expect(names({ hidden: ["orders"] })).toEqual(["customers", "lines", "log"]);
    expect(names({ around: ["customers"] })).toEqual(["customers", "orders"]);
    expect([...around(["customers"], ties, 2)]).toEqual(["customers", "orders", "lines"]);
  });

  it("puts what is pointed at first, and nothing over anything", () => {
    const cards = shop.tables.map((t) => cardOf(t, ties, "all", false));
    const at = layout(cards, ties.map((t) => [t.from, t.to]));
    const [customers, orders, lines] = ["customers", "orders", "lines"].map((id) => at.get(id)![0]);
    expect(customers! < orders! && orders! < lines!).toBe(true);
    for (const a of cards) {
      for (const b of cards) {
        if (a === b) continue;
        const [[ax, ay], [bx, by]] = [at.get(a.id)!, at.get(b.id)!];
        expect(ax < bx + b.w && bx < ax + a.w && ay < by + b.h && by < ay + a.h, `${a.id} over ${b.id}`).toBe(false);
      }
    }
  });

  it("keeps going with tables that point at each other, and at themselves", () => {
    const cards = ["a", "b", "c"].map((id) => ({ id, w: 100, h: 50 }));
    expect(layout(cards, [["a", "b"], ["b", "a"], ["c", "c"]]).size).toBe(3);
  });

  it("shows only the keys when asked, and says how many more there are", () => {
    const card = cardOf(shop.tables[0]!, ties, "keys", false);
    expect(card.lines.map((l) => l.name)).toEqual(["id"]);
    expect(card.more).toBe(1);
  });

  it("writes types as short as they can be", () => {
    expect(["tinyint(1)", "bigint unsigned", "enum('a','b')", "timestamp(0) without time zone", "character varying(190)"].map(shortType)).toEqual(["boolean", "bigint", "enum", "timestamp(0)", "varchar(190)"]);
  });
});

describe("out of the app", () => {
  const ties = tiesOf(shop, false);
  const cards = chosen(shop, ties, usual()).map((t) => cardOf({ ...t, name: t.name === "log" ? "log <b>&(è)" : t.name }, ties, "all", false));
  const at = layout(cards, ties.map((t) => [t.from, t.to]));
  for (const c of cards) [c.x, c.y] = at.get(c.id)!;
  const { marks, bounds } = picture(cards, ties);

  it("is an SVG without what a name could bring in", () => {
    const svg = toSvg(marks, bounds, "shop");
    expect(new DOMParser().parseFromString(svg, "image/svg+xml").querySelector("parsererror")).toBeNull();
    expect(svg).toContain("log &lt;b&gt;&amp;(è)");
    expect(svg).not.toContain("var(");
  });

  it("is a PDF whose table of contents is right", () => {
    const text = String.fromCharCode(...toPdf(marks, bounds, "shop"));
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe("xref");
    [...text.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].forEach(([, offset], i) => expect(text.slice(Number(offset)).startsWith(`${i + 1} 0 obj`)).toBe(true));
    const [, length, body] = /\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/.exec(text)!;
    expect(body).toHaveLength(Number(length));
    expect(text).toContain("log <b>&\\050\\350\\051");
  });

  it("knows what is on a sheet", () => {
    const box = { is: "box", x: 10, y: 10, w: 20, h: 20 } as const;
    expect([within(box, [0, 0, 12, 12]), within(box, [40, 0, 10, 10]), within({ is: "way", d: "M0 0L100 100", line: "tie", width: 1 }, [40, 0, 10, 10])]).toEqual([true, false, true]);
  });

  it("is Mermaid and DBML", () => {
    const mermaid = toMermaid(cards.slice(0, 3), ties);
    expect(mermaid).toContain('customers |o--o{ orders : "customer_id"');
    expect(mermaid).toContain("    varchar(190) email UK");
    const dbml = toDbml(cards.slice(0, 3), ties);
    expect(dbml).toContain("  email varchar(190) [not null, unique]");
    expect(dbml).toContain("Ref: orders.customer_id > customers.id [delete: cascade]");
  });
});
