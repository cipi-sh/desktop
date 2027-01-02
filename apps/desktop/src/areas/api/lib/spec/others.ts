/** APIs without an OpenAPI file: WordPress describes itself, and Laravel
 *  lists its routes. */
import { newCollection, newFolder, newRequest, pair, type Auth, type Collection, type Folder, type Item, type Request, type Source } from "../model";

type Json = Record<string, unknown>;
const record = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const text = (v: unknown): string => (typeof v === "string" ? v : "");

export const isWordPress = (data: unknown): boolean => Array.isArray(record(data).namespaces) && typeof record(data).routes === "object";

/** `/wp/v2/posts/(?P<id>[\d]+)` is `/wp/v2/posts/:id`. */
export function plainRoute(route: string): { path: string; names: string[] } {
  const names: string[] = [];
  let out = "";
  for (let i = 0; i < route.length; i++) {
    const named = /^\(\?P?<(\w+)>/.exec(route.slice(i));
    if (!named && route[i] !== "(") {
      out += route[i];
      continue;
    }
    let depth = 0;
    let end = i;
    for (; end < route.length; end++) {
      if (route[end] === "\\") end++;
      else if (route[end] === "(") depth++;
      else if (route[end] === ")" && --depth === 0) break;
    }
    if (named) {
      names.push(named[1] ?? "");
      out += `:${named[1]}`;
    }
    i = end;
    if (route[i + 1] === "?") i++;
  }
  return { path: out.replace(/[\\^$]/g, "").replace(/\/{2,}/g, "/"), names };
}

export function fromWordPress(data: unknown, more: { base: string; site: string | null; source: Source | null }): Collection {
  const root = record(data);
  const folders = new Map<string, Folder>();
  for (const [route, given] of Object.entries(record(root.routes))) {
    const at = record(given);
    const space = text(at.namespace);
    const { path, names } = plainRoute(route);
    if (!space || path === `/${space}` || path === "/") continue;
    const kind = path.slice(space.length + 2).split("/")[0] ?? "";
    const folder = folders.get(space) ?? newFolder(space);
    folders.set(space, folder);
    let inside = folder.items.find((i): i is Folder => i.kind === "folder" && i.name === kind);
    if (!inside) folder.items.push((inside = newFolder(kind)));
    for (const endpoint of Array.isArray(at.endpoints) ? at.endpoints.map(record) : []) {
      const method = (Array.isArray(endpoint.methods) ? endpoint.methods.map(text) : [])[0] ?? "GET";
      const args = Object.entries(record(endpoint.args)).map(([name, a]) => ({ name, ...record(a) }) as Json & { name: string });
      const r = newRequest({ method, url: `{{base_url}}${path}`, name: `${{ GET: names.length && path.endsWith(`:${names[names.length - 1]}`) ? "Read" : "List", POST: names.length ? "Change" : "Add", DELETE: "Delete" }[method] ?? method} ${kind.replace(/[-_]/g, " ")}`, operation: `${method} ${route}` });
      const value = (a: Json): string => (a.default === undefined || a.default === null || typeof a.default === "object" ? "" : String(a.default));
      const about = (a: Json): string => [text(a.description), Array.isArray(a.enum) ? `One of ${a.enum.slice(0, 12).join(", ")}.` : ""].filter(Boolean).join(" ");
      r.path = args.filter((a) => names.includes(a.name)).map((a) => pair(a.name, "", about(a)));
      for (const n of names) if (!r.path.some((p) => p.name === n)) r.path.push(pair(n));
      const others = args.filter((a) => !names.includes(a.name));
      if (method === "GET" || method === "DELETE") r.query = others.map((a) => ({ ...pair(a.name, value(a), about(a)), on: a.required === true }));
      else if (others.length) r.body = { ...r.body, type: "json", text: JSON.stringify(Object.fromEntries(others.filter((a) => a.required === true || ["title", "content", "status", "name", "email"].includes(a.name)).map((a) => [a.name, a.default ?? sample(text(a.type))])), null, 2) };
      if (method !== "GET") r.auth = WORDPRESS;
      inside.items.push(r);
    }
  }
  const items = [...folders.values()].map((f) => ({ ...f, items: f.items.filter((i) => i.kind === "request" || i.items.length) })).filter((f) => f.items.length);
  return newCollection(text(root.name) ? `${text(root.name)}, WordPress` : "WordPress", {
    note: "The REST API of WordPress. What changes something needs a user and one of its *application passwords*, made in its profile.", site: more.site, source: more.source, items,
    variables: [{ name: "base_url", value: more.base, secret: false }, { name: "username", value: "", secret: false }, { name: "password", value: "", secret: true }],
  });
}
const WORDPRESS: Auth = { type: "basic", username: "{{username}}", password: "{{password}}" };
const sample = (type: string): unknown => ({ integer: 1, number: 1, boolean: true, array: [], object: {} })[type] ?? "text";

interface Route {
  method: string;
  uri: string;
  name: string | null;
  action: string;
  middleware: string[];
}
export function readRoutes(output: string): Route[] {
  const start = output.indexOf("[");
  const found = start < 0 ? [] : (JSON.parse(output.slice(start)) as unknown);
  return (Array.isArray(found) ? found : []).map(record).map((r) => ({
    method: text(r.method), uri: text(r.uri), name: text(r.name) || null, action: text(r.action),
    middleware: Array.isArray(r.middleware) ? r.middleware.map(String) : text(r.middleware).split("\n").filter(Boolean),
  }));
}
/** Those of the API: under `api`, or in its group of middleware. */
export const apiRoutes = (routes: readonly Route[]): Route[] =>
  routes.filter((r) => (/^api(\/|$)/.test(r.uri) || r.middleware.includes("api")) && !/^(_|telescope|horizon|sanctum\/csrf)/.test(r.uri) && !/^(api\/)?(documentation|oauth2-callback|docs(\/|$))/.test(r.uri));

export function fromRoutes(routes: readonly Route[], more: { name: string; base: string; site: string | null; source: Source | null }): Collection {
  const folders = new Map<string, Item[]>();
  const loose: Item[] = [];
  for (const r of routes) {
    const method = r.method.split("|")[0] ?? "GET";
    const words = r.uri.split("/").filter((p) => p && !p.startsWith("{") && !/^(api|v\d+)$/i.test(p));
    const made: Request = newRequest({
      method, url: `{{base_url}}/${r.uri.replace(/\{(\w+)\??(?::\w+)?\}/g, ":$1")}`, name: r.name?.replace(/^api\./, "") ?? titleOf(method, r.action, words), operation: `${method} ${r.uri}`,
      headers: [pair("Accept", "application/json")], path: [...r.uri.matchAll(/\{(\w+)/g)].map((m) => pair(m[1] ?? "")), auth: r.middleware.some((m) => /^auth(:|$)|Authenticate/.test(m)) ? { type: "inherit" } : { type: "none" },
      note: r.action && r.action !== "Closure" ? `\`${r.action}\`` : "",
      ...(["POST", "PUT", "PATCH"].includes(method) ? { body: { type: "json" as const, text: "{\n  \n}", variables: "", fields: [], file: "" } } : {}),
    });
    const group = words[0];
    if (!group) loose.push(made);
    else folders.set(group, [...(folders.get(group) ?? []), made]);
  }
  const needs = routes.some((r) => r.middleware.some((m) => /^auth(:|$)|Authenticate/.test(m)));
  return newCollection(more.name, {
    site: more.site, source: more.source, auth: needs ? { type: "bearer", token: "{{token}}" } : { type: "none" }, items: [...[...folders].map(([name, items]) => newFolder(name, items)), ...loose],
    variables: [{ name: "base_url", value: more.base, secret: false }, ...(needs ? [{ name: "token", value: "", secret: true }] : [])],
  });
}
const titleOf = (method: string, action: string, words: string[]): string => {
  const does = /@(\w+)$/.exec(action)?.[1] ?? { GET: "read", POST: "create", PUT: "update", PATCH: "update", DELETE: "delete" }[method] ?? method.toLowerCase();
  return `${does.charAt(0).toUpperCase()}${does.slice(1)} ${words[words.length - 1] ?? ""}`.trim();
};
