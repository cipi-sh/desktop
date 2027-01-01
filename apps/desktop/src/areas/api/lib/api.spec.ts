import { describe, expect, it } from "vitest";

import type { Exchange } from "../backend";

import { read } from "./bring";
import { capture, runChecks } from "./checks";
import { copyOf, emptyBody, emptyWorkspace, foldersAbove, move, newCollection, newEnvironment, newFolder, newRequest, pair, seal, unseal, type Workspace } from "./model";
import { build, pathNames, splitUrl, type Options } from "./send";
import { snippet } from "./snippets";
import { valueAt } from "./values";
import { fill, fillJson, scopeOf } from "./variables";

const options: Options = { inherited: { type: "none" }, follow: true, insecure: false, timeout: null };
const scope = scopeOf(
  newCollection("Shop", { variables: [{ name: "base_url", value: "https://shop.test/{{version}}", secret: false }, { name: "version", value: "v1", secret: false }, { name: "who", value: "one", secret: false }] }),
  newEnvironment("Here", [{ name: "who", value: 'two "quotes"', secret: false }, { name: "empty", value: "", secret: false }]),
);

describe("variables", () => {
  it("uses the environment before the collection, and variables in variables", () => {
    const missing = new Set<string>();
    expect(fill("{{base_url}}/{{ who }}/{{nope}}{{empty}}", scope, missing)).toBe('https://shop.test/v1/two "quotes"/{{nope}}');
    expect([...missing]).toEqual(["nope", "empty"]);
    expect(fill("{{$guid}}", scope)).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("does not go round in circles", () => {
    const round = scopeOf(newCollection("", { variables: [{ name: "a", value: "{{b}}", secret: false }, { name: "b", value: "{{a}}", secret: false }] }), null);
    expect(fill("{{a}}", round)).toMatch(/^\{\{[ab]\}\}$/);
  });
  it("keeps JSON whole", () => {
    expect(JSON.parse(fillJson('{"a": "{{who}}", "b\\"": {{version_number}}}'.replace("{{version_number}}", "1"), scope))).toEqual({ a: 'two "quotes"', 'b"': 1 });
  });
});

describe("what goes out", () => {
  it("fills the path, the query, the authorization and the body", () => {
    const r = newRequest({
      method: "POST", url: "{{base_url}}/users/:id/posts", path: [pair("id", "a/b")], query: [pair("q", "x y&z"), { ...pair("off", "1"), on: false }, pair("sort", "a,b")],
      auth: { type: "key", name: "api_key", value: "k", in: "query" }, body: { ...emptyBody(), type: "json", text: '{"a":1}' },
    });
    const { ask, missing } = build(r, scope, options);
    expect(missing).toEqual([]);
    expect(ask.url).toBe("https://shop.test/v1/users/a%2Fb/posts?q=x%20y%26z&sort=a,b&api_key=k");
    expect(ask.headers).toEqual([["Content-Type", "application/json"]]);
  });
  it("signs in as the collection does, unless the request says otherwise", () => {
    const inherited = { ...options, inherited: { type: "basic", username: "ada", password: "pa:ss" } as const };
    expect(build(newRequest({ url: "https://a.b" }), scope, inherited).ask.headers).toEqual([["Authorization", `Basic ${btoa("ada:pa:ss")}`]]);
    expect(build(newRequest({ url: "https://a.b", auth: { type: "none" } }), scope, inherited).ask.headers).toEqual([]);
    expect(build(newRequest({ url: "https://a.b", headers: [pair("authorization", "Mine")] }), scope, inherited).ask.headers).toEqual([["authorization", "Mine"]]);
  });
  it("says which parts of the path have no value, and is not fooled by a port", () => {
    expect(pathNames("http://localhost:8000/a/:id/:slug?x=/:no")).toEqual(["id", "slug"]);
    expect(build(newRequest({ url: "http://localhost:8000/a/:id" }), scope, options).missing).toEqual(["id"]);
  });
  it("moves what is typed after the question mark to the table", () => {
    expect(splitUrl("https://a.b/c?x=1&y=a%20b&z")).toEqual({ url: "https://a.b/c", query: [pair("x", "1"), pair("y", "a b"), pair("z", "")] });
    expect(splitUrl("https://a.b/c").query).toBeNull();
  });
  it("sends forms, files and GraphQL", () => {
    const of = (body: object) => build(newRequest({ method: "POST", url: "https://a.b", body: { ...emptyBody(), ...body } }), scope, options).ask;
    expect(of({ type: "form", fields: [pair("a b", "{{version}}&")] }).body).toBe("a%20b=v1%26");
    expect(of({ type: "multipart", fields: [pair("t", "x"), { ...pair("f", "/tmp/a.png"), file: true }] }).form).toEqual([{ name: "t", value: "x", file: null }, { name: "f", value: "", file: "/tmp/a.png" }]);
    expect(JSON.parse(of({ type: "graphql", text: "{ a }", variables: '{"v":"{{version}}"}' }).body ?? "")).toEqual({ query: "{ a }", variables: { v: "v1" } });
  });
  it.each(["curl", "laravel", "php", "fetch", "python"] as const)("is written for %s", (id) => {
    const { ask } = build(newRequest({ method: "POST", url: "https://a.b/c", headers: [pair("X-It", "it's")], body: { ...emptyBody(), type: "json", text: '{"a":"it\'s"}' } }), scope, options);
    expect(snippet(id, ask)).toMatchSnapshot();
  });
});

const answer = (body: unknown, more: Partial<Exchange> = {}): Exchange => ({
  url: "", hops: [], status: 201, reason: "Created", version: "HTTP/1.1", headers: [["X-Page", "2"]], body: JSON.stringify(body), text: true, transferred: 0, size: 0, cut: false, timing: { first_byte: 1, total: 120 }, certificate: null, binary: null, ...more,
});
describe("what is expected of an answer", () => {
  it("finds values", () => {
    const data = { data: [{ id: 7, "a.b": 1 }, { id: 8 }], token: "x" };
    expect(valueAt(data, "data.0.id")).toBe(7);
    expect(valueAt(data, "$.data[-1].id")).toBe(8);
    expect(valueAt(data, 'data[0]["a.b"]')).toBe(1);
    expect(valueAt(data, "data[*].id")).toEqual([7, 8]);
    expect(valueAt(data, "data.length")).toBe(2);
    expect(valueAt(data, "data.5.id")).toBeUndefined();
    expect(valueAt(data, "constructor")).toBeUndefined();
  });
  it("checks it", () => {
    const check = (kind: "status" | "time" | "header" | "value" | "text", how: "is" | "not" | "has" | "exists" | "missing" | "below" | "above", value = "", at = "") => runChecks([{ kind, how, value, at }], answer({ id: 3, tags: ["a"] }))[0]?.ok;
    expect([check("status", "is", "2xx"), check("status", "is", "200, 201"), check("status", "is", "200"), check("status", "not", "500")]).toEqual([true, true, false, true]);
    expect([check("time", "below", "200"), check("header", "is", "2", "x-page"), check("header", "missing", "", "x-none")]).toEqual([true, true, true]);
    expect([check("value", "is", "3", "id"), check("value", "has", "a", "tags"), check("value", "exists", "", "nope"), check("text", "has", '"id"')]).toEqual([true, true, false, true]);
  });
  it("takes values for what comes after", () => {
    expect(capture([{ from: "value", at: "token", into: "token" }, { from: "header", at: "x-page", into: "page" }, { from: "value", at: "no", into: "lost" }], answer({ token: "abc" }))).toEqual({
      set: [{ name: "token", value: "abc" }, { name: "page", value: "2" }], lost: ["lost"],
    });
  });
});

describe("the collections", () => {
  it("keeps secrets apart, and puts them back", () => {
    const literal = newRequest({ auth: { type: "bearer", token: "abc" }, headers: [pair("X-Api-Key", "k"), pair("Accept", "x")] });
    const byName = newRequest({ auth: { type: "bearer", token: "{{token}}" } });
    const w: Workspace = { ...emptyWorkspace(), loose: [literal], collections: [newCollection("A", { items: [newFolder("F", [byName])], variables: [{ name: "token", value: "s3", secret: true }, { name: "url", value: "u", secret: false }] })] };
    const sealed = seal(w);
    expect(Object.values(sealed.secrets).sort()).toEqual(["abc", "k", "s3"]);
    expect(JSON.stringify(sealed.workspace)).not.toMatch(/abc|s3/);
    expect(JSON.stringify(sealed.workspace)).toContain("{{token}}");
    expect(sealed.workspace.has_secrets).toBe(true);
    const { has_secrets: _, ...back } = JSON.parse(JSON.stringify(sealed.workspace)) as Workspace & { has_secrets: boolean };
    expect(unseal(back, sealed.secrets)).toEqual(w);
  });
  it("moves what is in them, but not a folder into itself", () => {
    const [a, b] = [newRequest({ name: "a" }), newRequest({ name: "b" })];
    const inner = newFolder("inner");
    const outer = newFolder("outer", [inner, a]);
    const items = [outer, b];
    expect(move(items, outer.id, inner.items, null)).toBe(false);
    expect(move(items, b.id, outer.items, a.id)).toBe(true);
    expect(outer.items.map((i) => i.name)).toEqual(["inner", "b", "a"]);
    expect(foldersAbove(items, a.id).map((f) => f.name)).toEqual(["outer"]);
    expect(copyOf(outer).items[1]?.id).not.toBe(b.id);
  });
});

describe("what is brought in", () => {
  it("reads a curl command", async () => {
    const got = await read(`curl -X POST 'https://api.example.com/v1/users?page=2' -H 'Authorization: Bearer abc' -H 'Content-Type: application/json' --data '{"a":1}' --proto-default https`, "");
    expect(got).toMatchObject({ kind: "request", request: { method: "POST", url: "https://api.example.com/v1/users", query: [{ name: "page", value: "2" }], headers: [], auth: { type: "bearer", token: "abc" }, body: { type: "json", text: '{\n  "a": 1\n}' } } });
    expect(await read("curl https://a.b -F 'photo=@/tmp/a.png;type=image/png' -F title=Hi", "")).toMatchObject({ request: { method: "POST", body: { type: "multipart", fields: [{ name: "photo", value: "/tmp/a.png", file: true }, { name: "title", value: "Hi" }] } } });
  });
  it("tells an address from the rest", async () => {
    expect(await read("shop.test", "")).toEqual({ kind: "address", url: "https://shop.test" });
    expect(await read("http://localhost:8000/docs", "")).toEqual({ kind: "address", url: "http://localhost:8000/docs" });
    await expect(read("just some words", "")).rejects.toThrow("It takes OpenAPI");
    await expect(read('{"a":1}', "")).rejects.toThrow("It takes OpenAPI");
  });
});
