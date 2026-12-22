/** What is open of a Redis server: the keys found, the key on screen, the
 *  console. Kept like a workspace, so nothing is lost by looking elsewhere. */
import { markRaw, reactive } from "vue";

import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import {
  redisConsole,
  redisDatabases,
  redisDelete,
  redisEdit,
  redisEntries,
  redisRisk,
  redisScan,
  type ConsoleLine,
  type Input,
  type KeyEdit,
  type KeyEntries,
  type KeyInfo,
  type Keyspace,
} from "../api";
import { ask } from "../ask";
import { shown } from "../grid";
import { told } from "../sshStep";
import type { Workspace } from "../workspace";

export const KEY_KINDS = ["string", "hash", "list", "set", "zset", "stream"];
const SCAN = 200;
const ENTRIES = 200;

export interface Exchange {
  id: number;
  database: number;
  line: string;
  answer: ConsoleLine[] | null;
  error: string | null;
}

export interface RedisSpace {
  database: number;
  databases: Keyspace[];
  view: "key" | "console" | "server";
  /** As typed: words are looked for anywhere, `*` and `?` make it a pattern. */
  search: string;
  kind: string;
  keys: KeyInfo[];
  /** Where the search goes on; null when it is over. */
  cursor: string | null;
  scanning: boolean;
  scanned: boolean;
  error: string | null;
  selected: Input | null;
  entries: KeyEntries | null;
  /** Which entries of the key: the same rules as the search. */
  within: string;
  loadingKey: boolean;
  keyError: string | null;
  console: Exchange[];
  typed: string[];
  asking: boolean;
}

const spaces = reactive(new Map<string, RedisSpace>());

export function redisSpace(ws: Workspace): RedisSpace {
  const known = spaces.get(ws.id);
  if (known) return known;
  spaces.set(ws.id, {
    database: Number(ws.database || ws.opened?.database || 0) || 0,
    databases: [],
    view: "key",
    search: "",
    kind: "",
    keys: [],
    cursor: null,
    scanning: false,
    scanned: false,
    error: null,
    selected: null,
    entries: null,
    within: "",
    loadingKey: false,
    keyError: null,
    console: [],
    typed: [],
    asking: false,
  });
  return spaces.get(ws.id)!;
}

export const sameName = (a: Input | null, b: Input | null): boolean => JSON.stringify(a) === JSON.stringify(b);
export const nameOf = (name: Input): string => shown(name);

/** The pattern a search stands for. */
export function patternOf(search: string): string {
  const text = search.trim();
  if (!text) return "*";
  return /[*?[\]]/.test(text) ? text : `*${text.replace(/\\/g, "\\\\")}*`;
}

const latest = new Map<string, number>();
function turn(ws: Workspace, what: string): () => boolean {
  const key = `${ws.id} ${what}`;
  const mine = (latest.get(key) ?? 0) + 1;
  latest.set(key, mine);
  return () => latest.get(key) === mine;
}

export async function loadKeyspaces(ws: Workspace): Promise<void> {
  try {
    redisSpace(ws).databases = await redisDatabases(ws.id);
  } catch {
    // The list is a convenience: the database at hand works without it.
  }
}

/** Looks for keys, from the start or onwards. A round of SCAN can come back
 *  empty in a large keyspace, so it goes on until there is something to show. */
export async function scan(ws: Workspace, more = false): Promise<void> {
  const space = redisSpace(ws);
  const mine = turn(ws, "scan");
  space.scanning = true;
  space.error = null;
  if (!more) space.cursor = "0";
  const found = more ? [...space.keys] : [];
  const seen = new Set(found.map((k) => JSON.stringify(k.name)));
  const before = found.length;
  try {
    for (let round = 0; round < 50 && space.cursor !== null; round += 1) {
      const { keys, cursor } = await redisScan(ws.id, space.database, {
        cursor: space.cursor,
        pattern: patternOf(space.search),
        kind: space.kind,
        count: SCAN,
      });
      if (!mine()) return;
      for (const key of keys) {
        const id = JSON.stringify(key.name);
        if (seen.has(id)) continue;
        seen.add(id);
        found.push(key);
      }
      space.cursor = cursor;
      if (found.length - before >= SCAN / 2) break;
    }
    space.keys = markRaw(found.sort((a, b) => nameOf(a.name).localeCompare(nameOf(b.name), "en", { numeric: true })));
    space.scanned = true;
  } catch (e) {
    if (mine()) space.error = told(ws, e);
  } finally {
    if (mine()) space.scanning = false;
  }
}

export async function chooseKeyspace(ws: Workspace, database: number): Promise<void> {
  const space = redisSpace(ws);
  if (space.database === database) return;
  Object.assign(space, { database, keys: [], cursor: null, scanned: false, selected: null, entries: null, keyError: null });
  await scan(ws);
}

export async function openKey(ws: Workspace, name: Input): Promise<void> {
  const space = redisSpace(ws);
  space.view = "key";
  if (!sameName(space.selected, name)) {
    space.selected = name;
    space.within = "";
    space.entries = null;
  }
  await loadKey(ws);
}

export async function loadKey(ws: Workspace, more = false): Promise<void> {
  const space = redisSpace(ws);
  const name = space.selected;
  if (name === null) return;
  const mine = turn(ws, "key");
  const known = more ? space.entries : null;
  space.loadingKey = true;
  space.keyError = null;
  try {
    const page = { cursor: known?.cursor ?? "", pattern: space.within.trim() ? patternOf(space.within) : "", count: ENTRIES };
    const next = await redisEntries(ws.id, space.database, name, page);
    if (!mine()) return;
    space.entries = markRaw(known ? { ...next, entries: [...known.entries, ...next.entries] } : next);
  } catch (e) {
    if (mine()) {
      space.entries = null;
      space.keyError = (e as IpcError).message;
    }
  } finally {
    if (mine()) space.loadingKey = false;
  }
}

