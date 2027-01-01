/** What the API client keeps: collections of requests, and environments. */

export interface Pair {
  name: string;
  value: string;
  on: boolean;
  note?: string;
}
export interface FormField extends Pair {
  /** The value is the path of a file. */
  file?: boolean;
}
export interface Variable {
  name: string;
  value: string;
  /** Kept in the computer's secret store, and left out of every export. */
  secret: boolean;
}

export type Auth =
  | { type: "inherit" }
  | { type: "none" }
  | { type: "bearer"; token: string }
  | { type: "basic"; username: string; password: string }
  | { type: "key"; name: string; value: string; in: "header" | "query" };

export type BodyType = "none" | "json" | "form" | "multipart" | "text" | "xml" | "graphql" | "file";
export interface Body {
  type: BodyType;
  /** JSON, text, XML, or the query of GraphQL. */
  text: string;
  /** Of GraphQL, as JSON. */
  variables: string;
  fields: FormField[];
  file: string;
}

export type CheckKind = "status" | "time" | "header" | "value" | "text";
export interface Check {
  kind: CheckKind;
  /** The name of the header, or the path of the value: `data.0.id`. */
  at: string;
  how: "is" | "not" | "has" | "exists" | "missing" | "below" | "above";
  value: string;
}
/** A value of the answer that goes into a variable, for the requests after. */
export interface Capture {
  from: "value" | "header";
  at: string;
  into: string;
}

export interface Request {
  kind: "request";
  id: string;
  name: string;
  method: string;
  /** With `{{variables}}`, and `:name` for the parts of the path. */
  url: string;
  path: Pair[];
  query: Pair[];
  headers: Pair[];
  auth: Auth;
  body: Body;
  checks: Check[];
  captures: Capture[];
  /** Markdown. */
  note: string;
  /** The operation of the OpenAPI file it comes from: `GET /pets/{id}`. */
  operation: string | null;
}
export interface Folder {
  kind: "folder";
  id: string;
  name: string;
  note: string;
  items: Item[];
}
export type Item = Folder | Request;

/** Where the collection was read from, to read it again. */
export interface Source {
  type: "openapi" | "wordpress" | "routes";
  /** An address, or the path of a file. */
  from: string;
  /** The version the file said. */
  version: string;
  read_at: number;
}
export interface Collection {
  id: string;
  name: string;
  note: string;
  /** The local site it belongs to. */
  site: string | null;
  auth: Auth;
  variables: Variable[];
  items: Item[];
  source: Source | null;
}
export interface Environment {
  id: string;
  name: string;
  variables: Variable[];
}
export interface Workspace {
  version: 1;
  /** Requests in no collection: something tried once. */
  loose: Request[];
  collections: Collection[];
  environments: Environment[];
  /** The one in use. */
  environment: string | null;
}

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export const newId = (): string => crypto.randomUUID();
export const pair = (name = "", value = "", note?: string): Pair => ({ name, value, on: true, ...(note ? { note } : {}) });
export const emptyBody = (): Body => ({ type: "none", text: "", variables: "", fields: [], file: "" });

export function newRequest(more: Partial<Request> = {}): Request {
  return {
    kind: "request", id: newId(), name: "", method: "GET", url: "", path: [], query: [], headers: [], auth: { type: "inherit" }, body: emptyBody(), checks: [], captures: [],
    note: "", operation: null, ...more,
  };
}
export const newFolder = (name: string, items: Item[] = [], note = ""): Folder => ({ kind: "folder", id: newId(), name, note, items });
export function newCollection(name: string, more: Partial<Collection> = {}): Collection {
  return { id: newId(), name, note: "", site: null, auth: { type: "none" }, variables: [], items: [], source: null, ...more };
}
export const newEnvironment = (name: string, variables: Variable[] = []): Environment => ({ id: newId(), name, variables });
export const emptyWorkspace = (): Workspace => ({ version: 1, loose: [], collections: [], environments: [], environment: null });

// ── the tree ──

export function* requestsOf(items: readonly Item[]): Generator<Request> {
  for (const item of items) {
    if (item.kind === "request") yield item;
    else yield* requestsOf(item.items);
  }
}
export const countRequests = (items: readonly Item[]): number => [...requestsOf(items)].length;

