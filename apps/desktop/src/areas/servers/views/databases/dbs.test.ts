import { describe, expect, it } from "vitest";

import { size } from "../../lib/format";
import { dumpProblem, megabytes, nameProblem, pathProblem, pick, realOnes } from "./dbs";

const all = [
  { name: "shop", engine: "mariadb", user: "shop", size: "842.17 MB", app: "shop" },
  { name: "analytics", engine: "mariadb", user: "stats", size: "1.93 GB", app: null },
  { name: "api", engine: "pgsql", user: "api", size: "900 KB", app: "shopapi" },
];

describe("the databases of a server", () => {
  it("leaves out what a client said while listing them", () => {
    expect(realOnes([...all, { name: "mysql: [Warning] Using a password on the command line interface can be insecure." }, { name: "WARNING: no" }])).toHaveLength(3);
  });

  it("orders by what they weigh, whatever the unit", () => {
    expect(pick(all, { engine: "all", search: "", by: "size" }).map((db) => db.name)).toEqual(["analytics", "shop", "api"]);
    expect(megabytes({ name: "x", size: "12 MB", size_mb: 11.5 })).toBe(11.5);
  });

  it("finds one by its app or its user", () => {
    expect(pick(all, { engine: "all", search: "stats", by: "name" }).map((db) => db.name)).toEqual(["analytics"]);
    expect(pick(all, { engine: "mariadb", search: "shopapi", by: "name" })).toEqual([]);
  });

  it("checks names, paths and dumps before the server does", () => {
    expect(nameProblem("shop", ["shop"])).toContain("already");
    expect(nameProblem("My-db", [])).toContain("small letters");
    expect(pathProblem("/home/cipi/backups/shop_2026.sql.gz")).toBeNull();
    expect(pathProblem("backups/shop.sql")).not.toBeNull();
    const limits = { max_size: 1024 * 1024 };
    expect(dumpProblem({ name: "shop.zip", size: 10 }, limits, size)).toBe("Only .sql and .sql.gz files can be restored.");
    expect(dumpProblem({ name: "shop.sql", size: 2 * 1024 * 1024 }, limits, size)).toContain("the server takes 1 MB at most");
    expect(dumpProblem({ name: "shop.SQL.gz", size: 10 }, limits, size)).toBeNull();
  });
});
