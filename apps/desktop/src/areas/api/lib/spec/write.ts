/** Writes a collection as OpenAPI 3.1. What a request sends and what was
 *  answered to it are the examples its schemas are made from. */
import type { Auth, Collection, Item, Pair, Request } from "../model";
import { titleOf } from "../model";
import { fill, scopeOf } from "../variables";
import type { Schema } from "./schema";

type Json = Record<string, unknown>;
/** An answer that was had, by the id of its request. */
export type Answered = (id: string) => { status: number; body: string; mime: string } | null;

export function schemaOf(value: unknown): Schema {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) return { type: "array", items: value.length ? merged(value.slice(0, 20).map(schemaOf)) : {} };
  if (typeof value === "object") {
    const fields = Object.entries(value as Json);
    return { type: "object", properties: Object.fromEntries(fields.map(([k, v]) => [k, schemaOf(v)])), ...(fields.length ? { required: fields.map(([k]) => k) } : {}) };
  }
  if (typeof value === "string") return { type: "string", ...formatOf(value) };
  return { type: typeof value === "number" ? (Number.isInteger(value) ? "integer" : "number") : "boolean" };
}
const formatOf = (v: string): { format?: string } => {
  const format = /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) ? "date-time" : /^\d{4}-\d\d-\d\d$/.test(v) ? "date" : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? "uuid" : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? "email" : /^https?:\/\/\S+$/.test(v) ? "uri" : "";
  return format ? { format } : {};
};
/** What the items of a list have in common: a field one of them lacks is not
 *  needed, one that is null in some can be null. */
function merged(all: Schema[]): Schema {
  const types = [...new Set(all.flatMap((s) => (Array.isArray(s.type) ? s.type : s.type ? [s.type] : [])))];
  const numbers = types.includes("number") ? types.filter((t) => t !== "integer") : types;
  const objects = all.filter((s) => s.properties);
  const lists = all.flatMap((s) => (s.items && Object.keys(s.items).length ? [s.items] : []));
  const names = [...new Set(objects.flatMap((s) => Object.keys(s.properties ?? {})))];
  const required = names.filter((n) => objects.every((s) => s.required?.includes(n)));
  const formats = [...new Set(all.filter((s) => s.type === "string").map((s) => s.format))];
  return {
    ...(numbers.length ? { type: numbers.length === 1 ? numbers[0]! : numbers } : {}),
    ...(formats.length === 1 && formats[0] ? { format: formats[0] } : {}),
    ...(names.length ? { properties: Object.fromEntries(names.map((n) => [n, merged(objects.flatMap((s) => s.properties?.[n] ?? []))])) } : {}),
    ...(required.length ? { required } : {}),
    ...(lists.length ? { items: merged(lists) } : {}),
  };
}