/** The list an item is in, and where. */
export function placeOf(items: Item[], id: string): { list: Item[]; at: number } | null {
  for (const [at, item] of items.entries()) {
    if (item.id === id) return { list: items, at };
    const inside = item.kind === "folder" ? placeOf(item.items, id) : null;
    if (inside) return inside;
  }
  return null;
}
/** The folders around an item, the outermost first. */
export function foldersAbove(items: readonly Item[], id: string): Folder[] {
  for (const item of items) {
    if (item.id === id) return [];
    if (item.kind === "folder" && placeOf(item.items, id)) return [item, ...foldersAbove(item.items, id)];
  }
  return [];
}
/** What a request is called: its own name, or what it asks for. */
export function titleOf(r: Pick<Request, "name" | "url">): string {
  return r.name || r.url.replace(/^(\{\{[^}]*\}\}|https?:\/\/[^/]+)/, "") || "New request";
}
export function copyOf<T extends Item>(item: T): T {
  const copy = JSON.parse(JSON.stringify(item)) as T;
  const fresh = (i: Item): void => {
    i.id = newId();
    if (i.kind === "folder") i.items.forEach(fresh);
  };
  fresh(copy);
  return copy;
}
/** Moves an item into a list, before the one at `before` or at the end. A
 *  folder cannot go inside itself. */
export function move(from: Item[], id: string, to: Item[], before: string | null): boolean {
  const place = placeOf(from, id);
  const item = place?.list[place.at];
  if (!place || !item || before === id) return false;
  if (item.kind === "folder" && (item.items === to || placeOf(item.items, before ?? "") || holds(item, to))) return false;
  place.list.splice(place.at, 1);
  const at = before === null ? -1 : to.findIndex((i) => i.id === before);
  to.splice(at < 0 ? to.length : at, 0, item);
  return true;
}
const holds = (folder: Folder, list: Item[]): boolean => folder.items.some((i) => i.kind === "folder" && (i.items === list || holds(i, list)));

// ── what is secret ──

const SECRET_HEADER = /^(authorization|cookie|proxy-authorization)$|token|secret|api-?key/i;

/** Takes the secrets out of a workspace: they are kept apart from it. */
export function seal(workspace: Workspace): { workspace: Workspace & { has_secrets: boolean }; secrets: Record<string, string> } {
  const copy = JSON.parse(JSON.stringify(workspace)) as Workspace;
  const secrets: Record<string, string> = {};
  each(copy, (key, holder, field) => {
    const value = holder[field] as string;
    // A variable in the place of a secret is no secret, and says what is used.
    if (!value || /^\{\{[^}]+\}\}$/.test(value)) return;
    secrets[key] = value;
    holder[field] = "";
  });
  return { workspace: { ...copy, has_secrets: Object.keys(secrets).length > 0 }, secrets };
}
export function unseal(workspace: Workspace, secrets: Record<string, string>): Workspace {
  each(workspace, (key, holder, field) => {
    if (key in secrets) holder[field] = secrets[key];
  });
  return workspace;
}
function each(workspace: Workspace, see: (key: string, holder: Record<string, unknown>, field: string) => void): void {
  const auth = (id: string, a: Auth): void => {
    const field = { bearer: "token", basic: "password", key: "value" }[a.type as "bearer"];
    if (field) see(`auth/${id}`, a as unknown as Record<string, unknown>, field);
  };
  const variables = (id: string, list: Variable[]): void => list.filter((v) => v.secret).forEach((v) => see(`var/${id}/${v.name}`, v as unknown as Record<string, unknown>, "value"));
  const requests = (items: Item[]): void => {
    for (const r of requestsOf(items)) {
      auth(r.id, r.auth);
      r.headers.forEach((h, i) => SECRET_HEADER.test(h.name) && see(`header/${r.id}/${i}/${h.name}`, h as unknown as Record<string, unknown>, "value"));
    }
  };
  requests(workspace.loose);
  for (const c of workspace.collections) {
    auth(c.id, c.auth);
    variables(c.id, c.variables);
    requests(c.items);
  }
  for (const e of workspace.environments) variables(e.id, e.variables);
}
