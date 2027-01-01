/** Collections and environments of Postman (v2.0 and v2.1), both ways. */
import {
  emptyBody, newCollection, newEnvironment, newFolder, newRequest, pair, type Auth, type Body, type Capture, type Check, type Collection, type Environment, type FormField, type Item, type Pair, type Request,
  type Variable,
} from "./model";
import { splitUrl } from "./send";

type Json = Record<string, unknown>;
const record = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => x !== null && typeof x === "object") : []);
const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "");
/** A description is a text, or an object that holds one. */
const note = (v: unknown): string => text(v) || text(record(v).content);

export const isPostman = (data: unknown): boolean => /getpostman\.com\/json\/collection/.test(text(record(record(data).info).schema)) || (Array.isArray(record(data).item) && "info" in record(data));
export const isPostmanEnvironment = (data: unknown): boolean => record(data)._postman_variable_scope === "environment" || (Array.isArray(record(data).values) && typeof record(data).name === "string");

export interface Imported {
  collection: Collection;
  /** What Postman does and this does not. */
  left: string[];
}

export function fromPostman(data: unknown): Imported {
  const root = record(data);
  const info = record(root.info);
  const left = new Set<string>();
  const collection = newCollection(text(info.name) || "Collection", {
    note: note(info.description), auth: authOf(root.auth, left) ?? { type: "none" }, items: itemsOf(root.item, left),
    variables: list(root.variable).map((v): Variable => ({ name: text(v.key) || text(v.id), value: text(v.value), secret: v.type === "secret" })).filter((v) => v.name),
  });
  scripts(root, left);
  return { collection, left: [...left] };
}
export function environmentFromPostman(data: unknown): Environment {
  const root = record(data);
  return newEnvironment(text(root.name) || "Environment", list(root.values).filter((v) => v.enabled !== false).map((v) => ({ name: text(v.key), value: text(v.value), secret: v.type === "secret" })).filter((v) => v.name));
}

