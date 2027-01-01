import { describe, expect, it } from "vitest";

import { discover, linksIn } from "../discover";
import { emptyBody, newCollection, newFolder, newRequest, pair, requestsOf, type Collection } from "../model";
import { environmentFromPostman, fromPostman, toPostman } from "../postman";
import { apiRoutes, fromRoutes, fromWordPress, plainRoute, readRoutes } from "./others";
import { baseOf, parse, readSpec, refresh, toCollection } from "./read";
import { departures, exampleOf, fieldsOf, typeText } from "./schema";
import { schemaOf, toOpenApi, toYaml } from "./write";

const THREE = `
openapi: 3.1.0
info: { title: Shop, version: "2.1", description: "Orders and **customers**." }
servers: [{ url: "https://{env}.example.com/api", variables: { env: { default: live } } }]
tags: [{ name: Orders, description: What people bought }]
paths:
  /orders:
    parameters: [{ $ref: "#/components/parameters/Page" }]
    get:
      summary: List the orders
      tags: [Orders]
      security: [{ token: [] }]
      parameters: [{ name: status, in: query, required: true, schema: { type: string, enum: [paid, sent] } }]
      responses:
        "200": { description: OK, content: { application/json: { schema: { type: object, required: [data], properties: { data: { type: array, items: { $ref: "#/components/schemas/Order" } } } } } } }
    post:
      operationId: createOrder
      tags: [Orders]
      security: [{ token: [] }]
      requestBody: { content: { application/json: { schema: { $ref: "#/components/schemas/Order" } } } }
      responses: { "201": { description: Created } }
  /orders/{order-id}/file:
    put:
      deprecated: true
      requestBody: { content: { multipart/form-data: { schema: { type: object, properties: { file: { type: string, format: binary }, title: { type: string } } } } } }
      parameters: [{ name: order-id, in: path, required: true, schema: { type: integer } }]
      responses: { "204": { description: Done } }
  /health: { get: { security: [], responses: { "200": { description: OK } } } }
components:
  securitySchemes: { token: { type: http, scheme: bearer } }
  parameters: { Page: { name: page, in: query, schema: { type: integer } } }
  schemas:
    Order:
      type: object
      required: [id, total]
      properties:
        id: { type: integer, readOnly: true }
        total: { type: number, example: 12.5 }
        email: { type: [string, "null"] }
        customer: { allOf: [{ $ref: "#/components/schemas/Customer" }, { type: object, properties: { vip: { type: boolean } } }] }
    Customer: { type: object, properties: { name: { type: string }, orders: { type: array, items: { $ref: "#/components/schemas/Order" } } } }
`;
const three = async () => readSpec(await parse(THREE));
const all = (c: Collection) => [...requestsOf(c.items)];

