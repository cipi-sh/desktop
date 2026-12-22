import { describe, expect, it } from "vitest";

import { groupConnections, matchesConnection, savedAs } from "./list";
import type { Connection } from "./useSsh";

const connection = (name: string, extra: Partial<Connection> = {}): Connection =>
  ({
    id: name,
    name,
    host: `${name}.example.com`,
    port: 22,
    username: "cipi",
    project_id: null,
    folder: "",
    tags: [],
    favorite: false,
    environment: "none",
    last_used_at: null,
    ...extra,
  }) as unknown as Connection;

describe("matchesConnection", () => {
  const web = connection("web", { tags: ["eu"], environment: "production", favorite: true });

  it("wants every word, wherever it is", () => {
    expect(matchesConnection(web, "all", "shop WEB", "Shop")).toBe(true);
    expect(matchesConnection(web, "all", "eu cipi")).toBe(true);
    expect(matchesConnection(web, "all", "web staging")).toBe(false);
  });

  it("finds an address as it is written", () => {
    expect(matchesConnection(web, "all", "cipi@web.example.com")).toBe(true);
    expect(matchesConnection(web, "all", "root@web.example.com")).toBe(false);
  });

  it("applies the filter first", () => {
    expect(matchesConnection(web, "favourites", "")).toBe(true);
    expect(matchesConnection(web, "production", "")).toBe(true);
    expect(matchesConnection(web, "recent", "")).toBe(false);
  });
});

describe("savedAs", () => {
  const list = [connection("web"), connection("db", { port: 2222 })];

  it.each([
    [{ host: "WEB.example.com", username: "cipi" }, "web"],
    [{ host: "db.example.com", username: "cipi", port: 2222 }, "db"],
    [{ host: "db.example.com", username: "cipi" }, undefined],
    [{ host: "web.example.com" }, undefined],
    [null, undefined],
  ])("knows %j as %s", (typed, name) => expect(savedAs(list, typed)?.name).toBe(name));
});

describe("groupConnections", () => {
  const list = [
    connection("a", { last_used_at: 1 }),
    connection("b", { project_id: "shop", last_used_at: 9 }),
    connection("c", { project_id: "blog" }),
  ];
  const names = (id: string | null): string | undefined => ({ shop: "Shop", blog: "Blog" })[id ?? ""];

  it("puts projects in order, and those without one last", () => {
    const groups = groupConnections(list, "all", names);
    expect(groups.map((g) => g.items.map((c) => c.name))).toEqual([["c"], ["b"], ["a"]]);
    expect(groups.slice(0, 2).map((g) => g.label)).toEqual(["Blog", "Shop"]);
  });

  it("lists recent ones by when", () => {
    const used = list.filter((c) => c.last_used_at !== null);
    expect(groupConnections(used, "recent", names).map((g) => g.items.map((c) => c.name))).toEqual([["b", "a"]]);
  });
});