function itemsOf(items: unknown, left: Set<string>): Item[] {
  return list(items).map((item) => {
    if (Array.isArray(item.item)) {
      scripts(item, left);
      if (item.auth) left.add("the authorization of a folder");
      return newFolder(text(item.name) || "Folder", itemsOf(item.item, left), note(item.description));
    }
    return requestOf(item, left);
  });
}
function requestOf(item: Json, left: Set<string>): Request {
  const given = typeof item.request === "string" ? { url: item.request } : record(item.request);
  const at = typeof given.url === "string" ? { raw: given.url } : record(given.url);
  const split = splitUrl(text(at.raw));
  const pairs = (v: unknown): Pair[] => list(v).map((p) => ({ ...pair(text(p.key), text(p.value), note(p.description) || undefined), on: p.disabled !== true }));
  const { checks, captures } = scripts(item, left);
  return newRequest({
    name: text(item.name), method: text(given.method).toUpperCase() || "GET", url: split.url, path: pairs(at.variable), query: Array.isArray(at.query) ? pairs(at.query) : (split.query ?? []), headers: pairs(given.header),
    auth: given.auth ? (authOf(given.auth, left) ?? { type: "none" }) : { type: "inherit" }, body: bodyOf(record(given.body), left), note: note(given.description) || note(item.description), checks, captures,
  });
}
function bodyOf(given: Json, left: Set<string>): Body {
  const body = emptyBody();
  const fields = (v: unknown): FormField[] => list(v).map((p) => {
    const file = p.type === "file";
    return { ...pair(text(p.key), file ? text(Array.isArray(p.src) ? p.src[0] : p.src) : text(p.value), note(p.description) || undefined), on: p.disabled !== true, ...(file ? { file } : {}) };
  });
  switch (given.mode) {
    case "raw": {
      const language = text(record(record(given.options).raw).language);
      const raw = text(given.raw);
      const type = language === "json" || (!language && /^\s*[[{]/.test(raw)) ? "json" : language === "xml" ? "xml" : "text";
      return raw ? { ...body, type, text: raw } : body;
    }
    case "urlencoded": return { ...body, type: "form", fields: fields(given.urlencoded) };
    case "formdata": return { ...body, type: "multipart", fields: fields(given.formdata) };
    case "graphql": return { ...body, type: "graphql", text: text(record(given.graphql).query), variables: text(record(given.graphql).variables) };
    case "file": return { ...body, type: "file", file: text(record(given.file).src) };
    case undefined: return body;
    default: left.add(`a body of kind ${text(given.mode)}`); return body;
  }
}
function authOf(given: unknown, left: Set<string>): Auth | null {
  const auth = record(given);
  const type = text(auth.type);
  if (!type || type === "noauth") return type ? { type: "none" } : null;
  const at = (name: string): string => {
    const values = auth[type];
    return Array.isArray(values) ? text(list(values).find((v) => v.key === name)?.value) : text(record(values)[name]);
  };
  switch (type) {
    case "bearer": return { type: "bearer", token: at("token") };
    case "basic": return { type: "basic", username: at("username"), password: at("password") };
    case "apikey": return { type: "key", name: at("key"), value: at("value"), in: at("in") === "query" ? "query" : "header" };
    case "oauth2": return { type: "bearer", token: at("accessToken") || "{{token}}" };
    default: left.add(`the ${type} authorization`); return null;
  }
}

/** The usual lines of a test script, as checks and captures. Nothing runs. */
function scripts(item: Json, left: Set<string>): { checks: Check[]; captures: Capture[] } {
  const checks: Check[] = [];
  const captures: Capture[] = [];
  for (const event of list(item.event)) {
    const { exec } = record(event.script);
    const code = (Array.isArray(exec) ? exec.map(text).join("\n") : text(exec)).trim();
    if (!code) continue;
    if (event.listen !== "test") {
      left.add("scripts that run before a request");
      continue;
    }
    let rest = code;
    const take = (pattern: RegExp, use: (m: RegExpMatchArray) => void): void => {
      for (const m of rest.matchAll(pattern)) use(m);
      rest = rest.replace(pattern, "");
    };
    take(/pm\.response\.to\.have\.status\((\d{3})\)/g, (m) => checks.push({ kind: "status", at: "", how: "is", value: m[1] ?? "" }));
    take(/pm\.expect\(pm\.response\.code\)\.to\.(?:equal|eql|be\.oneOf)\(\[?([\d,\s]+)\]?\)/g, (m) => checks.push({ kind: "status", at: "", how: "is", value: (m[1] ?? "").trim() }));
    take(/pm\.expect\(pm\.response\.responseTime\)\.to\.be\.below\((\d+)\)/g, (m) => checks.push({ kind: "time", at: "", how: "below", value: m[1] ?? "" }));
    take(/pm\.response\.to\.have\.header\(["']([^"']+)["']\)/g, (m) => checks.push({ kind: "header", at: m[1] ?? "", how: "exists", value: "" }));
    take(/pm\.(?:environment|collectionVariables|globals|variables)\.set\(\s*["']([^"']+)["']\s*,\s*(?:pm\.response\.json\(\)|[A-Za-z_]\w*)\.([\w.[\]]+)\s*\)/g, (m) => captures.push({ from: "value", at: m[2] ?? "", into: m[1] ?? "" }));
    if (/pm\.|postman\./.test(rest.replace(/pm\.test\(|pm\.response\.json\(\)/g, ""))) left.add("parts of the test scripts");
  }
  return { checks, captures };
}

// ── to Postman ──

export function toPostman(c: Collection): Json {
  const auth = (a: Auth): Json | undefined => {
    const values = (of: Record<string, string>): Json[] => Object.entries(of).map(([key, value]) => ({ key, value, type: "string" }));
    // A secret that is written in the request stays here.
    const safe = (v: string, name: string): string => (/\{\{[^}]+\}\}/.test(v) ? v : v ? `{{${name}}}` : "");
    switch (a.type) {
      case "inherit": return undefined;
      case "none": return { type: "noauth" };
      case "bearer": return { type: "bearer", bearer: values({ token: safe(a.token, "token") }) };
      case "basic": return { type: "basic", basic: values({ username: a.username, password: safe(a.password, "password") }) };
      case "key": return { type: "apikey", apikey: values({ key: a.name, value: safe(a.value, "api_key"), in: a.in }) };
    }
  };
  const pairs = (list: readonly Pair[]): Json[] => list.filter((p) => p.name).map((p) => ({ key: p.name, value: p.value, ...(p.note ? { description: p.note } : {}), ...(p.on ? {} : { disabled: true }) }));
  const body = ({ body: b }: Request): Json | undefined => {
    const fields = (): Json[] => b.fields.filter((f) => f.name).map((f) => ({ key: f.name, ...(f.file ? { type: "file", src: f.value } : { type: "text", value: f.value }), ...(f.on ? {} : { disabled: true }), ...(f.note ? { description: f.note } : {}) }));
    switch (b.type) {
      case "none": return undefined;
      case "form": return { mode: "urlencoded", urlencoded: fields() };
      case "multipart": return { mode: "formdata", formdata: fields() };
      case "graphql": return { mode: "graphql", graphql: { query: b.text, variables: b.variables } };
      case "file": return { mode: "file", file: { src: b.file } };
      default: return { mode: "raw", raw: b.text, options: { raw: { language: b.type } } };
    }
  };
  const script = (r: Request): string[] => [
    ...r.checks.flatMap((k) => {
      if (k.kind === "status" && k.how === "is" && /^[\d,\s]+$/.test(k.value)) return [`pm.test("Status is ${k.value}", () => pm.expect(pm.response.code).to.be.oneOf([${k.value}]));`];
      if (k.kind === "time" && k.how === "below") return [`pm.test("Time is below ${k.value} ms", () => pm.expect(pm.response.responseTime).to.be.below(${Number(k.value) || 0}));`];
      if (k.kind === "header" && k.how === "exists") return [`pm.test("Header ${k.at}", () => pm.response.to.have.header(${JSON.stringify(k.at)}));`];
      return [];
    }),
    ...r.captures.filter((p) => p.from === "value" && /^[\w.[\]]+$/.test(p.at)).map((p) => `pm.collectionVariables.set(${JSON.stringify(p.into)}, pm.response.json().${p.at.replace(/\.(\d+)/g, "[$1]")});`),
  ];
  const item = (i: Item): Json => {
    if (i.kind === "folder") return { name: i.name, ...(i.note ? { description: i.note } : {}), item: i.items.map(item) };
    const query = i.query.filter((q) => q.on && q.name).map((q) => `${q.name}=${q.value}`).join("&");
    const lines = script(i);
    const [, host = "", path = ""] = /^(\{\{[^}]+\}\}|https?:\/\/[^/]+)?(.*)$/.exec(i.url) ?? [];
    return {
      name: i.name || i.url, ...(lines.length ? { event: [{ listen: "test", script: { type: "text/javascript", exec: lines } }] } : {}),
      request: {
        method: i.method, header: pairs(i.headers), auth: auth(i.auth), body: body(i), ...(i.note ? { description: i.note } : {}),
        url: { raw: `${i.url}${query ? `?${query}` : ""}`, ...(host ? { host: [host] } : {}), path: path.split("/").filter(Boolean), ...(i.query.length ? { query: pairs(i.query) } : {}), ...(i.path.length ? { variable: pairs(i.path) } : {}) },
      },
      response: [],
    };
  };
  return {
    info: { name: c.name, ...(c.note ? { description: c.note } : {}), schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" }, auth: auth(c.auth), item: c.items.map(item),
    variable: c.variables.map((v) => ({ key: v.name, value: v.secret ? "" : v.value, type: v.secret ? "secret" : "string" })),
  };
}