describe("an OpenAPI file", () => {
  it("is read, with its references", async () => {
    const spec = await three();
    expect(spec).toMatchObject({ title: "Shop", format: "OpenAPI 3.1", version: "2.1", servers: ["https://live.example.com/api"] });
    expect(spec.operations.map((o) => [o.key, o.title, o.auth.type])).toEqual([
      ["GET /orders", "List the orders", "inherit"], ["POST /orders", "Create order", "inherit"], ["PUT /orders/{order-id}/file", "", "none"], ["GET /health", "", "none"],
    ]);
    expect(spec.auth).toEqual({ type: "bearer", token: "{{token}}" });
  });
  it("becomes a collection that can be sent as it is", async () => {
    const c = toCollection(await three(), { source: null, origin: null });
    expect(c.items.map((i) => i.name)).toEqual(["Orders", "orders", "health"]);
    expect(c.variables).toEqual([{ name: "base_url", value: "https://live.example.com/api", secret: false }, { name: "token", value: "", secret: true }]);
    const [list, create, file] = all(c);
    expect(list).toMatchObject({ url: "{{base_url}}/orders", query: [{ name: "page", on: false }, { name: "status", value: "paid", on: true }], checks: [{ kind: "status", value: "200" }], headers: [{ name: "Accept" }] });
    const sent = JSON.parse(create?.body.text ?? "") as Record<string, unknown>;
    expect(sent).toMatchObject({ total: 12.5, email: "ada@example.com", customer: { vip: true, name: "Ada Bianchi" } });
    expect(sent).not.toHaveProperty("id");
    expect(file).toMatchObject({ url: "{{base_url}}/orders/:order-id/file", path: [{ name: "order-id", value: "1" }], body: { type: "multipart", fields: [{ name: "file", file: true }, { name: "title" }] } });
  });
  it("is used on the site it was found on", async () => {
    const spec = await three();
    expect(baseOf({ ...spec, servers: ["http://localhost:8000/api/"] }, "https://shop.test")).toBe("https://shop.test/api");
    expect(baseOf({ ...spec, servers: ["/v1"] }, "https://shop.test")).toBe("https://shop.test/v1");
    expect(baseOf({ ...spec, servers: [] }, "https://shop.test")).toBe("https://shop.test");
    expect(baseOf(spec, "https://shop.test")).toBe("https://live.example.com/api");
  });
  it("says what in an answer is not as it should be", async () => {
    const { root, operations } = await three();
    const schema = operations[0]?.answers[0]?.schema ?? undefined;
    expect(departures(root, schema, { data: [{ id: 1, total: 2, email: null }] })).toEqual([]);
    expect(departures(root, schema, { data: [{ id: "1", email: 3 }] })).toEqual(["data[0].total is missing.", "data[0].id should be integer, and is string.", "data[0].email should be string or null, and is integer."]);
    // PHP writes an empty object as a list.
    expect(departures(root, schema, [])).toEqual([]);
  });
  it("lists the fields for a reader, once around a circle", async () => {
    const { root } = await three();
    const order = { $ref: "#/components/schemas/Order" };
    expect(fieldsOf(root, order).map((f) => `${f.path}: ${f.type}${f.required ? "!" : ""}`)).toEqual(["id: integer!", "total: number!", "email: string or null", "customer: object", "customer.name: string", "customer.orders: list of Order", "customer.vip: boolean"]);
    expect(typeText(root, { type: "array", items: order })).toBe("list of Order");
    expect(exampleOf(root, { $ref: "https://elsewhere/x.json" })).toBeNull();
  });
  it("is read again without losing what was written", async () => {
    const c = toCollection(await three(), { source: null, origin: null });
    const [list, create] = all(c);
    if (!list || !create) throw new Error("none");
    list.query[1]!.value = "sent";
    create.body.text = '{"mine":1}';
    c.items.push(newRequest({ name: "My own" }));
    const next = THREE.replace("/health: { get: {", "/ready: { get: { summary: Ready,").replace("name: status, in: query", "name: state, in: query");
    const done = refresh(c, readSpec(await parse(next)));
    expect(done.added).toEqual(["GET /ready"]);
    expect(done.changed).toEqual(["GET /orders"]);
    expect(done.gone.map((g) => g.name)).toEqual(["GET /health"]);
    expect(list.query.map((q) => [q.name, q.value])).toEqual([["page", "1"], ["status", "sent"], ["state", "paid"]]);
    expect(create.body.text).toBe('{"mine":1}');
    expect(all(c).some((r) => r.name === "My own")).toBe(true);
    expect(refresh(c, readSpec(await parse(next))).changed).toEqual([]);
  });
});

describe("a Swagger 2 file", () => {
  it("is read the same way", () => {
    const spec = readSpec({
      swagger: "2.0", info: { title: "Old", version: "1" }, host: "old.example.com", basePath: "/v2/", schemes: ["http", "https"], securityDefinitions: { k: { type: "apiKey", name: "X-Key", in: "header" } }, security: [{ k: [] }],
      paths: {
        "/pets": { post: { tags: ["pets"], parameters: [{ in: "body", name: "b", schema: { $ref: "#/definitions/Pet" } }], responses: { 200: { description: "ok", schema: { $ref: "#/definitions/Pet" } } } } },
        "/form": { post: { parameters: [{ in: "formData", name: "a", type: "string", required: true }], responses: {} } },
      },
      definitions: { Pet: { type: "object", properties: { name: { type: "string", example: "Rex" } } } },
    });
    const c = toCollection(spec, { source: null, origin: null });
    expect(c.auth).toEqual({ type: "key", name: "X-Key", value: "{{api_key}}", in: "header" });
    expect(c.variables[0]?.value).toBe("https://old.example.com/v2");
    expect(all(c).map((r) => [r.body.type, r.body.text, r.body.fields.map((f) => f.name)])).toEqual([["json", '{\n  "name": "Rex"\n}', []], ["form", "", ["a"]]]);
  });
});

