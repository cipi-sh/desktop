import { describe, expect, it } from "vitest";

import type { ItemSummary, Project } from "./api";
import { daysUntil, expiry, filterItems, foldersOf, NO_FILTERS, range, searchItems, sectionItems, shortDetail, sortItems, tagsOf, usernamesOf } from "./lists";

const item = (name: string, more: Partial<ItemSummary> = {}): ItemSummary =>
  ({
    id: name,
    kind: "login",
    name,
    detail: "",
    url: "",
    folder: "",
    project_id: null,
    tags: [],
    favorite: false,
    environment: "none",
    engine: null,
    created_at: 1,
    updated_at: 1,
    last_used_at: null,
    trashed_at: null,
    ...more,
  }) as ItemSummary;
const named = (items: ItemSummary[]): string[] => items.map((i) => i.name);
const projects = new Map([["p", { id: "p", name: "Harbour Books" } as Project]]);

describe("searchItems", () => {
  const items = [
    item("Admin", { detail: "me@harbour.example", tags: ["Shop"] }),
    item("Old shop", { project_id: "p" }),
    item("Shop"),
    item("Router"),
  ];
  it.each([
    ["shop", ["Shop", "Old shop", "Admin"]],
    ["harbour shop", ["Old shop", "Admin"]],
    ["  ", ["Admin", "Old shop", "Shop", "Router"]],
    ["nowhere", []],
  ])("%s", (text, expected) => expect(named(searchItems(items, text, projects)).sort()).toEqual([...expected].sort()));

  it("puts the items called so first", () => {
    expect(named(searchItems(items, "shop", projects))).toEqual(["Shop", "Old shop", "Admin"]);
  });
});

describe("filterItems", () => {
  const items = [
    item("a", { project_id: "p", folder: "Servers/EU", tags: ["Prod"] }),
    item("b", { folder: "Servers", kind: "ssh" }),
    item("c", { folder: "Servers 2" }),
  ];
  it.each([
    [{ project: "p" }, ["a"]],
    [{ project: "" }, ["b", "c"]],
    [{ folder: "Servers" }, ["a", "b"]],
    [{ tag: "prod" }, ["a"]],
    [{ kind: "ssh" as const }, ["b"]],
    [{}, ["a", "b", "c"]],
  ])("%o", (part, expected) => expect(named(filterItems(items, { ...NO_FILTERS, ...part }))).toEqual(expected));
});

describe("order", () => {
  it("sorts names as people do, and the rest newest first", () => {
    const items = [item("Web 10", { updated_at: 3 }), item("web 2", { updated_at: 1 }), item("Atlas", { updated_at: 2, last_used_at: 9 })];
    expect(named(sortItems(items, "name"))).toEqual(["Atlas", "web 2", "Web 10"]);
    expect(named(sortItems(items, "changed"))).toEqual(["Web 10", "Atlas", "web 2"]);
    expect(named(sortItems(items, "used"))).toEqual(["Atlas", "web 2", "Web 10"]);
    expect(named(sectionItems(items, "recent"))).toEqual(["Atlas"]);
  });

  it("picks the rows between two, either way round", () => {
    expect(range(["a", "b", "c", "d"], "c", "a")).toEqual(["a", "b", "c"]);
    expect(range(["a", "b"], "gone", "b")).toEqual(["b"]);
    expect(range(["a", "b"], "a", "gone")).toEqual([]);
  });
});

describe("what completes a field", () => {
  const items = [
    item("a", { detail: "me", tags: ["x", "Shop"], project_id: "p", folder: "Servers/EU" }),
    item("b", { detail: "me", tags: ["shop"], project_id: "p", folder: "Admin" }),
    item("c", { detail: "root", kind: "ssh" }),
  ];
  it("offers the most used first", () => {
    expect(tagsOf(items)).toEqual(["Shop", "x"]);
    expect(usernamesOf(items)).toEqual(["me"]);
    expect(foldersOf(items, "p")).toEqual(["Admin", "Servers", "Servers/EU"]);
    expect(foldersOf(items, null)).toEqual([]);
  });
});

describe("days", () => {
  const now = new Date(2026, 2, 28, 23, 30);
  it.each([
    ["2026-03-28", "Expires today", true, false],
    ["2026-03-29", "Expires tomorrow", true, false],
    ["2026-03-30", "Expires in 2 days", true, false],
    ["2026-04-28", "Expires in 31 days", false, false],
    ["2026-03-27", "Expired yesterday", true, true],
    ["2026-03-20", "Expired 8 days ago", true, true],
  ])("%s", (day, text, soon, past) => expect(expiry(day, now)).toEqual({ text, soon, past }));

  it("counts whole days across a clock change", () => expect(daysUntil("2026-04-04", now)).toBe(7));
});

it("leaves the path out of a token's page and most of a fingerprint", () => {
  expect(shortDetail({ kind: "token", detail: "https://git.example.com/a/b" })).toBe("git.example.com");
  expect(shortDetail({ kind: "ssh_key", detail: "SHA256:Zt8yC5uHnabcdefghij" })).toBe("SHA256:Zt8yC5uHn…");
  expect(shortDetail({ kind: "login", detail: "https://a.example/b" })).toBe("https://a.example/b");
});
