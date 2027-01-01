/*
 * Fixtures for the API area: see ../mock.js. `crm` describes its API with
 * OpenAPI, `blog` and `marketing` are WordPress, and everything else answers 404.
 */
(() => {
  const shot = { ...Object.fromEntries(new URLSearchParams(location.search)), ...globalThis.__SHOT };
  const wait = (time) => new Promise((done) => setTimeout(done, time));
  const now = () => Date.now();
  const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
  const json = (schema, example) => ({ "application/json": { schema, ...(example ? { example } : {}) } });
  const list = (name) => ({ type: "object", required: ["data", "meta"], properties: { data: { type: "array", items: ref(name) }, meta: { type: "object", properties: { page: { type: "integer" }, total: { type: "integer" } } } } });
  const one = (name) => ({ type: "object", required: ["data"], properties: { data: ref(name) } });
  const PAGE = { name: "page", in: "query", schema: { type: "integer", example: 1 } };
  const ID = { name: "customer", in: "path", required: true, description: "The id of the customer.", schema: { type: "integer", example: 12 } };
  const SPEC = {
    openapi: "3.1.0",
    info: { title: "CRM API", version: "1.4.0", description: "Customers and orders of the CRM. Sign in with `POST /login`, then send the token with every request." },
    servers: [{ url: "http://localhost/api" }],
    tags: [{ name: "Customers", description: "People and companies that buy." }, { name: "Orders", description: "What they bought." }],
    security: [{ token: [] }],
    paths: {
      "/login": { post: { tags: ["Sign-in"], summary: "Sign in", security: [], requestBody: { content: json({ type: "object", required: ["email", "password"], properties: { email: { type: "string", format: "email", example: "ada@example.com" }, password: { type: "string", example: "password" } } }) }, responses: { 200: { description: "A token that lasts a day.", content: json({ type: "object", properties: { token: { type: "string" }, expires_at: { type: "string", format: "date-time" } } }) }, 422: { description: "Wrong e-mail or password." } } } },
      "/customers": {
        get: { tags: ["Customers"], summary: "List customers", description: "The newest first, twenty a page.", parameters: [PAGE, { name: "status", in: "query", description: "Only those with this status.", schema: { type: "string", enum: ["lead", "active", "lost"] } }], responses: { 200: { description: "A page of customers.", content: json(list("Customer")) }, 401: { description: "The token is missing, or it ended." } } },
        post: { tags: ["Customers"], summary: "Add a customer", requestBody: { content: json(ref("NewCustomer")) }, responses: { 201: { description: "The customer.", content: json(one("Customer")) }, 422: { description: "Something is missing or wrong." } } },
      },
      "/customers/{customer}": {
        get: { tags: ["Customers"], summary: "Show a customer", parameters: [ID], responses: { 200: { description: "The customer.", content: json(one("Customer")) }, 404: { description: "There is no such customer." } } },
        delete: { tags: ["Customers"], summary: "Remove a customer", parameters: [ID], responses: { 204: { description: "Removed." } } },
      },
      "/orders": { get: { tags: ["Orders"], summary: "List orders", parameters: [PAGE], responses: { 200: { description: "A page of orders.", content: json(list("Order")) } } } },
      "/orders/{order}": { get: { tags: ["Orders"], summary: "Show an order", parameters: [{ name: "order", in: "path", required: true, schema: { type: "string", example: "2026-0142" } }], responses: { 200: { description: "The order.", content: json(one("Order")) } } } },
    },
    components: {
      securitySchemes: { token: { type: "http", scheme: "bearer" } },
      schemas: {
        NewCustomer: { type: "object", required: ["name", "email"], properties: { name: { type: "string", description: "As it is written on invoices.", example: "Ada Bianchi" }, email: { type: "string", format: "email" }, status: { type: "string", enum: ["lead", "active", "lost"], example: "lead" } } },
        Customer: { type: "object", required: ["id", "name", "email", "status", "created_at"], properties: { id: { type: "integer" }, name: { type: "string", description: "As it is written on invoices." }, email: { type: "string", format: "email" }, status: { type: "string", enum: ["lead", "active", "lost"] }, orders_count: { type: "integer" }, created_at: { type: "string", format: "date-time" } } },
        Order: { type: "object", required: ["number", "total", "customer"], properties: { number: { type: "string" }, total: { type: "number", description: "With taxes, in euro." }, paid: { type: "boolean" }, customer: ref("Customer") } },
      },
    },
  };

  const pair = (name, value, more = {}) => ({ name, value, on: true, ...more });
  const body = (text) => ({ type: text ? "json" : "none", text: text ?? "", variables: "", fields: [], file: "" });
  const request = (id, name, method, path, more = {}) => ({ kind: "request", id, name, method, url: `{{base_url}}${path}`, path: [], query: [], headers: [pair("Accept", "application/json")], auth: { type: "inherit" }, body: body(), checks: [{ kind: "status", at: "", how: "is", value: "200" }], captures: [], note: "", operation: `${method} ${path.replace(/:(\w+)/g, "{$1}")}`, ...more });
  const folder = (id, name, note, items) => ({ kind: "folder", id, name, note, items });
  const COLLECTION = {
    id: "crm-api", name: "CRM API", note: SPEC.info.description, site: "crm", auth: { type: "bearer", token: "{{token}}" },
    variables: [{ name: "base_url", value: "https://crm.test/api", secret: false }, { name: "token", value: "", secret: true }],
    items: [
      folder("f-in", "Sign-in", "", [request("r-login", "Sign in", "POST", "/login", { auth: { type: "none" }, body: body('{\n  "email": "ada@example.com",\n  "password": "password"\n}'), captures: [{ from: "value", at: "token", into: "token" }] })]),
      folder("f-customers", "Customers", "People and companies that buy.", [
        request("r-customers", "List customers", "GET", "/customers", { query: [pair("page", "1"), pair("status", "active", { note: "Only those with this status." })], checks: [{ kind: "status", at: "", how: "is", value: "200" }, { kind: "value", at: "meta.total", how: "above", value: "0" }, { kind: "time", at: "", how: "below", value: "300" }] }),
        request("r-add", "Add a customer", "POST", "/customers", { body: body('{\n  "name": "{{$randomFullName}}",\n  "email": "{{$randomEmail}}",\n  "status": "lead"\n}'), checks: [{ kind: "status", at: "", how: "is", value: "201" }] }),
        request("r-customer", "Show a customer", "GET", "/customers/:customer", { path: [pair("customer", "12", { note: "The id of the customer." })] }),
        request("r-remove", "Remove a customer", "DELETE", "/customers/:customer", { path: [pair("customer", "12", { note: "The id of the customer." })], checks: [{ kind: "status", at: "", how: "is", value: "204" }] }),
      ]),
      folder("f-orders", "Orders", "What they bought.", [request("r-orders", "List orders", "GET", "/orders", { query: [pair("page", "1")] }), request("r-order", "Show an order", "GET", "/orders/:order", { path: [pair("order", "2026-0142")] })]),
    ],
    source: { type: "openapi", from: "https://crm.test/docs/api.json", version: "1.4.0", read_at: now() - 86400000 },
  };
  const ENVIRONMENTS = [
    { id: "e-local", name: "Local", variables: [{ name: "base_url", value: "https://crm.test/api", secret: false }, { name: "token", value: "", secret: true }] },
    { id: "e-live", name: "Live", variables: [{ name: "base_url", value: "https://crm.example.com/api", secret: false }, { name: "token", value: "", secret: true }] },
  ];
  const secrets = { "var/e-local/token": "9|demo-token", "var/e-live/token": "4|demo-token" };
  let kept = null;

  const customer = (id, name, status = "active", orders = 3) => ({ id, name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, status, orders_count: orders, created_at: "2026-11-0" + ((id % 8) + 1) + "T09:30:00Z" });
  const CUSTOMERS = [customer(12, "Ada Bianchi"), customer(11, "Hugo Eriksen", "active", 1), customer(9, "Irene Costa", "active", 7), customer(7, "Jonas Ferri", "active", 2)];
  const order = (number, total, paid, who) => ({ number, total, paid, customer: CUSTOMERS[who] });
  const WORDPRESS = (name) => ({ name, description: "", url: "", namespaces: ["oembed/1.0", "wp/v2"], routes: Object.fromEntries(["posts", "pages", "media", "comments", "categories", "tags", "users"].flatMap((what) => [
    [`/wp/v2/${what}`, { namespace: "wp/v2", methods: ["GET", "POST"], endpoints: [{ methods: ["GET"], args: { page: { type: "integer", default: 1, description: "Current page of the collection." }, search: { type: "string", description: "Only those with these words." } } }, { methods: ["POST"], args: { title: { type: "string" } } }] }],
    [`/wp/v2/${what}/(?P<id>[\\d]+)`, { namespace: "wp/v2", methods: ["GET", "DELETE"], endpoints: [{ methods: ["GET"], args: { id: { type: "integer" } } }, { methods: ["DELETE"], args: { id: { type: "integer" } } }] }],
  ])) });

  const reply = (url, status, data, more = {}) => {
    const text = data === null ? "" : typeof data === "string" ? data : JSON.stringify(data);
    const REASONS = { 200: "OK", 201: "Created", 204: "No Content", 401: "Unauthorized", 404: "Not Found", 422: "Unprocessable Content" };
    return {
      url, hops: [], status, reason: REASONS[status] ?? "", version: "HTTP/2.0",
      headers: [["content-type", typeof data === "string" ? "text/html; charset=UTF-8" : "application/json"], ["cache-control", "no-cache, private"], ["x-ratelimit-limit", "60"], ["x-ratelimit-remaining", "57"], ["server", "Caddy"]],
      body: text, text: true, binary: null, transferred: text.length, size: text.length, cut: false, timing: { first_byte: 38, total: 44 + (text.length % 40) }, certificate: null, ...more,
    };
  };
  const answer = (ask) => {
    const url = new URL(ask.url);
    const path = url.pathname;
    if (url.host === "crm.test" && path === "/docs/api.json") return reply(ask.url, 200, shot.newer ? { ...SPEC, info: { ...SPEC.info, version: "1.5.0" } } : SPEC);
    if (["blog.test", "marketing.test"].includes(url.host) && path === "/wp-json/") return reply(ask.url, 200, WORDPRESS(url.host === "blog.test" ? "Field Notes" : "Marketing"));
    if (!["crm.test", "crm.example.com"].includes(url.host) || !path.startsWith("/api/")) return reply(ask.url, 404, "<!doctype html><title>Not found</title>");
    const at = `${ask.method} ${path.slice(4)}`;
    if (at === "POST /login") return reply(ask.url, 200, { token: "9|demo-token", expires_at: "2027-01-02T09:00:00Z" });
    if (!ask.headers.some(([n]) => n.toLowerCase() === "authorization")) return reply(ask.url, 401, { message: "Unauthenticated." });
    if (at === "GET /customers") return reply(ask.url, 200, { data: CUSTOMERS, meta: { page: 1, total: CUSTOMERS.length } });
    if (at === "POST /customers") return reply(ask.url, 201, { data: { ...customer(13, "Greta Ito", "lead", 0), ...JSON.parse(ask.body ?? "{}") } });
    if (at.startsWith("GET /customers/")) return reply(ask.url, 200, { data: CUSTOMERS[0] });
    if (at.startsWith("DELETE /customers/")) return reply(ask.url, 204, null);
    if (at === "GET /orders") return reply(ask.url, 200, { data: [order("2026-0142", 89.9, true, 0), order("2026-0141", "120.00", false, 2)], meta: { page: 1, total: 2 } });
    if (at.startsWith("GET /orders/")) return reply(ask.url, 200, { data: order("2026-0142", 89.9, true, 0) });
    return reply(ask.url, 404, { message: "The route could not be found." });
  };

  Object.assign((globalThis.__MOCK_AREAS ??= {}), {
    api_load: () => kept ?? (shot.api === "empty" ? { workspace: null, secrets: {}, locked: null } : { workspace: { version: 1, has_secrets: true, loose: [], collections: [COLLECTION], environments: ENVIRONMENTS, environment: "e-local" }, secrets, locked: shot.api === "locked" ? "The secret store of this computer is locked." : null }),
    api_save: ({ workspace, secrets: given }) => void (kept = { workspace, secrets: given ?? kept?.secrets ?? secrets, locked: null }),
    api_stop: () => null,
    api_read_file: () => JSON.stringify(SPEC),
    api_write_file: () => null,
    api_send: async ({ ask }) => {
      await wait(shot.slow ? 60000 : 120);
      if (shot.api === "certificate") throw { code: "certificate", message: "The certificate of crm.test is not one this computer trusts." };
      return answer(ask);
    },
  });
})();
