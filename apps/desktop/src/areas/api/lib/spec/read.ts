/** Reads OpenAPI 3.0 and 3.1 and Swagger 2, in JSON or YAML. */
import { METHODS, newCollection, newFolder, newRequest, pair, type Auth, type Body, type Collection, type FormField, type Item, type Pair, type Request, type Source, emptyBody } from "../model";
import { exampleOf, follow, type Root, type Schema } from "./schema";

export interface Param {
  name: string;
  in: "path" | "query" | "header";
  required: boolean;
  note: string;
  schema: Schema;
  example: unknown;
}
export interface Answer {
  status: string;
  note: string;
  schema: Schema | null;
  example: unknown;
}
export interface Operation {
  /** `GET /pets/{id}`. */
  key: string;
  method: string;
  path: string;
  title: string;
  note: string;
  tag: string;
  deprecated: boolean;
  params: Param[];
  body: { mime: string; required: boolean; schema: Schema | null; example: unknown } | null;
  answers: Answer[];
  auth: Auth;
}
export interface Spec {
  root: Root;
  /** `OpenAPI 3.1`. */
  format: string;
  title: string;
  version: string;
  note: string;
  servers: string[];
  tags: { name: string; note: string }[];
  auth: Auth;
  operations: Operation[];
}

type Json = Record<string, unknown>;
const record = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => x !== null && typeof x === "object") : []);
const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** What a text holds, whether it is JSON or YAML. Undefined when neither. */
export async function parse(source: string): Promise<unknown> {
  const plain = source.replace(/^\uFEFF/, "");
  if (/^\s*[[{]/.test(plain)) {
    try {
      return JSON.parse(plain) as unknown;
    } catch {
      // YAML also takes braces, with looser rules.
    }
  }
  if (/^\s*</.test(plain)) return undefined;
  try {
    const { parse: read } = await import("yaml");
    return read(plain, { maxAliasCount: 1000 }) as unknown;
  } catch {
    return undefined;
  }
}

export const isSpec = (data: unknown): data is Root => typeof record(data).openapi === "string" || /^2/.test(text(record(data).swagger));

export function readSpec(data: unknown): Spec {
  if (!isSpec(data)) throw new Error("This is not an OpenAPI or Swagger file.");
  const root = data;
  const two = "swagger" in root;
  const info = record(root.info);
  const schemes = record(two ? root.securityDefinitions : record(root.components).securitySchemes);
  const authOf = (needs: unknown): Auth | null => {
    if (!Array.isArray(needs)) return null;
    if (!needs.length) return { type: "none" };
    // With a choice, the first one that can be made here.
    for (const need of list(needs)) {
      for (const name of Object.keys(need)) {
        const auth = schemeOf(name, record(follow(root, record(schemes[name]))));
        if (auth) return auth;
      }
      if (!Object.keys(need).length) return { type: "none" };
    }
    return null;
  };
  const shared = authOf(root.security);
  const operations: Operation[] = [];
  for (const [path, at] of Object.entries(record(root.paths))) {
    const item = record(follow(root, record(at)));
    for (const method of METHODS) {
      const op = record(item[method.toLowerCase()]);
      if (!Object.keys(op).length) continue;
      const params = paramsOf(root, [...list(item.parameters), ...list(op.parameters)], two);
      operations.push({
        key: `${method} ${path}`, method, path, title: text(op.summary) || wordsOf(text(op.operationId)) || "", note: text(op.description), tag: (Array.isArray(op.tags) ? text(op.tags[0]) : "") || "",
        deprecated: op.deprecated === true, params: params.params, body: two ? params.body : bodyOf(root, op.requestBody), answers: answersOf(root, record(op.responses), two),
        auth: authOf(op.security) ?? { type: "inherit" },
      });
    }
  }
  const onlyOne = shared ?? operations.map((o) => o.auth).find((a) => a.type !== "inherit" && a.type !== "none") ?? { type: "none" };
  // Most say on each operation what is the same for all: it is said once.
  for (const o of operations) {
    if (o.auth.type !== "inherit" && JSON.stringify(o.auth) === JSON.stringify(onlyOne)) o.auth = { type: "inherit" };
    else if (o.auth.type === "inherit" && !shared) o.auth = onlyOne.type === "none" ? { type: "inherit" } : { type: "none" };
  }
  return {
    root, format: two ? "Swagger 2.0" : `OpenAPI ${text(root.openapi).split(".").slice(0, 2).join(".")}`, title: text(info.title) || "API", version: text(info.version), note: text(info.description),
    servers: two ? swaggerServers(root) : serversOf(root.servers), tags: list(root.tags).map((t) => ({ name: text(t.name), note: text(t.description) })).filter((t) => t.name), auth: onlyOne, operations,
  };
}

const wordsOf = (id: string): string => {
  const words = id.replace(/[._-]+/g, " ").replace(/([a-z\d])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
function serversOf(servers: unknown): string[] {
  return list(servers).map((s) => text(s.url).replace(/\{([^}]+)\}/g, (_, name: string) => text(record(record(s.variables)[name]).default))).filter(Boolean);
}
function swaggerServers(root: Root): string[] {
  const base = text(root.basePath).replace(/\/$/, "");
  const host = text(root.host);
  if (!host) return base ? [base] : [];
  const schemes = Array.isArray(root.schemes) ? root.schemes.map(text) : [];
  return [`${schemes.includes("https") || !schemes.length ? "https" : schemes[0]}://${host}${base}`];
}

function schemeOf(name: string, s: Json): Auth | null {
  const type = text(s.type).toLowerCase();
  const scheme = text(s.scheme).toLowerCase();
  if (type === "apikey") return s.in === "cookie" ? null : { type: "key", name: text(s.name) || name, value: "{{api_key}}", in: s.in === "query" ? "query" : "header" };
  if (type === "basic" || scheme === "basic") return { type: "basic", username: "{{username}}", password: "{{password}}" };
  if (type === "oauth2" || type === "openidconnect" || scheme === "bearer") return { type: "bearer", token: "{{token}}" };
  return null;
}

function paramsOf(root: Root, given: Json[], two: boolean): { params: Param[]; body: Operation["body"] } {
  const found = new Map<string, Param>();
  let body: Operation["body"] = null;
  const fields: Record<string, Schema> = {};
  const needed: string[] = [];
  let files = false;
  for (const each of given) {
    const p = record(follow(root, each));
    const where = text(p.in);
    const schema = (two && where !== "body" ? p : record(p.schema)) as Schema;
    if (two && where === "body") body = { mime: "application/json", required: p.required === true, schema, example: undefined };
    else if (two && where === "formData") {
      files ||= p.type === "file";
      fields[text(p.name)] = (p.type === "file" ? { type: "string", format: "binary", description: text(p.description) } : p) as Schema;
      if (p.required === true) needed.push(text(p.name));
    } else if (["path", "query", "header"].includes(where)) {
      const content = Object.values(record(p.content))[0];
      const used = (content ? record(record(content).schema) : schema) as Schema;
      found.set(`${where}:${text(p.name)}`, { name: text(p.name), in: where as Param["in"], required: p.required === true || where === "path", note: text(p.description), schema: used, example: p.example ?? firstExample(root, p.examples) ?? (used.example as unknown) });
    }
  }
  if (Object.keys(fields).length) body = { mime: files ? "multipart/form-data" : "application/x-www-form-urlencoded", required: needed.length > 0, schema: { type: "object", properties: fields, required: needed }, example: undefined };
  return { params: [...found.values()].filter((p) => p.name), body };
}
function firstExample(root: Root, examples: unknown): unknown {
  const first = Object.values(record(examples))[0];
  return first ? record(follow(root, record(first))).value : undefined;
}
/** JSON when there is a choice, then forms. */
function best(content: Json): [string, Json] | null {
  const types = Object.keys(content);
  const mime = types.find((t) => /^application\/json/i.test(t)) ?? types.find((t) => /json/i.test(t)) ?? types.find((t) => /form/i.test(t)) ?? types[0];
  return mime ? [mime, record(content[mime])] : null;
}
function bodyOf(root: Root, given: unknown): Operation["body"] {
  const body = record(follow(root, record(given)));
  const found = best(record(body.content));
  if (!found) return null;
  const [mime, media] = found;
  return { mime, required: body.required === true, schema: "schema" in media ? (media.schema as Schema) : null, example: media.example ?? firstExample(root, media.examples) };
}
function answersOf(root: Root, responses: Json, two: boolean): Answer[] {
  return Object.entries(responses).map(([status, given]) => {
    const r = record(follow(root, record(given)));
    const media = two ? r : (best(record(r.content))?.[1] ?? {});
    return { status, note: text(r.description), schema: "schema" in media ? (media.schema as Schema) : null, example: two ? Object.values(record(r.examples))[0] : (media.example ?? firstExample(root, media.examples)) };
  });
}

// ── into a collection ──

const shown = (v: unknown): string => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

export function requestOf(spec: Spec, o: Operation): Request {
  const of = (where: Param["in"]): Pair[] =>
    o.params.filter((p) => p.in === where && !(where === "header" && /^(accept|content-type|authorization)$/i.test(p.name)))
      .map((p) => ({ ...pair(p.name, shown(p.example ?? exampleOf(spec.root, p.schema)), p.note || undefined), on: p.required || where === "path" }));
  const good = o.answers.map((a) => a.status).filter((s) => /^2/.test(s));
  return newRequest({
    name: o.title, method: o.method, url: `{{base_url}}${o.path.replace(/\{([^}]+)\}/g, (_, name: string) => `:${name.replace(/[^\w-]/g, "_")}`)}`,
    path: of("path").map((p) => ({ ...p, name: p.name.replace(/[^\w-]/g, "_"), value: p.value === "text" ? "" : p.value })), query: of("query"), headers: [...(wantsJson(o) ? [pair("Accept", "application/json")] : []), ...of("header")],
    auth: o.auth, body: requestBody(spec, o), note: [o.deprecated ? "**Deprecated.**" : "", o.note].filter(Boolean).join("\n\n"), operation: o.key,
    checks: good.length ? [{ kind: "status", at: "", how: "is", value: good.join(", ") }] : [],
  });
}
const wantsJson = (o: Operation): boolean => o.answers.some((a) => a.schema !== null || a.example !== undefined);
function requestBody(spec: Spec, o: Operation): Body {
  const body = emptyBody();
  if (!o.body) return body;
  const { mime, schema } = o.body;
  const example = o.body.example ?? (schema ? exampleOf(spec.root, schema, true) : undefined);
  if (/form/i.test(mime)) {
    const properties = (follow(spec.root, schema ?? {})?.properties ?? {}) as Record<string, Schema>;
    const values = record(example);
    return {
      ...body, type: /multipart/i.test(mime) ? "multipart" : "form",
      fields: Object.keys({ ...properties, ...values }).map((name): FormField => {
        const p = follow(spec.root, properties[name]);
        const file = p?.format === "binary";
        return { ...pair(name, file ? "" : shown(values[name]), p?.description), ...(file ? { file } : {}) };
      }),
    };
  }
  if (/json/i.test(mime)) return { ...body, type: "json", text: example === undefined ? "" : JSON.stringify(example, null, 2) };
  return { ...body, type: /xml/i.test(mime) ? "xml" : "text", text: typeof example === "string" ? example : "" };
}

/** The server to use: a relative one is on the site the file came from. */
export function baseOf(spec: Spec, origin: string | null): string {
  const first = spec.servers[0] ?? "";
  const clean = (url: string): string => url.replace(/\/+$/, "");
  if (!origin) return clean(first);
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/i.exec(first);
  const path = local ? first.slice(local[0].length) : first;
  // The site's address can have a path, which the server's may have too.
  const { href, pathname } = new URL(origin);
  if (/^https?:/i.test(path)) return clean(path);
  return pathname !== "/" && path.startsWith(pathname) ? clean(new URL(path, origin).href) : clean(clean(href) + (path && !path.startsWith("/") ? "/" : "") + path);
}

export function toCollection(spec: Spec, more: { source: Source | null; origin: string | null; site?: string | null }): Collection {
  const folders = new Map(spec.tags.map((t) => [t.name, newFolder(t.name, [], t.note)]));
  const items: Item[] = [];
  for (const o of spec.operations) {
    const tag = o.tag || firstPart(o.path);
    if (!tag) {
      items.push(requestOf(spec, o));
      continue;
    }
    const folder = folders.get(tag) ?? newFolder(tag);
    folders.set(tag, folder);
    folder.items.push(requestOf(spec, o));
  }
  const secret = (name: string): { name: string; value: string; secret: boolean } => ({ name, value: "", secret: true });
  const names = [...new Set(JSON.stringify([spec.auth, ...spec.operations.map((o) => o.auth)]).match(/\{\{\w+\}\}/g) ?? [])].map((n) => n.slice(2, -2));
  return newCollection(spec.title, {
    note: spec.note, site: more.site ?? null, source: more.source, auth: spec.auth, items: [...[...folders.values()].filter((f) => f.items.length), ...items],
    variables: [{ name: "base_url", value: baseOf(spec, more.origin), secret: false }, ...names.map((n) => ({ ...secret(n), secret: n !== "username" }))],
  });
}
/** Without tags, the first word of the path that is not a version. */
const firstPart = (path: string): string => path.split("/").filter((p) => p && !/^(api|v\d+)$/i.test(p) && !p.startsWith("{"))[0] ?? "";

// ── reading it again ──

export interface Refreshed {
  added: string[];
  changed: string[];
  /** In the collection, and no longer in the file. */
  gone: { id: string; name: string }[];
}

/** Brings a collection up to what the file says now. What the user wrote
 *  (values, a token, checks, requests of their own) stays. */
export function refresh(collection: Collection, spec: Spec): Refreshed {
  const fresh = toCollection(spec, { source: collection.source, origin: null });
  const out: Refreshed = { added: [], changed: [], gone: [] };
  const mine = new Map<string, Request>();
  const see = (items: Item[]): void => items.forEach((i) => (i.kind === "folder" ? see(i.items) : i.operation && mine.set(i.operation, i)));
  see(collection.items);
  const merge = (items: Item[], into: Item[]): void => {
    for (const item of items) {
      if (item.kind === "folder") {
        const there = into.find((i) => i.kind === "folder" && i.name === item.name) as typeof item | undefined;
        const known = item.items.every((i) => i.kind === "request" && mine.has(i.operation ?? ""));
        if (there || known) merge(item.items, there?.items ?? into);
        else {
          into.push({ ...item, items: [] });
          merge(item.items, (into[into.length - 1] as typeof item).items);
        }
        continue;
      }
      const old = mine.get(item.operation ?? "");
      if (!old) {
        into.push(item);
        out.added.push(item.operation ?? item.name);
      } else {
        mine.delete(item.operation ?? "");
        if (update(old, item)) out.changed.push(item.operation ?? item.name);
      }
    }
  };
  merge(fresh.items, collection.items);
  out.gone = [...mine.values()].map((r) => ({ id: r.id, name: r.operation ?? r.name }));
  for (const v of fresh.variables) if (!collection.variables.some((known) => known.name === v.name)) collection.variables.push(v);
  if (collection.auth.type === "none") collection.auth = fresh.auth;
  return out;
}
function update(old: Request, now: Request): boolean {
  const before = JSON.stringify(old);
  for (const where of ["path", "query", "headers"] as const) {
    const had = old[where];
    for (const p of now[where]) {
      const same = had.find((h) => h.name.toLowerCase() === p.name.toLowerCase());
      if (same) same.note = p.note;
      else had.push(p);
    }
  }
  old.path = old.path.filter((p) => now.path.some((n) => n.name === p.name));
  if (old.body.type !== now.body.type && !old.body.text && !old.body.fields.length) old.body = now.body;
  if (old.body.fields.length && old.body.type === now.body.type) for (const f of now.body.fields) if (!old.body.fields.some((h) => h.name === f.name)) old.body.fields.push(f);
  old.note = now.note;
  if (JSON.stringify(old) === before.replace(/"note":undefined,?/g, "")) return false;
  return true;
}
