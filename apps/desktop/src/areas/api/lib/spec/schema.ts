/** JSON Schema as API descriptions use it: an example of what it describes,
 *  its fields for a reader, and what in an answer is not as it says. */
import { has } from "../values";

export interface Schema {
  $ref?: string;
  type?: string | string[];
  format?: string;
  title?: string;
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  additionalProperties?: boolean | Schema;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  example?: unknown;
  examples?: unknown;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  nullable?: boolean;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  readOnly?: boolean;
  writeOnly?: boolean;
  deprecated?: boolean;
}
export type Root = Record<string, unknown>;

/** What a `#/…` reference leads to. Others lead to files that are not here. */
export function follow<T extends object>(root: Root, value: T | undefined, depth = 0): T | undefined {
  const ref = value && "$ref" in value ? (value as { $ref?: unknown }).$ref : undefined;
  if (typeof ref !== "string") return value;
  if (!ref.startsWith("#/") || depth > 20) return undefined;
  let at: unknown = root;
  for (const step of ref.slice(2).split("/")) {
    const key = decodeURIComponent(step).replace(/~1/g, "/").replace(/~0/g, "~");
    if (at === null || typeof at !== "object" || !has(at, key)) return undefined;
    at = (at as Root)[key];
  }
  return follow(root, at as T, depth + 1);
}

/** One schema from the parts of `allOf`, and the first of the alternatives. */
function whole(root: Root, given: Schema | undefined, depth = 0): Schema {
  const s = follow(root, given) ?? {};
  if (depth > 12) return s;
  const parts = [...(s.allOf ?? []), ...(s.oneOf ?? s.anyOf ?? []).filter((p) => typesOf(follow(root, p) ?? {})[0] !== "null").slice(0, 1)];
  if (!parts.length) return s;
  const { allOf: _a, oneOf: _o, anyOf: _y, ...own } = s;
  const all = [...parts.map((p) => whole(root, p, depth + 1)), own];
  return Object.assign({}, ...all, { properties: Object.assign({}, ...all.map((p) => p.properties)) as Schema["properties"], required: [...new Set(all.flatMap((p) => p.required ?? []))] }) as Schema;
}

export function typesOf(s: Schema): string[] {
  const named = Array.isArray(s.type) ? s.type : s.type ? [s.type] : Object.keys(s.properties ?? {}).length || s.additionalProperties ? ["object"] : s.items ? ["array"] : [];
  return s.nullable && named.length ? [...named, "null"] : named;
}

/** Something that is as the schema says. `sent` leaves out what only comes
 *  back, such as an id. */
export function exampleOf(root: Root, schema: Schema | undefined, sent = false, above: readonly string[] = []): unknown {
  const ref = schema?.$ref;
  if (ref && above.filter((r) => r === ref).length > 0) return null;
  const inside = ref ? [...above, ref] : above;
  const s = whole(root, schema);
  if (s.example !== undefined) return s.example;
  if (Array.isArray(s.examples) && s.examples.length) return s.examples[0];
  if (s.const !== undefined) return s.const;
  if (s.default !== undefined && s.default !== null) return s.default;
  if (s.enum?.length) return s.enum[0];
  if (inside.length > 6) return null;
  switch (typesOf(s).find((t) => t !== "null")) {
    case "object": {
      const fields = Object.entries(s.properties ?? {}).filter(([, p]) => !(sent && follow(root, p)?.readOnly) && !(!sent && follow(root, p)?.writeOnly));
      return Object.fromEntries(fields.map(([name, p]) => [name, named(name, p, exampleOf(root, p, sent, inside))]));
    }
    case "array": return [exampleOf(root, s.items, sent, inside)].filter((v) => v !== null);
    case "integer": return s.minimum ?? 1;
    case "number": return s.minimum ?? 9.99;
    case "boolean": return true;
    case "string": return textOf(s);
    default: return null;
  }
}
const textOf = (s: Schema): string =>
  ({ date: "2026-01-31", "date-time": "2026-01-31T10:00:00Z", time: "10:00:00", email: "ada@example.com", uuid: "3fa85f64-5717-4562-b3fc-2c963f66afa6", uri: "https://example.com", url: "https://example.com", ipv4: "192.0.2.1", password: "password", binary: "", byte: "aGVsbG8=" })[s.format ?? ""] ?? "text";
