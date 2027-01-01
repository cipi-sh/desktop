/** From a request as it is written to what goes out. */
import type { Ask, Sent } from "../backend";
import { toBase64, utf8 } from "@/areas/toolbox/lib/encode";

import type { Auth, Pair, Request } from "./model";
import { fill, fillJson, type Scope } from "./variables";

const on = (pairs: readonly Pair[]): Pair[] => pairs.filter((p) => p.on && p.name.trim());
/** As `encodeURIComponent`, without the characters a query takes as they are. */
const encode = (text: string): string => encodeURIComponent(text).replace(/%(2C|3A|40|24|2F|5B|5D)/gi, decodeURIComponent);

export const PATH_PART = /(?<=\/):([A-Za-z_][\w-]*)/g;
/** The names in the path: `/users/:id`. */
export const pathNames = (url: string): string[] => [...new Set([...withoutQuery(url).matchAll(PATH_PART)].map((m) => m[1] ?? ""))];
const withoutQuery = (url: string): string => url.split(/[?#]/)[0] ?? "";

/** Splits what was typed: what is after the question mark goes to the table. */
export function splitUrl(typed: string): { url: string; query: Pair[] | null } {
  const at = typed.indexOf("?");
  if (at < 0) return { url: typed, query: null };
  const query = typed.slice(at + 1).split("#")[0] ?? "";
  const plain = (text: string): string => {
    try {
      return decodeURIComponent(text.replace(/\+/g, " "));
    } catch {
      return text;
    }
  };
  return { url: typed.slice(0, at), query: query.split("&").filter(Boolean).map((part) => {
    const cut = part.indexOf("=");
    return { name: plain(cut < 0 ? part : part.slice(0, cut)), value: cut < 0 ? "" : plain(part.slice(cut + 1)), on: true };
  }) };
}

export interface Built {
  ask: Ask;
  /** Variables without a value. */
  missing: string[];
}

export interface Options {
  /** What a request that says "as the collection" uses. */
  inherited: Auth;
  follow: boolean;
  insecure: boolean;
  timeout: number | null;
}

export function build(r: Request, scope: Scope, options: Options): Built {
  const missing = new Set<string>();
  const put = (text: string): string => fill(text, scope, missing);
  const headers = on(r.headers).map((h): [string, string] => [put(h.name).trim(), put(h.value)]);
  const has = (name: string): boolean => headers.some(([n]) => n.toLowerCase() === name);
  const query = on(r.query).map((q): [string, string] => [put(q.name), put(q.value)]);

  const auth = r.auth.type === "inherit" ? options.inherited : r.auth;
  if (auth.type === "bearer" && auth.token && !has("authorization")) headers.push(["Authorization", `Bearer ${put(auth.token)}`]);
  if (auth.type === "basic" && !has("authorization")) headers.push(["Authorization", `Basic ${toBase64(utf8(`${put(auth.username)}:${put(auth.password)}`))}`]);
  if (auth.type === "key" && auth.name) (auth.in === "query" ? query : headers).push([put(auth.name), put(auth.value)]);

  const body = bodyOf(r, put, (text) => fillJson(text, scope, missing));
  if (body.type && !has("content-type")) headers.push(["Content-Type", body.type]);

  const values = new Map(r.path.map((p) => [p.name, put(p.value)]));
  let url = put(r.url.trim()).replace(PATH_PART, (whole, name: string) => {
    const value = values.get(name);
    if (!value) missing.add(name);
    return value ? encodeURIComponent(value) : whole;
  });
  if (query.length) url += `${url.includes("?") ? "&" : "?"}${query.map(([n, v]) => `${encode(n)}=${encode(v)}`).join("&")}`;
  return {
    ask: { url, method: r.method, headers, body: body.text, form: body.form, file: body.file, follow: options.follow, insecure: options.insecure, timeout: options.timeout, binary: true },
    missing: [...missing],
  };
}

function bodyOf({ method, body }: Request, put: (text: string) => string, json: (text: string) => string): { text: string | null; form: Sent[]; file: string | null; type: string | null } {
  const nothing = { text: null, form: [], file: null, type: null };
  if (["GET", "HEAD"].includes(method) && body.type !== "json") return nothing;
  switch (body.type) {
    case "none": return nothing;
    case "json": return body.text.trim() ? { ...nothing, text: json(body.text), type: "application/json" } : nothing;
    case "xml": return { ...nothing, text: put(body.text), type: "application/xml" };
    case "text": return { ...nothing, text: put(body.text), type: "text/plain" };
    case "form": return { ...nothing, text: on(body.fields).map((f) => `${encodeURIComponent(put(f.name))}=${encodeURIComponent(put(f.value))}`).join("&"), type: "application/x-www-form-urlencoded" };
    case "graphql": {
      let variables: unknown = {};
      try {
        variables = JSON.parse(json(body.variables) || "{}");
      } catch {
        throw new Error("The variables of the query are not JSON.");
      }
      return { ...nothing, text: JSON.stringify({ query: put(body.text), variables }), type: "application/json" };
    }
    case "file": return { ...nothing, file: body.file || null, type: "application/octet-stream" };
    case "multipart": return { ...nothing, form: on(body.fields).map((f) => ("file" in f && f.file ? { name: put(f.name), value: "", file: f.value } : { name: put(f.name), value: put(f.value), file: null })) };
  }
}
