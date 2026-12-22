import { describe, expect, it } from "vitest";

import type { App } from "./app";
import { memoryOf, objectState, pagesProblem, parsePages, parsePaths, pathsProblem } from "./cache/rules";
import { formOf, payloadOf, stepsProblems } from "./deploy/steps";
import { expiry, pemProblems } from "./domains/certificate";
import { changes, consequences, copyOf, editOf, editProblems } from "./edit/form";
import { pathProblem, proxyProblems, targetProblem } from "./routing/rules";

const shop: App = { app: "shop", type: "laravel", domain: "shop.example.com", env: "production", php: "8.4", branch: "main", repository: "git@github.com:acme/shop.git", shared_dirs: [] } as App;

describe("a change of an app", () => {
  it("sends only what is not as it was", () => {
    const form = editOf(shop, null);
    expect(changes(shop, null, form)).toEqual({});
    expect(changes(shop, null, { ...form, php: "8.5", domain: "SHOP.example.com", branch: " develop " })).toEqual({ php: "8.5", branch: "develop" });
    expect(changes(shop, null, { ...form, sharedDirs: "public/uploads" })).toEqual({ shared_dirs: ["public/uploads"] });
  });

  it("does not offer a Node app its PHP, nor an older server what it lacks", () => {
    const docs = { app: "docs", node: true, node_mode: "static", domain: "docs.example.com", branch: "main" } as App;
    expect(changes(docs, null, { ...editOf(docs, null), php: "8.5", sharedDirs: "files", mode: "ssr", start: "node server.js" })).toEqual({ node: "ssr", start: "node server.js" });
  });

  it("minds a new value and leaves the old one alone", () => {
    const odd = { ...shop, branch: "wip..old" } as App;
    expect(editProblems(odd, editOf(odd, null), [])).toEqual({});
    expect(editProblems(shop, { ...editOf(shop, null), domain: "blog.example.com" }, [{ app: "blog", domain: "blog.example.com" } as App]).domain).toContain("blog");
  });

  it("suggests a copy nobody has yet", () => {
    expect(copyOf(shop, [shop])).toEqual({ name: "shopstaging", domain: "staging.shop.example.com" });
    expect(copyOf(shop, [shop, { app: "shopstaging" } as App, { app: "blog", aliases: ["test.shop.example.com"] } as App])).toEqual({ name: "shopcopy", domain: "copy.shop.example.com" });
  });

  it("says what follows", () => {
    expect(consequences(shop, { domain: "new.example.com" })[0]).toContain("shop.example.com stays as an alias");
    expect(consequences(shop, { php: "8.5" })).toEqual(["The site moves to PHP 8.5 at once, without a deploy."]);
  });
});

describe("a certificate of one's own", () => {
  const cert = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----";
  const key = "-----BEGIN PRIVATE KEY-----\nTOPSECRET\n-----END PRIVATE KEY-----";

  it("is checked before it leaves the app, without quoting the key", () => {
    expect(pemProblems({ certificate: cert, key, chain: "" })).toEqual({});
    const swapped = pemProblems({ certificate: key, key: cert, chain: key });
    expect(Object.keys(swapped).sort()).toEqual(["certificate", "chain", "key"]);
    expect(JSON.stringify(swapped)).not.toContain("TOPSECRET");
    expect(pemProblems({ certificate: cert, key: key.replace(/PRIVATE/g, "ENCRYPTED PRIVATE"), chain: "" }).key).toContain("passphrase");
  });

  it("warns in the last month", () => {
    expect([90, 30, 0, -2].map((days_left) => expiry({ days_left }).tone)).toEqual(["ok", "warn", "bad", "bad"]);
  });
});

describe("routing", () => {
  it("does not let an app redirect to itself", () => {
    expect(targetProblem("https://SHOP.example.com/x", ["shop.example.com"])).toContain("round in circles");
    expect(targetProblem("https://new.example.com", ["shop.example.com"])).toBeNull();
    expect(pathProblem("/")).toContain("whole site");
  });

  it("knows an address with a path loses its prefix", () => {
    const proxy = { prefix: "/api/", upstream: "http://127.0.0.1:3000/v1", timeout: "60", strip: false };
    expect(proxyProblems(proxy).upstream).toContain("prefix taken off");
    expect(Object.values(proxyProblems({ ...proxy, strip: true })).filter(Boolean)).toEqual([]);
  });
});

describe("the caches", () => {
  it("reads paths and pages as people paste them", () => {
    expect(parsePaths("cart, /checkout/**\n/cart")).toEqual(["/cart", "/checkout/*"]);
    expect(pathsProblem(["/*"])).toContain("Turn the cache off");
    expect(parsePages("blog/post?utm=1 https://shop.example.com/a/ /blog/*")).toEqual(["/blog/post", "https://shop.example.com/a/", "/blog/*"]);
    expect(pagesProblem(["javascript:alert(1)"])).not.toBeNull();
  });

  it("counts the room for the pages being written", () => {
    expect([memoryOf("64m"), memoryOf("1g")]).toEqual([96, 1280]);
  });

  it("finds the piece that is missing", () => {
    const on = { supported: true, wordpress: true, enabled: true, instance: "running", config: { state: "on" } };
    expect([objectState(null), objectState({ ...on, enabled: false }), objectState({ ...on, instance: "failed" }), objectState({ ...on, dropin: "none" }), objectState({ ...on, dropin: "w3tc" }), objectState({ ...on, dropin: "redis-cache" })]).toEqual(["unsupported", "off", "stopped", "plugin", "other-dropin", "ready"]);
  });
});

describe("the steps of a deploy", () => {
  it("sends what the recipe of the type knows and nothing else", () => {
    const steps = { keep_releases: 5, migrate: true };
    const form = { ...formOf(steps), artisan: "php artisan scout:sync\n\n", keep: "3" };
    expect(payloadOf(form, "wordpress", steps)).toEqual({ keep_releases: 3, predeploy_snapshot: false, node_build: "" });
    expect(payloadOf(form, "laravel", steps)).toMatchObject({ migrate: true, extra_artisan: ["scout:sync"] });
    expect(payloadOf(form, "laravel", steps)).not.toHaveProperty("build_timeout");
    expect(stepsProblems({ ...form, keep: "0", build: "5" }, "laravel", { ...steps, build_timeout: 1800, step_timeout: 300 })).toMatchObject({ keep_releases: "Between 1 and 20.", build_timeout: "Between 60 and 3600 seconds." });
  });
});