/** A name says more than "text" does. */
function named(name: string, s: Schema, made: unknown): unknown {
  if (made !== "text" || s.format) return made;
  const n = name.toLowerCase();
  if (n.includes("email")) return "ada@example.com";
  if (/^(full_?)?name$/.test(n)) return "Ada Bianchi";
  if (n.includes("phone")) return "+39 02 5550 1234";
  if (/url|link|website/.test(n)) return "https://example.com";
  if (n.includes("slug")) return "a-short-name";
  if (n.endsWith("_at")) return "2026-01-31T10:00:00Z";
  if (n.includes("currency")) return "EUR";
  if (n.includes("password")) return "password";
  return made;
}

/** A field as a reader wants it: one line, and how far inside it is. */
export interface FieldRow {
  name: string;
  path: string;
  depth: number;
  type: string;
  required: boolean;
  note: string;
  values: string[];
  deprecated: boolean;
}
/** Some descriptions nest without an end: there is no use in more. */
const MOST_FIELDS = 300;
export function fieldsOf(root: Root, schema: Schema | undefined): FieldRow[] {
  return inner(root, schema, 0, "", [], { left: MOST_FIELDS });
}
function inner(root: Root, schema: Schema | undefined, depth: number, path: string, above: readonly string[], room: { left: number }): FieldRow[] {
  const ref = schema?.$ref;
  if (depth > 4 || room.left <= 0 || (ref && above.includes(ref))) return [];
  const inside = ref ? [...above, ref] : above;
  const s = whole(root, schema);
  if (typesOf(s).includes("array")) return inner(root, s.items, depth, path ? `${path}[]` : "[]", inside, room);
  return Object.entries(s.properties ?? {}).flatMap(([name, given]) => {
    if ((room.left -= 1) < 0) return [];
    const p = whole(root, given);
    const at = path ? `${path}.${name}` : name;
    return [
      { name, path: at, depth, type: typeText(root, given), required: s.required?.includes(name) ?? false, note: p.description ?? "", values: (p.enum ?? []).map((v) => String(v)), deprecated: p.deprecated ?? false },
      ...inner(root, given, depth + 1, at, inside, room),
    ];
  });
}
export function typeText(root: Root, schema: Schema | undefined): string {
  const s = whole(root, schema);
  const types = typesOf(s);
  const name = types.filter((t) => t !== "null").map((t) => (t === "array" ? `list of ${typeText(root, s.items)}` : t === "object" ? (schema?.$ref?.split("/").pop() ?? "object") : (s.format && s.format !== "float" && s.format !== "int64" && s.format !== "int32" ? s.format : t)));
  return [name.join(" or ") || (s.enum ? "one of" : "anything"), types.includes("null") ? "or null" : ""].filter(Boolean).join(" ");
}

/** Where a value is not as the schema says, in words. */
export function departures(root: Root, schema: Schema | undefined, value: unknown, path = "", out: string[] = [], depth = 0): string[] {
  const s = follow(root, schema);
  if (!s || out.length >= 20 || depth > 20) return out;
  const at = path || "The answer";
  for (const part of s.allOf ?? []) departures(root, part, value, path, out, depth + 1);
  const ways = s.oneOf ?? s.anyOf;
  if (ways?.length && !ways.some((way) => departures(root, way, value, path, [], depth + 1).length === 0)) out.push(`${at} is none of what it can be.`);
  const types = typesOf(s);
  const is = kindOf(value);
  if (types.length && !types.some((t) => t === is || (t === "number" && is === "integer"))) {
    // PHP writes an empty object as a list.
    if (!(types.includes("object") && Array.isArray(value) && value.length === 0)) out.push(`${at} should be ${types.join(" or ")}, and is ${is}.`);
    return out;
  }
  if (s.enum && value !== null && !s.enum.includes(value)) out.push(`${at} is ${JSON.stringify(value)}, which is not one of its values.`);
  if (Array.isArray(value)) value.slice(0, 20).forEach((v, i) => departures(root, s.items, v, `${path}[${i}]`, out, depth + 1));
  else if (value !== null && typeof value === "object") {
    const fields = value as Root;
    for (const name of s.required ?? []) if (!has(fields, name) && !follow(root, s.properties?.[name])?.writeOnly) out.push(`${path ? `${path}.` : ""}${name} is missing.`);
    for (const [name, p] of Object.entries(s.properties ?? {})) if (has(fields, name)) departures(root, p, fields[name], path ? `${path}.${name}` : name, out, depth + 1);
  }
  return out;
}
const kindOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "number" ? (Number.isInteger(v) ? "integer" : "number") : typeof v);
