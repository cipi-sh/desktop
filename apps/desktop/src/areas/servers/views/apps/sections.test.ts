import { describe, expect, it } from "vitest";

import { appType, isOctane, typeLabel, type App } from "./app";
import { sectionsOf } from "./sections";

const names = (app: Partial<App>): string[] => sectionsOf({ app: "shop", ...app }).flatMap((g) => g.sections.map((s) => s.name));

describe("what an app is", () => {
  it.each([
    [{}, "laravel", "Laravel"],
    [{ framework: "laravel-rust", node: true }, "laravel-rust", "Laravel Rust"],
    [{ node: "true" }, "node", "Node"],
    [{ custom: true }, "custom", "Custom PHP"],
    [{ custom: true, framework: "wordpress" }, "wordpress", "WordPress"],
    [{ framework: "something-new" }, "laravel", "Laravel"],
  ])("%o is %s", (app, type, label) => {
    expect(appType({ app: "shop", ...app })).toBe(type);
    expect(typeLabel({ app: "shop", ...app })).toBe(label);
  });

  it("reads Octane however it is written", () => {
    for (const octane of [true, "swoole", "frankenphp"]) expect(isOctane({ app: "shop", octane })).toBe(true);
    for (const octane of [false, null, undefined, "", "none", "false"]) expect(isOctane({ app: "shop", octane })).toBe(false);
  });
});

describe("the sections of an app", () => {
  it("shows Laravel its own", () => {
    const laravel = names({ repository: "git@github.com:acme/shop.git" });
    expect(laravel).toEqual(expect.arrayContaining(["artisan", "serverless", "env", "php", "previews"]));
    expect(laravel).not.toContain("wordpress");
    expect(laravel).not.toContain("octane");
  });

  it("leaves PHP out of a Node app", () => {
    const node = names({ node: true, repository: "git@github.com:acme/web.git" });
    for (const php of ["php", "cache", "authjson", "artisan"]) expect(node).not.toContain(php);
    expect(node).toContain("env");
  });

  it("offers no preview of a preview, nor of an app without a repository", () => {
    expect(names({ repository: "x", preview_of: "shop" })).not.toContain("previews");
    expect(names({})).not.toContain("previews");
  });

  it("offers WordPress to a custom app, which may be one", () => {
    expect(names({ custom: true })).toContain("wordpress");
    expect(names({ custom: true })).not.toContain("env");
  });
});
