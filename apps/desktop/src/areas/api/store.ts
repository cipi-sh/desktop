/** The collections and everything done with them, one copy for the window. */
import { computed, reactive, ref, shallowReactive, watch } from "vue";

import { runIn, readFile as readSiteFile, stopRun } from "@/areas/site/api";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";

import * as backend from "./backend";
import type { Exchange } from "./backend";
import { capture, runChecks, seemsSecret, type Result } from "./lib/checks";
import { discover, understand, type Found, type Reach } from "./lib/discover";
import {
  copyOf, emptyWorkspace, foldersAbove, newRequest, placeOf, requestsOf, seal, titleOf, unseal, type Auth, type Collection, type Environment, type Item, type Request, type Variable, type Workspace,
} from "./lib/model";
import { build, type Built } from "./lib/send";
import { departures } from "./lib/spec/schema";
import { parse, readSpec, refresh as merge, type Operation, type Refreshed, type Spec } from "./lib/spec/read";
import { jsonOf } from "./lib/checks";
import { fill, scopeOf, type Scope } from "./lib/variables";

export interface Answered {
  at: number;
  exchange: Exchange | null;
  /** Why there is no answer. */
  error: { code: string; message: string } | null;
  results: Result[];
  /** Variables that were set from it, and those it did not have. */
  set: string[];
  lost: string[];
  /** Where it is not as the description says. */
  departs: string[];
}

const workspace = reactive<Workspace>(emptyWorkspace());
const ready = ref(false);
const problem = ref<IpcError | null>(null);
/** The secrets were not given by the system: they must not be written over. */
const locked = ref<string | null>(null);
const answers = shallowReactive(new Map<string, Answered>());
const waiting = shallowReactive(new Map<string, string>());
/** Variables a request lacks, until they have a value. */
const missing = shallowReactive(new Map<string, string[]>());
/** Hosts whose certificate is not checked, until the app closes. */
const trusted = reactive(new Set<string>());
const specs = shallowReactive(new Map<string, Spec>());

/** What was sent lately, without its values: only the address as it is written. */
export interface Sent {
  id: string;
  method: string;
  url: string;
  /** Null when nothing answered. */
  status: number | null;
  time: number;
  at: number;
}
const SENT = "cipi.api.sent";
const sent = ref<Sent[]>(JSON.parse(localStorage.getItem(SENT) ?? "[]") as Sent[]);
function remember(r: Request, done: Answered): void {
  const one: Sent = { id: r.id, method: r.method, url: r.url, status: done.exchange?.status ?? null, time: done.exchange?.timing.total ?? 0, at: done.at };
  sent.value = [one, ...sent.value.filter((s) => s.id !== r.id)].slice(0, 30);
  localStorage.setItem(SENT, JSON.stringify(sent.value));
}

// ── kept on disk ──

let started: Promise<void> | null = null;
let timer = 0;
let written = { secrets: "{}", workspace: "" };

function start(): Promise<void> {
  return (started ??= load());
}
async function load(): Promise<void> {
  try {
    const kept = await backend.load();
    if (kept.workspace) {
      const { has_secrets: _, ...own } = kept.workspace as Workspace & { has_secrets?: boolean };
      Object.assign(workspace, emptyWorkspace(), unseal(own, kept.secrets));
    }
    locked.value = kept.locked;
    written = { secrets: JSON.stringify(seal(workspace).secrets), workspace: "" };
    ready.value = true;
    problem.value = null;
    watch(workspace, later, { deep: true });
  } catch (e) {
    problem.value = e as IpcError;
    started = null;
  }
}
function later(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 500);
}
/** Writes now what waits to be written. */
export async function flush(): Promise<void> {
  window.clearTimeout(timer);
  if (!ready.value) return;
  const { workspace: plain, secrets } = seal(workspace);
  const [now, kept] = [JSON.stringify(plain), JSON.stringify(secrets)];
  if (now === written.workspace && kept === written.secrets) return;
  const changed = kept !== written.secrets;
  const before = written;
  written = { secrets: kept, workspace: now };
  try {
    await backend.save(plain, changed && !locked.value ? secrets : null);
  } catch (e) {
    written = before;
    useToast().error("The collections could not be saved", (e as IpcError).message);
  }
}
if (typeof window !== "undefined") window.addEventListener("pagehide", () => void flush());

// ── finding ──

function collectionOf(id: string): Collection | null {
  return workspace.collections.find((c) => placeOf(c.items, id) !== null) ?? null;
}
function requestOf(id: string): Request | null {
  const loose = workspace.loose.find((r) => r.id === id);
  if (loose) return loose;
  for (const c of workspace.collections) for (const r of requestsOf(c.items)) if (r.id === id) return r;
  return null;
}
const environment = computed<Environment | null>(() => workspace.environments.find((e) => e.id === workspace.environment) ?? null);
const scopeFor = (id: string): Scope => scopeOf(collectionOf(id), environment.value);