const guess = (value: string): Schema => (/^-?\d+$/.test(value) ? { type: "integer" } : /^-?\d+\.\d+$/.test(value) ? { type: "number" } : /^(true|false)$/.test(value) ? { type: "boolean" } : { type: "string" });
const typed = (value: string): unknown => (guess(value).type === "string" ? value : (JSON.parse(value) as unknown));
function json(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function toOpenApi(collection: Collection, answered: Answered = () => null): Json {
  const scope = scopeOf(collection, null);
  const plain = (text: string): string => fill(text, { known: new Map([...scope.known].filter(([, v]) => !v.secret)) });
  const schemes: Json = {};
  const need = (auth: Auth): Json[] | null => {
    if (auth.type === "inherit") return null;
    if (auth.type === "none") return [];
    const name = { bearer: "bearer", basic: "basic", key: "key" }[auth.type];
    schemes[name] = auth.type === "key" ? { type: "apiKey", name: auth.name, in: auth.in } : { type: "http", scheme: auth.type };
    return [{ [name]: [] }];
  };
  const paths: Record<string, Json> = {};
  const tags: Json[] = [];
  const servers = new Set<string>();

  const add = (r: Request, tag: string | null): void => {
    const filled = plain(r.url);
    const cut = /^(https?:\/\/[^/?#]+)?([^?#]*)/.exec(filled);
    const base = plain("{{base_url}}");
    let path = cut?.[2] ?? "/";
    if (base !== "{{base_url}}" && filled.startsWith(base)) {
      servers.add(base);
      path = filled.slice(base.length).split(/[?#]/)[0] ?? "/";
    } else if (cut?.[1]) servers.add(cut[1]);
    path = `/${path.replace(/^\/+/, "").replace(/(^|\/):([A-Za-z_][\w-]*)/g, "$1{$2}").replace(/\{\{\s*([^}]+?)\s*\}\}/g, "{$1}")}`;
    const names = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1] ?? "");
    const params = (where: string, pairs: Pair[]): Json[] =>
      pairs.filter((p) => p.name).map((p) => ({ name: p.name, in: where, required: where === "path" || p.on, ...(p.note ? { description: p.note } : {}), schema: guess(plain(p.value)), ...(p.value && !p.value.includes("{{") ? { example: typed(p.value) } : {}) }));
    const known = new Set(r.path.map((p) => p.name));
    const all = [
      ...params("path", [...r.path.filter((p) => names.includes(p.name)), ...names.filter((n) => !known.has(n)).map((name) => ({ name, value: "", on: true }))]),
      ...params("query", r.query),
      ...params("header", r.headers.filter((h) => !/^(accept|content-type|authorization)$/i.test(h.name))),
    ];
    const security = need(r.auth);
    const body = bodyOf(r, plain);
    const answer = answered(r.id);
    const status = answer ? String(answer.status) : (r.checks.find((c) => c.kind === "status" && /^\d{3}/.test(c.value))?.value.slice(0, 3) ?? "200");
    const got = answer ? json(answer.body) : undefined;
    (paths[path] ??= {})[r.method.toLowerCase()] = {
      summary: titleOf(r), ...(r.note ? { description: r.note } : {}), ...(tag ? { tags: [tag] } : {}), ...(all.length ? { parameters: all } : {}), ...(body ? { requestBody: body } : {}), ...(security ? { security } : {}),
      responses: { [status]: { description: answer ? "As it was answered." : "It went well.", ...(got !== undefined ? { content: { "application/json": { schema: schemaOf(got), example: got } } } : {}) } },
    };
  };
  const walk = (items: readonly Item[], tag: string | null): void => {
    for (const item of items) {
      if (item.kind === "request") add(item, tag);
      else {
        if (!tag) tags.push({ name: item.name, ...(item.note ? { description: item.note } : {}) });
        walk(item.items, tag ?? item.name);
      }
    }
  };
  const security = need(collection.auth);
  walk(collection.items, null);
  return {
    openapi: "3.1.0", info: { title: collection.name, version: collection.source?.version || "1.0.0", ...(collection.note ? { description: collection.note } : {}) },
    ...(servers.size ? { servers: [...servers].map((url) => ({ url })) } : {}), ...(tags.length ? { tags } : {}), ...(security?.length ? { security } : {}), paths,
    ...(Object.keys(schemes).length ? { components: { securitySchemes: schemes } } : {}),
  };
}

function bodyOf({ body }: Request, plain: (text: string) => string): Json | null {
  const content = (mime: string, schema: Schema, example?: unknown): Json => ({ required: true, content: { [mime]: { schema, ...(example === undefined ? {} : { example }) } } });
  switch (body.type) {
    case "none": return null;
    case "json": {
      const data = json(plain(body.text)) ?? json(body.text);
      return data === undefined ? null : content("application/json", schemaOf(data), data);
    }
    case "graphql": return content("application/json", { type: "object", properties: { query: { type: "string" }, variables: { type: "object" } }, required: ["query"] }, { query: body.text, variables: json(body.variables) ?? {} });
    case "form":
    case "multipart": {
      const fields = body.fields.filter((f) => f.name);
      return content(body.type === "form" ? "application/x-www-form-urlencoded" : "multipart/form-data", {
        type: "object", properties: Object.fromEntries(fields.map((f) => [f.name, { ...(f.file ? { type: "string", format: "binary" } : guess(plain(f.value))), ...(f.note ? { description: f.note } : {}) }])),
        ...(fields.some((f) => f.on) ? { required: fields.filter((f) => f.on).map((f) => f.name) } : {}),
      });
    }
    case "file": return content("application/octet-stream", { type: "string", format: "binary" });
    default: return content(body.type === "xml" ? "application/xml" : "text/plain", { type: "string" }, plain(body.text));
  }
}

export async function toYaml(data: Json): Promise<string> {
  const { stringify } = await import("yaml");
  return stringify(data, { lineWidth: 0, aliasDuplicateObjects: false });
}
