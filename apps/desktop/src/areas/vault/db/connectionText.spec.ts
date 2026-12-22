import { describe, expect, it } from "vitest";

import { readConnections, readEnv } from "./connectionText";

const one = (text: string) => {
  const found = readConnections(text);
  expect(found, text).toHaveLength(1);
  return found[0]!;
};

describe("readConnections, from a URL", () => {
  it.each([
    [
      "mysql://shop:s%40cret@db.example.com/harbour",
      { engine: "mysql", host: "db.example.com", port: 3306, username: "shop", password: "s@cret", database: "harbour" },
    ],
    [
      "postgres://shop:p@ss/w@rd@db.example.com:6432/shop?sslmode=verify-full",
      { engine: "postgres", host: "db.example.com", port: 6432, username: "shop", password: "p@ss/w@rd", database: "shop", tls: "verify" },
    ],
    ["postgresql://db.example.com?sslmode=disable", { engine: "postgres", host: "db.example.com", port: 5432, database: "", tls: "off" }],
    ["mariadb://root@[::1]:3307/shop", { engine: "mariadb", host: "::1", port: 3307, username: "root", password: "", database: "shop" }],
    ["rediss://:hunter2@cache.example.com:6380/2", { engine: "redis", host: "cache.example.com", port: 6380, username: "", password: "hunter2", database: "2", tls: "verify" }],
    ["valkey://cache.example.com", { engine: "redis", host: "cache.example.com", port: 6379, database: "0" }],
    ["sqlite:///home/me/shop.sqlite", { engine: "sqlite", path: "/home/me/shop.sqlite" }],
    ["mysql://root@db.example.com/a?env=production", { engine: "mysql", host: "db.example.com", port: 3306, username: "root", password: "", database: "a", environment: "production" }],
  ])("%s", (text, data) => {
    expect(one(text).data).toEqual(data);
  });

  it("takes the inner half of a link through SSH, and says so", () => {
    const read = one("mysql+ssh://deploy@web.example.com:22/shop:secret@127.0.0.1:3306/harbour?name=Shop");
    expect(read.data).toMatchObject({ host: "127.0.0.1", username: "shop", password: "secret", database: "harbour" });
    expect(read.name).toBe("Shop");
    expect(read.notes[0]).toContain("SSH");
  });

  it("does not take other text for a connection", () => {
    for (const text of ["", "https://example.com/a", "hello", "APP_NAME=Shop"]) {
      expect(readConnections(text), text).toEqual([]);
    }
  });
});

describe("readConnections, from a .env", () => {
  it("reads the database and Redis of a Laravel project", () => {
    const found = readConnections(`
APP_NAME="Harbour Books"
APP_ENV=production

DB_CONNECTION=pgsql
DB_HOST=10.0.0.4
DB_PORT=5432
DB_DATABASE=harbour
DB_USERNAME=harbour
DB_PASSWORD="pa#ss \\"word\\""

REDIS_HOST=tls://cache.example.com
REDIS_PASSWORD=null
REDIS_PORT=6380
`);
    expect(found.map((f) => f.data)).toEqual([
      {
        engine: "postgres", host: "10.0.0.4", port: 5432, database: "harbour", username: "harbour",
        password: 'pa#ss "word"', environment: "production",
      },
      {
        engine: "redis", host: "cache.example.com", port: 6380, username: "", password: "", database: "0",
        tls: "verify", environment: "production",
      },
    ]);
    expect(found[0]!.name).toBe("Harbour Books");
  });

  it("prefers a URL, and asks for the file of a relative SQLite path", () => {
    expect(one("DB_CONNECTION=mysql\nDATABASE_URL=postgres://a@db.example.com/x\nDB_HOST=no").data.engine).toBe("postgres");
    const sqlite = one("DB_CONNECTION=sqlite");
    expect(sqlite.data).toEqual({ engine: "sqlite", path: "" });
    expect(sqlite.notes).toHaveLength(1);
  });

  it("resolves quotes, comments and references", () => {
    const vars = readEnv("A=1 # one\nexport B='x # y'\nC=\"${A}-b\"\nD=\n#E=2");
    expect([...vars]).toEqual([["A", "1"], ["B", "x # y"], ["C", "1-b"], ["D", ""]]);
  });
});