/** On a production server every change is asked about first. */
async function agreed(ws: Workspace, what: string): Promise<boolean> {
  if (ws.opened?.environment !== "production") return true;
  return ask({ title: `Change ${ws.opened.name}, in production?`, body: what, confirmLabel: "Change it", tone: "danger" });
}

/** Makes a change to a key. Returns what went wrong, or null; undefined when
 *  the user thought better of it. */
export async function changeKey(ws: Workspace, key: Input, edit: KeyEdit, what: string): Promise<string | null | undefined> {
  const space = redisSpace(ws);
  if (!(await agreed(ws, what))) return undefined;
  try {
    await redisEdit(ws.id, space.database, key, edit);
  } catch (e) {
    return (e as IpcError).message;
  }
  if (edit.type === "create" || edit.type === "rename") {
    await scan(ws);
    await openKey(ws, edit.type === "rename" ? edit.to : key);
    void loadKeyspaces(ws);
  } else if (sameName(space.selected, key)) {
    await loadKey(ws);
    if (space.keyError && edit.type === "remove") {
      // Its last entry went, and the key with it.
      space.keyError = null;
      space.selected = null;
      await scan(ws);
    }
  }
  return null;
}

export async function deleteKeys(ws: Workspace, keys: Input[]): Promise<boolean> {
  const space = redisSpace(ws);
  const production = ws.opened?.environment === "production";
  const one = keys.length === 1 ? nameOf(keys[0]!) : `${keys.length} keys`;
  const yes = await ask({
    title: production ? `Delete ${one} from ${ws.opened!.name}, in production?` : `Delete ${one}?`,
    body: keys.length === 1 ? "The key goes for good, with what it holds." : "They go for good, with what they hold.",
    ...(keys.length > 1 ? { lines: keys.slice(0, 50).map(nameOf), code: true } : {}),
    confirmLabel: keys.length === 1 ? "Delete the key" : `Delete ${keys.length} keys`,
    tone: "danger",
    ...(production && keys.length > 1 ? { typeName: ws.opened!.name } : {}),
  });
  if (!yes) return false;
  try {
    await redisDelete(ws.id, space.database, keys);
    const gone = new Set(keys.map((k) => JSON.stringify(k)));
    space.keys = markRaw(space.keys.filter((k) => !gone.has(JSON.stringify(k.name))));
    if (space.selected !== null && gone.has(JSON.stringify(space.selected))) Object.assign(space, { selected: null, entries: null });
    void loadKeyspaces(ws);
    return true;
  } catch (e) {
    useToast().error("Couldn't delete", (e as IpcError).message);
    return false;
  }
}

let exchange = 0;
/** Runs a console line, after asking when it changes much. */
export async function send(ws: Workspace, line: string): Promise<void> {
  const space = redisSpace(ws);
  const text = line.trim();
  if (!text || space.asking) return;
  const production = ws.opened?.environment === "production";
  const say = (answer: ConsoleLine[] | null, error: string | null): void => {
    exchange += 1;
    space.console.push({ id: exchange, database: space.database, line: text, answer, error });
    if (space.console.length > 300) space.console.splice(0, space.console.length - 300);
  };
  space.asking = true;
  try {
    const risk = await redisRisk(text);
    if (risk === "danger" || (risk === "write" && production)) {
      const yes = await ask({
        title: production ? `Run this on ${ws.opened!.name}, in production?` : "Run this command?",
        body: risk === "danger" ? "It can take away a lot at once, or hold the whole server up." : "It changes a production server.",
        lines: [text],
        code: true,
        confirmLabel: "Run it",
        tone: "danger",
        ...(risk === "danger" && production ? { typeName: ws.opened!.name } : {}),
      });
      if (!yes) return;
    }
    // A password in the line is not kept for the arrow up.
    if (!/^\s*(auth|acl|config\s+set\s+\S*(pass|auth))/i.test(text)) space.typed = [...space.typed.filter((t) => t !== text), text].slice(-100);
    say(await redisConsole(ws.id, space.database, text), null);
  } catch (e) {
    say(null, (e as IpcError).message);
  } finally {
    space.asking = false;
  }
}

/** "3 h 12 min", for how long a key still lives. */
export function lifetime(ms: number | null): string {
  if (ms === null) return "Never expires";
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 && s < 600 ? ` ${s % 60} s` : ""}`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)} min` : ""}`;
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3600);
  return `${days} ${days === 1 ? "day" : "days"}${hours && days < 7 ? ` ${hours} h` : ""}`;
}

/** The same in one unit, for a list. */
export function shortLifetime(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`;
}

/** "90", "15m", "2h" or "7d" in milliseconds; null for something else. */
export function parseLifetime(text: string): number | null {
  const found = /^\s*(\d+)\s*(s|m|min|h|d|w)?\s*$/i.exec(text);
  if (!found) return null;
  const units: Record<string, number> = { s: 1, m: 60, min: 60, h: 3600, d: 86_400, w: 604_800 };
  const ms = Number(found[1]) * units[(found[2] ?? "s").toLowerCase()]! * 1000;
  return ms > 0 ? ms : null;
}

export function resetRedis(): void {
  spaces.clear();
}