// ── sending ──

const host = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};
export function built(r: Request): Built {
  const collection = collectionOf(r.id);
  const auth: Auth = collection?.auth ?? { type: "none" };
  const made = build(r, scopeOf(collection, environment.value), { inherited: auth, follow: true, insecure: false, timeout: null });
  if (!/^https?:\/\//i.test(made.ask.url) && !made.missing.length) made.ask.url = `https://${made.ask.url}`;
  made.ask.insecure = trusted.has(host(made.ask.url));
  return made;
}

/** Sends a request and keeps what came back. Null when it was not sent. */
async function send(id: string): Promise<Answered | null> {
  const r = requestOf(id);
  if (!r || waiting.has(id) || !r.url.trim()) return null;
  const done: Answered = { at: Date.now(), exchange: null, error: null, results: [], set: [], lost: [], departs: [] };
  try {
    const { ask, missing: lacks } = built(r);
    if (lacks.length) {
      missing.set(id, lacks);
      return null;
    }
    missing.delete(id);
    const run = crypto.randomUUID();
    waiting.set(id, run);
    const exchange = await backend.send(run, ask);
    done.exchange = exchange;
    const scope = scopeFor(id);
    done.results = runChecks(r.checks, exchange, (t) => fill(t, scope));
    const taken = capture(r.captures, exchange);
    for (const { name, value } of taken.set) setVariable(name, value, collectionOf(id));
    done.set = taken.set.map((s) => s.name);
    done.lost = taken.lost;
    done.departs = departs(r, exchange);
  } catch (e) {
    const { code = "", message } = e as IpcError;
    done.error = { code, message };
  } finally {
    waiting.delete(id);
  }
  if (done.error?.code === "stopped") return null;
  answers.set(id, done);
  remember(r, done);
  return done;
}
const stop = (id: string): void => {
  const run = waiting.get(id);
  if (run) void backend.stop(run);
};

/** Into the environment in use when it has one of that name, or else the
 *  collection, where it is made when it is new. */
function setVariable(name: string, value: string, collection: Collection | null): void {
  const lists = [environment.value?.variables, collection?.variables].filter((l): l is Variable[] => !!l);
  const there = lists.map((l) => l.find((v) => v.name === name)).find((v) => v);
  if (there) there.value = value;
  else {
    const into = collection?.variables ?? environment.value?.variables;
    if (into) into.push({ name, value, secret: seemsSecret(name) });
    else addEnvironment("Mine", [{ name, value, secret: seemsSecret(name) }]);
  }
}
function addEnvironment(name: string, variables: Variable[] = []): Environment {
  const made: Environment = { id: crypto.randomUUID(), name, variables };
  workspace.environments.push(made);
  workspace.environment = made.id;
  return made;
}

// ── what the file of the API says ──

function operationOf(r: Request): { spec: Spec; operation: Operation } | null {
  const spec = r.operation ? specs.get(collectionOf(r.id)?.id ?? "") : undefined;
  const operation = spec?.operations.find((o) => o.key === r.operation);
  return spec && operation ? { spec, operation } : null;
}
function departs(r: Request, exchange: Exchange): string[] {
  const known = operationOf(r);
  if (!known || exchange.cut) return [];
  const { answers: list } = known.operation;
  if (!list.length) return [];
  const status = String(exchange.status);
  const said = list.find((a) => a.status === status) ?? list.find((a) => a.status.toUpperCase() === `${status[0]}XX`) ?? list.find((a) => a.status === "default");
  if (!said) return [`The status ${status} is not among those it describes: ${list.map((a) => a.status).join(", ")}.`];
  const data = jsonOf(exchange);
  return said.schema && data !== undefined ? departures(known.spec.root, said.schema, data) : [];
}

const PLAIN = { headers: [["Accept", "application/json, application/yaml;q=0.9, text/html;q=0.8, */*;q=0.5"]] as [string, string][], body: null, form: [], file: null, follow: true, insecure: false, binary: false, method: "GET" };
/** What `discover` uses to look around: requests, and the files of a site. */
export function reachOf(site: SiteEntry | null): Reach {
  return {
    get: async (url) => {
      const e = await backend.send(crypto.randomUUID(), { ...PLAIN, url, timeout: 12, large: true }).catch(() => null);
      return e && { status: e.status, body: e.cut ? "" : e.body, url: e.url };
    },
    ...(site
      ? {
          read: (path: string) => readSiteFile(site.name, path).then((f) => f.text, () => null),
          artisan: async (args: string[]) => {
            const lines: string[] = [];
            const run = crypto.randomUUID();
            const late = window.setTimeout(() => void stopRun(run).catch(() => undefined), 20_000);
            const status = await runIn(site.name, run, ["php", "artisan", ...args], (line) => lines.push(line)).catch(() => 1);
            window.clearTimeout(late);
            return status === 0 ? lines.join("\n") : null;
          },
        }
      : {}),
  };
}

/** The description of a collection, read where it came from. */
async function readAgain(c: Collection): Promise<Spec> {
  const { source } = c;
  if (!source || source.type !== "openapi") throw new Error("This collection does not come from an OpenAPI file.");
  const text = await textOf(c);
  const data = await parse(text);
  const spec = readSpec(data);
  specs.set(c.id, spec);
  return spec;
}
async function textOf(c: Collection): Promise<string> {
  const from = c.source?.from ?? "";
  if (/^https?:/.test(from)) {
    const e = await backend.send(crypto.randomUUID(), { ...PLAIN, url: from, timeout: 30, large: true });
    if (e.status !== 200) throw new Error(`${from} answered ${e.status}.`);
    return e.body;
  }
  if (c.site && !/^(\/|[A-Za-z]:)/.test(from)) return (await readSiteFile(c.site, from)).text;
  return backend.readFile(from);
}
/** Reads the file again and brings the collection up to it. */
async function refreshCollection(c: Collection): Promise<Refreshed> {
  const spec = await readAgain(c);
  const done = merge(c, spec);
  if (c.source) Object.assign(c.source, { version: spec.version, read_at: Date.now() });
  return done;
}

// ── changing the tree ──

function addCollection(c: Collection, spec: Spec | null = null): Collection {
  workspace.collections.push(c);
  const kept = workspace.collections[workspace.collections.length - 1] as Collection;
  if (spec) specs.set(kept.id, spec);
  return kept;
}
function addRequest(into: Item[] | null, more: Partial<Request> = {}): Request {
  const r = newRequest(more);
  (into ?? (workspace.loose as Item[])).push(r);
  return requestOf(r.id) as Request;
}
function remove(id: string): (() => void) | null {
  const lists: Item[][] = [workspace.loose, ...workspace.collections.map((c) => c.items)];
  for (const list of lists) {
    const place = placeOf(list, id);
    const item = place?.list[place.at];
    if (!place || !item) continue;
    place.list.splice(place.at, 1);
    return () => void place.list.splice(place.at, 0, item);
  }
  const at = workspace.collections.findIndex((c) => c.id === id);
  const gone = workspace.collections[at];
  if (!gone) return null;
  workspace.collections.splice(at, 1);
  return () => void workspace.collections.splice(at, 0, gone);
}
function duplicate(id: string): Item | null {
  for (const list of [workspace.loose as Item[], ...workspace.collections.map((c) => c.items)]) {
    const place = placeOf(list, id);
    const item = place?.list[place.at];
    if (!place || !item) continue;
    const copy = copyOf(item);
    copy.name = `${item.kind === "request" ? titleOf(item) : item.name} copy`;
    place.list.splice(place.at + 1, 0, copy);
    return copy;
  }
  return null;
}

export function useApi() {
  void start();
  return {
    workspace, ready, problem, locked, answers, sent, waiting, missing, trusted, specs, environment, retry: start, collectionOf, requestOf, scopeFor, send, stop, setVariable, addEnvironment, operationOf, readAgain,
    refreshCollection, addCollection, addRequest, remove, duplicate, foldersOf: (id: string) => foldersAbove(collectionOf(id)?.items ?? [], id), host,
  };
}
export type Api = ReturnType<typeof useApi>;

// ── the APIs of the sites ──

export interface SiteApis {
  state: "looking" | "done";
  found: Found[];
  at: number;
}
const sites = reactive(new Map<string, SiteApis>());
/** Looks for the APIs of a site, once in a while. */
export async function lookAt(site: SiteEntry, url: string, again = false): Promise<void> {
  const known = sites.get(site.name);
  if (known?.state === "looking" || (known && !again && Date.now() - known.at < 600_000)) return;
  sites.set(site.name, { state: "looking", found: known?.found ?? [], at: Date.now() });
  const found = await discover(url, reachOf(site), { name: site.name, laravel: site.framework === "laravel" }).catch(() => []);
  sites.set(site.name, { state: "done", found: found.map((f) => Object.freeze(f)), at: Date.now() });
}
export const siteApis = (name: string): SiteApis | undefined => sites.get(name);
export { understand };

/** Test-only: as the first time. */
export function resetApi(): void {
  window.clearTimeout(timer);
  started = null;
  ready.value = false;
  Object.assign(workspace, emptyWorkspace());
  for (const map of [answers, waiting, missing, specs, sites]) map.clear();
  trusted.clear();
  sent.value = [];
}