describe("writing OpenAPI", () => {
  it("makes schemas from what was seen", () => {
    expect(schemaOf([{ id: 1, at: "2026-01-31T10:00:00Z", tag: null }, { id: 2.5, tag: "x" }])).toEqual({
      type: "array", items: { type: "object", properties: { id: { type: "number" }, at: { type: "string", format: "date-time" }, tag: { type: ["null", "string"] } }, required: ["id", "tag"] },
    });
  });
  it("can be read back", async () => {
    const r = newRequest({ name: "Change", method: "PUT", url: "{{base_url}}/users/:id", path: [pair("id", "5")], query: [pair("dry", "true", "Only try")], body: { ...emptyBody(), type: "json", text: '{"name":"{{who}}"}' } });
    const c = newCollection("Mine", {
      auth: { type: "bearer", token: "secret-in-place" }, items: [newFolder("Users", [r])],
      variables: [{ name: "base_url", value: "https://a.b/api", secret: false }, { name: "who", value: "Ada", secret: false }, { name: "token", value: "hidden", secret: true }],
    });
    const yaml = await toYaml(toOpenApi(c, () => ({ status: 200, body: '{"ok":true}', mime: "application/json" })));
    expect(yaml).not.toMatch(/hidden|secret-in-place/);
    const spec = readSpec(await parse(yaml));
    expect(spec).toMatchObject({ title: "Mine", servers: ["https://a.b/api"], tags: [{ name: "Users" }] });
    expect(spec.operations[0]).toMatchObject({ key: "PUT /users/{id}", title: "Change", auth: { type: "inherit" }, params: [{ name: "id", in: "path", example: 5 }, { name: "dry", example: true, note: "Only try" }], body: { example: { name: "Ada" } }, answers: [{ status: "200", example: { ok: true } }] });
  });
});

describe("Postman", () => {
  const given = {
    info: { name: "API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" }, variable: [{ key: "url", value: "https://a.b" }], auth: { type: "bearer", bearer: [{ key: "token", value: "{{t}}" }] },
    item: [{ name: "Folder", item: [{
      name: "Login", event: [{ listen: "test", script: { exec: ['pm.test("ok", () => { pm.response.to.have.status(200); });', "pm.environment.set('t', pm.response.json().data.token);", "console.log(1)"] } }, { listen: "prerequest", script: { exec: ["x()"] } }],
      request: { method: "POST", header: [{ key: "A", value: "1", disabled: true }], body: { mode: "raw", raw: "{}", options: { raw: { language: "json" } } }, url: { raw: "{{url}}/login/:id?a=1", query: [{ key: "a", value: "1" }], variable: [{ key: "id", value: "9" }] } },
    }] }],
  };
  it("is read, with what its scripts usually do", () => {
    const { collection, left } = fromPostman(given);
    expect(all(collection)[0]).toMatchObject({
      name: "Login", method: "POST", url: "{{url}}/login/:id", path: [{ name: "id", value: "9" }], query: [{ name: "a" }], headers: [{ name: "A", on: false }], body: { type: "json", text: "{}" }, auth: { type: "inherit" },
      checks: [{ kind: "status", value: "200" }], captures: [{ at: "data.token", into: "t" }],
    });
    expect(left).toEqual(["scripts that run before a request"]);
  });
  it("goes there and back, without secrets", () => {
    const { collection } = fromPostman(given);
    collection.variables.push({ name: "t", value: "s3cret", secret: true });
    const out = toPostman(collection);
    expect(JSON.stringify(out)).not.toContain("s3cret");
    const again = fromPostman(JSON.parse(JSON.stringify(out))).collection;
    const plain = (c: Collection) => all(c).map(({ id: _, ...r }) => r);
    expect(plain(again)).toEqual(plain(collection));
  });
  it("brings environments too", () => {
    expect(environmentFromPostman({ name: "Live", values: [{ key: "a", value: "1", enabled: true }, { key: "b", value: "2", enabled: false }, { key: "c", value: "3", type: "secret" }] })).toMatchObject({ name: "Live", variables: [{ name: "a", secret: false }, { name: "c", secret: true }] });
  });
});

