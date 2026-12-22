import { describe, expect, it } from "vitest";

import { asks, emptyForm, payload, preferredEngine, problems, suggestUser, type AppForm } from "./form";

const form = (more: Partial<AppForm>): AppForm => ({ ...emptyForm(), user: "shop", domain: "Shop.example.com ", repository: "git@github.com:acme/shop.git", php: "8.5", engine: "mariadb", ...more });
const sent = (more: Partial<AppForm>): Record<string, unknown> => payload(form(more), ["mariadb", "pgsql"]);
const base = { user: "shop", domain: "shop.example.com", env: "production", repository: "git@github.com:acme/shop.git" };

describe("the body of a new app", () => {
  it("sends a Laravel app with its engine, and nothing it did not choose", () => {
    expect(sent({})).toEqual({ ...base, php: "8.5", custom: false, engine: "mariadb" });
    expect(sent({ octane: true, branch: " develop ", assets: "npm run build", sharedDirs: "./public/uploads/, var/data", db: "ignored" })).toEqual({
      ...base,
      branch: "develop",
      php: "8.5",
      custom: false,
      engine: "mariadb",
      octane: true,
      node_build: "npm run build",
      shared_dirs: ["public/uploads", "var/data"],
    });
  });

  it("always says the folder of a custom app, and leaves out the repository it lacks", () => {
    expect(sent({ kind: "custom", repository: "", branch: "main", isPublic: true })).toEqual({ user: "shop", domain: "shop.example.com", env: "production", php: "8.5", custom: true, docroot: "/" });
    expect(sent({ kind: "custom", docroot: "dist", db: "site", engine: "pgsql" })).toMatchObject({ docroot: "dist", db: "site", engine: "pgsql" });
  });

  it("sends what the mode of a Node app takes", () => {
    const own = sent({ kind: "node", preset: "next", mode: "ssr", start: "node server.js", output: "dist", health: "/up", recreate: true });
    expect(own).toEqual({ ...base, node: "ssr", framework: "next", start: "node server.js", health_path: "/up", switch: "recreate" });
    const files = sent({ kind: "node", mode: "spa", start: "node server.js", output: "dist", health: "/up", recreate: true });
    expect(files).toEqual({ ...base, node: "spa", output: "dist" });
  });

  it("says only what is off for a compiled app", () => {
    expect(sent({ kind: "laravel-go", engine: "pgsql" })).toEqual({ ...base, framework: "laravel-go", engine: "pgsql" });
    expect(sent({ kind: "laravel-go", queue: false, scheduler: false, ssr: true, goMain: "./cmd/server", noDb: true })).toEqual({
      ...base,
      framework: "laravel-go",
      queue: false,
      scheduler: false,
      ssr: true,
      go_main: "./cmd/server",
      no_db: true,
    });
    expect(sent({ kind: "laravel-rust", goMain: "./cmd/server" })).not.toHaveProperty("go_main");
  });

  it("never sends an engine for WordPress, nor one the server lacks", () => {
    expect(sent({ kind: "wordpress", layout: "bedrock", db: "blog" })).toEqual({ ...base, framework: "wordpress", php: "8.5", docroot: "web", db: "blog" });
    expect(payload(form({}), [])).not.toHaveProperty("engine");
  });

  it("sends Symfony's workers only when asked for", () => {
    expect(sent({ kind: "symfony", worker: true, messengerScheduler: true, engine: "pgsql" })).toMatchObject({ framework: "symfony", worker: true, scheduler: true, engine: "pgsql" });
    expect(sent({ kind: "symfony" })).not.toHaveProperty("scheduler");
  });
});

describe("what stops the form", () => {
  const apps = [{ app: "blog", domain: "blog.example.com", aliases: ["Www.blog.example.com"] }];

  it("accepts a complete one", () => {
    expect(problems(form({}), apps)).toEqual({});
    expect(problems(form({ kind: "custom", repository: "" }), apps)).toEqual({});
  });

  it("knows the names and the domains in use", () => {
    expect(problems(form({ user: "blog" }), apps).user).toContain("this name");
    expect(problems(form({ domain: "www.blog.example.com" }), apps).domain).toBe("blog answers on this domain.");
  });

  it("asks for what the type needs", () => {
    expect(problems(form({ repository: "" }), []).repository).toContain("Custom PHP");
    expect(problems(form({ domain: "https://shop.example.com/" }), []).domain).toContain("no https://");
    expect(problems(form({ repository: "git@github.com:a/b.git", isPublic: true }), []).repository).toContain("https://");
    expect(problems(form({ user: "production" }), []).user).toContain("Choose another");
    expect(problems(form({ assets: "npm ci | sh" }), []).assets).toContain("not allowed");
    expect(problems(form({ sharedDirs: "../etc" }), []).sharedDirs).toContain("../etc");
  });

  it("does not check what is not shown", () => {
    expect(problems(form({ kind: "node", php: "", assets: "bad |", goMain: "bad" }), [])).toEqual({});
    expect(problems(form({ kind: "symfony", noDb: true, db: "Not valid" }), [])).toEqual({});
  });
});

it("asks for a database the way each type has it", () => {
  expect(asks(form({ kind: "laravel" })).engine).toBe(true);
  expect(asks(form({ kind: "node" })).engine).toBe(false);
  expect(asks(form({ kind: "node", db: "web" })).engine).toBe(true);
  expect(asks(form({ kind: "symfony", noDb: true })).engine).toBe(false);
});

it("names an app after its repository", () => {
  expect(suggestUser("git@github.com:acme/my-shop.git")).toBe("myshop");
  expect(suggestUser("https://github.com/acme/2026-site")).toBe("site");
  expect(suggestUser("git@github.com:acme/api.git")).toBe("");
  expect(suggestUser("")).toBe("");
});

it("prefers PostgreSQL for a compiled app only", () => {
  const engines = [{ engine: "mariadb", default: true }, { engine: "pgsql" }];
  expect(preferredEngine("laravel", engines)).toBe("mariadb");
  expect(preferredEngine("laravel-rust", engines)).toBe("pgsql");
  expect(preferredEngine("laravel-rust", [{ engine: "mariadb" }])).toBe("mariadb");
  expect(preferredEngine("laravel", [])).toBe("");
});
