import { describe, expect, it } from "vitest";

import { groupConnections, matchesConnection, recentConnections, savedAs } from "./list";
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
    expect(matchesConnection(web, "shop WEB", "Shop")).toBe(true);
    expect(matchesConnection(web, "eu cipi")).toBe(true);
    expect(matchesConnection(web, "web staging")).toBe(false);
  });

  it("finds an address as it is written, and an environment by its name", () => {
    expect(matchesConnection(web, "cipi@web.example.com")).toBe(true);
    expect(matchesConnection(web, "root@web.example.com")).toBe(false);
    expect(matchesConnection(web, "production")).toBe(true);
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
    connection("d", { project_id: "blog", favorite: true }),
  ];
  const names = (id: string | null): string | undefined => ({ shop: "Shop", blog: "Blog" })[id ?? ""];

  it("has favourites, then projects in order, then those without one, each once", () => {
    const groups = groupConnections(list, names);
    expect(groups.map((g) => [g.label, g.items.map((c) => c.name)])).toEqual([
      ["Favourites", ["d"]],
      ["Blog", ["c"]],
      ["Shop", ["b"]],
      ["No project", ["a"]],
    ]);
  });

  it("does not speak of projects when there are none", () => {
    expect(groupConnections([connection("a")], names).map((g) => g.label)).toEqual(["Connections"]);
  });

  it("keeps a connection whose project is gone", () => {
    expect(groupConnections([connection("a", { project_id: "lost" })], names)).toHaveLength(1);
  });
});

describe("recentConnections", () => {
  it("has the last used first, and not those never used", () => {
    const list = [connection("a", { last_used_at: 1 }), connection("b", { last_used_at: 9 }), connection("c")];
    expect(recentConnections(list).map((c) => c.name)).toEqual(["b", "a"]);
    expect(recentConnections(list, 1)).toHaveLength(1);
  });
});