describe("APIs without a file", () => {
  it("reads the routes of WordPress", () => {
    expect(plainRoute("/wp/v2/posts/(?P<parent>[\\d]+)/revisions/(?P<id>[\\d]+)")).toEqual({ path: "/wp/v2/posts/:parent/revisions/:id", names: ["parent", "id"] });
    expect(plainRoute("/wp/v2/plugins/(?P<plugin>[^.\\/]+(?:\\/[^.\\/]+)?)").path).toBe("/wp/v2/plugins/:plugin");
    const c = fromWordPress({ name: "Blog", namespaces: ["wp/v2"], routes: { "/wp/v2": { namespace: "wp/v2", endpoints: [{ methods: ["GET"], args: {} }] }, "/wp/v2/posts": { namespace: "wp/v2", endpoints: [{ methods: ["GET"], args: { page: { type: "integer", default: 1, description: "Page." } } }, { methods: ["POST"], args: { title: { type: "string", required: true } } }] } } }, { base: "https://blog.test/wp-json", site: "blog", source: null });
    expect(all(c).map((r) => [r.method, r.name, r.url, r.auth.type])).toEqual([["GET", "List posts", "{{base_url}}/wp/v2/posts", "inherit"], ["POST", "Add posts", "{{base_url}}/wp/v2/posts", "basic"]]);
  });
  it("reads the routes of Laravel", () => {
    const out = `warning\n${JSON.stringify([
      { method: "GET|HEAD", uri: "api/v1/orders/{order}", name: "api.orders.show", action: "App\\Http\\Controllers\\OrderController@show", middleware: ["api", "Illuminate\\Auth\\Middleware\\Authenticate:sanctum"] },
      { method: "POST", uri: "api/v1/login", name: null, action: "App\\Http\\Controllers\\AuthController@login", middleware: ["api"] }, { method: "GET|HEAD", uri: "/", name: null, action: "Closure", middleware: ["web"] },
      { method: "GET|HEAD", uri: "api/documentation", name: null, action: "X@y", middleware: [] },
    ])}`;
    const c = fromRoutes(apiRoutes(readRoutes(out)), { name: "shop", base: "https://shop.test", site: "shop", source: null });
    expect(all(c).map((r) => [r.method, r.name, r.url, r.auth.type])).toEqual([["GET", "orders.show", "{{base_url}}/api/v1/orders/:order", "inherit"], ["POST", "Login login", "{{base_url}}/api/v1/login", "none"]]);
    expect(c.auth.type).toBe("bearer");
  });
});

describe("finding an API", () => {
  const site = (pages: Record<string, string>, more: object = {}) => ({ get: async (url: string) => (pages[url] === undefined ? { status: 404, body: "", url } : { status: 200, body: pages[url] ?? "", url }), ...more });
  const SPEC = JSON.stringify({ openapi: "3.0.0", info: { title: "Found", version: "1" }, paths: { "/a": { get: { responses: {} } } } });

  it("looks where a reader takes it from", async () => {
    expect(linksIn('<redoc spec-url="../spec.yaml"></redoc><script>SwaggerUIBundle({ urls: [{"url":"https:\\/\\/shop.test\\/docs?api-docs.json","name":"x"}], url: "./a.json" })</script>', "https://shop.test/api/documentation")).toEqual([
      "https://shop.test/spec.yaml", "https://shop.test/docs?api-docs.json", "https://shop.test/api/a.json",
    ]);
    const found = await discover("https://shop.test/reference", site({ "https://shop.test/reference": '<html><div id="swagger-ui"></div><script src="./swagger-initializer.js"></script>', "https://shop.test/swagger-initializer.js": 'url: "/hidden/spec"', "https://shop.test/hidden/spec": SPEC }));
    expect(found).toMatchObject([{ title: "Found", from: "https://shop.test/hidden/spec", count: 1 }]);
  });
  it("prefers what the site serves to the file in the project", async () => {
    const found = await discover("https://shop.test", site({ "https://shop.test/docs/api.json": SPEC }, { read: async (path: string) => (path === "openapi.json" ? SPEC : null) }));
    expect(found.map((f) => f.from)).toEqual(["https://shop.test/docs/api.json"]);
  });
  it("finds a site that has no domain of its own", async () => {
    const found = await discover("http://localhost:8080/~shop.test", site({ "http://localhost:8080/~shop.test/docs/api.json": SPEC }));
    expect(found[0]?.make().variables[0]?.value).toBe("http://localhost:8080/~shop.test");
  });
  it("falls back to the routes", async () => {
    const routes = JSON.stringify([{ method: "GET|HEAD", uri: "api/a", name: null, action: "Closure", middleware: ["api"] }]);
    expect(await discover("https://shop.test", site({}, { artisan: async () => routes }), { name: "shop", laravel: true })).toMatchObject([{ type: "routes", count: 1 }]);
    expect(await discover("https://shop.test", site({}), { name: "shop", laravel: true })).toEqual([]);
  });
});
