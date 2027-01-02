/**
 * The open databases. A workspace outlives its page: tabs, results and unsaved
 * changes stay while the user is elsewhere in the app, and which tabs there
 * were is remembered for the next time.
 */
import { computed, effectScope, markRaw, reactive, shallowRef, watch, type ComputedRef } from "vue";

import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { peekVault } from "../useVault";
import {
  dbCancel,
  dbClose,
  dbCloseLane,
  dbCount,
  dbDatabases,
  dbExplain,
  dbNames,
  dbObjects,
  dbOpen,
  dbPage,
  dbReadScript,
  dbRun,
  dbSsh,
  type DatabaseEntry,
  type DbObject,
  type Filter,
  type Names,
  type Objects,
  type Opened,
  type Page,
  type Place,
  type Query,
  type Ran,
  type SavedQuery,
  type Table,
  type TableEntry,
  type TableKind,
  type TransactionState,
} from "./api";
import { ask, questionFor } from "./ask";
import { forget as forgetDiagrams, resetDiagrams } from "./diagram/store";
import { parseLocalId } from "./engines";
import { describe, nothingPending, summary, type Pending } from "./grid";
import { readHistory, remember, type Past } from "./history";
import { sshStep, told, type SshStep } from "./sshStep";

export const PAGE_SIZES = [50, 100, 200, 500, 1000];
/** Counting stops here, until the user asks for all of it. */
export const COUNT_LIMIT = 200_000;
export const OVERVIEW = "overview";

export interface FilterDraft {
  open: boolean;
  filters: Filter[];
  any: boolean;
  raw: string;
}

export interface TableTab {
  kind: "table";
  id: string;
  database: string;
  schema: string;
  name: string;
  tableKind: TableKind;
  view: "data" | "structure" | "diagram" | "definition";
  /** Only looked at: the next table opened takes its place. */
  preview: boolean;
  /** What is shown. */
  query: Query;
  /** The filters being written. */
  draft: FilterDraft;
  table: Table | null;
  page: Page | null;
  loading: boolean;
  error: string | null;
  count: { rows: number; capped: boolean } | null;
  counting: boolean;
  pending: Pending;
  /** Why the last save was refused, and the row it was about. */
  refused: { row: string | null; message: string } | null;
  widths: Record<string, number>;
  panel: boolean;
}

export interface QueryTab {
  kind: "query";
  id: string;
  title: string;
  database: string;
  text: string;
  /** The saved query it is, if it is one, and its text as saved. */
  saved: { id: string; text: string } | null;
  running: { since: number } | null;
  ran: Ran | null;
  /** Why nothing ran at all: the connection, not a statement. */
  error: string | null;
  /** The outcome on screen. */
  shown: number;
  /** Where the statements that ran are in the text. */
  offset: number;
  transaction: TransactionState;
  limit: number;
  /** The editor's share of the height. */
  split: number;
}

export interface DefinitionTab {
  kind: "definition";
  id: string;
  title: string;
  database: string;
  object: DbObject;
}

export type Tab = TableTab | QueryTab | DefinitionTab;

export interface Workspace {
  id: string;
  state: "idle" | "connecting" | "open" | "failed";
  opened: Opened | null;
  error: string | null;
  /** What to settle with the SSH server on the way, when that is what failed. */
  sshStep: SshStep | null;
  databases: DatabaseEntry[];
  /** The database in the sidebar. */
  database: string;
  objects: Objects | null;
  objectsError: string | null;
  loadingObjects: boolean;
  /** For completion, by database. */
  names: Record<string, Names[]>;
  tabs: Tab[];
  active: string;
  filter: string;
  /** Schemas folded in the sidebar. */
  folded: string[];
  history: Past[];
}

/** What is kept of a workspace between runs of the app. */
interface Remembered {
  database: string;
  active: number;
  folded: string[];
  tabs: (
    | Pick<TableTab, "kind" | "database" | "schema" | "name" | "tableKind" | "view" | "query">
    | Pick<QueryTab, "kind" | "title" | "database" | "text" | "saved" | "limit" | "split">
  )[];
}

const workspaces = reactive(new Map<string, Workspace>());
const scope = effectScope(true);
const storageKey = (id: string): string => `cipi.db.workspace.${id}`;
let nextTab = 1;
const newId = (): string => `t${Date.now().toString(36)}${(nextTab++).toString(36)}`;

export function newQuery(limit = 200): Query {
  return { filters: [], any: false, raw: "", sort: [], limit, offset: 0 };
}

function tableTab(from: Pick<TableTab, "database" | "schema" | "name" | "tableKind"> & Partial<TableTab>): TableTab {
  const query = from.query ?? newQuery(pageSize());
  return {
    kind: "table",
    view: "data",
    preview: false,
    table: null,
    page: null,
    loading: false,
    error: null,
    count: null,
    counting: false,
    pending: nothingPending(),
    refused: null,
    widths: {},
    panel: false,
    ...from,
    id: newId(),
    query,
    draft: {
      open: query.filters.length > 0 || query.raw !== "",
      filters: query.filters.map((f) => ({ ...f })),
      any: query.any,
      raw: query.raw,
    },
  };
}

function queryTab(from: Partial<QueryTab> & { database: string; title: string }): QueryTab {
  return {
    kind: "query",
    text: "",
    saved: null,
    limit: 500,
    split: 0.45,
    ...from,
    id: newId(),
    running: null,
    ran: null,
    error: null,
    shown: 0,
    offset: 0,
    transaction: "none",
  };
}

const PAGE_SIZE_KEY = "cipi.db.pageSize";
function pageSize(): number {
  const kept = Number(localStorage.getItem(PAGE_SIZE_KEY));
  return PAGE_SIZES.includes(kept) ? kept : 200;
}

function recall(id: string): Remembered | null {
  try {
    const kept = JSON.parse(localStorage.getItem(storageKey(id)) ?? "null") as Remembered | null;
    return kept && Array.isArray(kept.tabs) ? kept : null;
  } catch {
    return null;
  }
}

function snapshot(ws: Workspace): Remembered {
  const tabs = ws.tabs.filter((t): t is TableTab | QueryTab => t.kind !== "definition" && !(t.kind === "table" && t.preview));
  return {
    database: ws.database,
    active: tabs.findIndex((t) => t.id === ws.active),
    folded: ws.folded,
    tabs: tabs.map((t) =>
      t.kind === "table"
        ? { kind: t.kind, database: t.database, schema: t.schema, name: t.name, tableKind: t.tableKind, view: t.view, query: { ...t.query, offset: 0 } }
        : { kind: t.kind, title: t.title, database: t.database, text: t.text, saved: t.saved, limit: t.limit, split: t.split },
    ),
  };
}

/** The workspace of a connection, made from what is remembered of it. */
export function workspace(id: string): Workspace {
  const known = workspaces.get(id);
  if (known) return known;
  watchVault();
  const kept = recall(id);
  const tabs: Tab[] = (kept?.tabs ?? []).map((t) => (t.kind === "table" ? tableTab(t) : queryTab(t)));
  workspaces.set(id, {
    id,
    state: "idle",
    opened: null,
    error: null,
    sshStep: null,
    databases: [],
    database: kept?.database ?? "",
    objects: null,
    objectsError: null,
    loadingObjects: false,
    names: {},
    tabs,
    active: tabs[kept?.active ?? -1]?.id ?? OVERVIEW,
    filter: "",
    folded: kept?.folded ?? [],
    history: readHistory(id),
  });
  const ws = workspaces.get(id)!;
  let timer: ReturnType<typeof setTimeout> | undefined;
  scope.run(() =>
    watch(
      () => JSON.stringify(snapshot(ws)),
      (text) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (workspaces.get(id) !== ws) return;
          try {
            localStorage.setItem(storageKey(id), text);
          } catch {
            // Full: the tabs are still there until the app closes.
          }
        }, 400);
      },
    ),
  );
  return ws;
}

/** The workspaces in use, for the lists that mark them. */
export const openWorkspaces: ComputedRef<Workspace[]> = computed(() =>
  [...workspaces.values()].filter((w) => w.state !== "idle"),
);

/** Lets go of everything read from the server. The tabs, and changes not
 *  saved, stay for when it is opened again. */
function rest(ws: Workspace): void {
  ws.state = "idle";
  ws.opened = null;
  ws.objects = null;
  ws.databases = [];
  ws.names = {};
  for (const tab of ws.tabs) {
    if (tab.kind === "table") Object.assign(tab, { table: null, page: null, count: null, error: null });
    if (tab.kind === "query") Object.assign(tab, { ran: null, error: null, transaction: "none", running: null });
  }
}

/** Locking the vault closes what was opened with it. */
let watching = false;
function watchVault(): void {
  if (watching) return;
  watching = true;
  scope.run(() => {
    const { open, loading } = peekVault();
    watch(open, (now) => {
      if (now || loading.value) return;
      for (const ws of workspaces.values()) if (!parseLocalId(ws.id)) rest(ws);
    });
  });
}

export async function connect(ws: Workspace): Promise<void> {
  if (ws.state === "connecting") return;
  ws.state = "connecting";
  ws.error = null;
  ws.sshStep = null;
  try {
    const opened = await dbOpen(ws.id);
    ws.opened = opened;
    ws.state = "open";
    if (opened.engine === "redis") return;
    ws.database ||= opened.database;
    void loadDatabases(ws);
    await loadObjects(ws);
    const tab = activeTab(ws);
    if (tab?.kind === "table" && (!tab.page || tab.error)) await loadTable(ws, tab, { fresh: true });
  } catch (e) {
    const { code, message } = e as IpcError;
    ws.state = "failed";
    ws.error = message;
    if (sshStep(code, ws.id)) ws.sshStep = sshStep(code, await dbSsh(ws.id).catch(() => null));
  }
}

export async function disconnect(ws: Workspace): Promise<void> {
  rest(ws);
  await dbClose(ws.id).catch(() => {});
}

export async function loadDatabases(ws: Workspace): Promise<void> {
  try {
    ws.databases = await dbDatabases(ws.id, false);
    if (ws.databases.length && ws.database && !ws.databases.some((d) => d.name === ws.database)) {
      await chooseDatabase(ws, ws.opened?.database ?? "");
    }
    const sized = await dbDatabases(ws.id, true);
    ws.databases = sized;
  } catch {
    // Without the list, the database at hand still works.
  }
}

export async function loadObjects(ws: Workspace): Promise<void> {
  const database = ws.database;
  if (!database && ws.opened?.engine !== "sqlite") {
    // One may still be loading, of a database that is not there.
    Object.assign(ws, { objects: null, objectsError: null, loadingObjects: false });
    return;
  }
  ws.loadingObjects = true;
  ws.objectsError = null;
  try {
    const objects = await dbObjects(ws.id, database);
    if (ws.database === database) ws.objects = markRaw(objects);
    ws.sshStep = null;
  } catch (e) {
    if (ws.database === database) ws.objectsError = told(ws, e);
  } finally {
    if (ws.database === database) ws.loadingObjects = false;
  }
}

export async function chooseDatabase(ws: Workspace, database: string): Promise<void> {
  if (database === ws.database) return;
  ws.database = database;
  ws.objects = null;
  ws.filter = "";
  await loadObjects(ws);
}

/** Reads the structure again, after something changed it. Tables that are not
 *  on screen are read when they are next. */
export async function structureChanged(ws: Workspace): Promise<void> {
  ws.names = {};
  forgetDiagrams(ws);
  for (const tab of ws.tabs) {
    if (tab.kind !== "table") continue;
    if (tab.id === ws.active) void loadTable(ws, tab, { fresh: true });
    else Object.assign(tab, { table: null, page: null, error: null });
  }
  await Promise.all([loadObjects(ws), loadDatabases(ws)]);
}

export async function loadNames(ws: Workspace, database: string): Promise<Names[]> {
  const known = ws.names[database];
  if (known) return known;
  try {
    const names = markRaw(await dbNames(ws.id, database));
    ws.names[database] = names;
    return names;
  } catch {
    return [];
  }
}

// ── tabs ────────────────────────────────────────────────────────────────────

export const activeTab = (ws: Workspace): Tab | null => ws.tabs.find((t) => t.id === ws.active) ?? null;

export const placeOf = (ws: Workspace, tab: TableTab): Place => ({
  connection: ws.id,
  database: tab.database,
  schema: tab.schema,
  table: tab.name,
});

export function openTable(
  ws: Workspace,
  table: Pick<TableEntry, "schema" | "name" | "kind">,
  options: { preview?: boolean; view?: TableTab["view"]; filters?: Filter[] } = {},
): TableTab {
  const same = ws.tabs.find(
    (t): t is TableTab =>
      t.kind === "table" && t.database === ws.database && t.schema === table.schema && t.name === table.name && !options.filters,
  );
  if (same) {
    if (!options.preview) same.preview = false;
    if (options.view) same.view = options.view;
    ws.active = same.id;
    return same;
  }
  const query = { ...newQuery(pageSize()), filters: options.filters ?? [] };
  const tab = tableTab({
    database: ws.database,
    schema: table.schema,
    name: table.name,
    tableKind: table.kind,
    view: options.view ?? "data",
    preview: options.preview ?? false,
    query,
  });
  const spare = options.preview ? ws.tabs.findIndex((t) => t.kind === "table" && t.preview) : -1;
  if (spare >= 0) ws.tabs.splice(spare, 1, tab);
  else ws.tabs.push(tab);
  ws.active = tab.id;
  const stored = ws.tabs.find((t) => t.id === tab.id) as TableTab;
  return stored;
}

export function openQuery(ws: Workspace, from: Partial<Pick<QueryTab, "text" | "title" | "saved" | "database">> = {}): QueryTab {
  if (from.saved) {
    const open = ws.tabs.find((t): t is QueryTab => t.kind === "query" && t.saved?.id === from.saved!.id);
    if (open) {
      ws.active = open.id;
      return open;
    }
  }
  const used = new Set(ws.tabs.map((t) => (t.kind === "query" ? t.title : "")));
  let n = 1;
  while (used.has(`Query ${n}`)) n += 1;
  const tab = queryTab({ database: ws.database, title: `Query ${n}`, ...from });
  ws.tabs.push(tab);
  ws.active = tab.id;
  return ws.tabs[ws.tabs.length - 1] as QueryTab;
}

export function openSaved(ws: Workspace, query: SavedQuery): QueryTab {
  return openQuery(ws, { title: query.name, text: query.text, saved: { id: query.id, text: query.text } });
}

export function openDefinition(ws: Workspace, object: DbObject, title: string): void {
  const wanted = JSON.stringify([ws.database, object]);
  const same = ws.tabs.find((t) => t.kind === "definition" && JSON.stringify([t.database, t.object]) === wanted);
  if (same) {
    ws.active = same.id;
    return;
  }
  const id = newId();
  ws.tabs.push({ kind: "definition", id, title, database: ws.database, object });
  ws.active = id;
}

export const isDirty = (tab: Tab): boolean =>
  tab.kind === "table" ? summary(tab.pending).total > 0 : tab.kind === "query" && !!tab.saved && tab.saved.text !== tab.text;

const closed: { ws: string; tab: Tab; at: number }[] = [];

/** Closes a tab, after asking when that would lose something. */
export async function closeTab(ws: Workspace, id: string): Promise<boolean> {
  const at = ws.tabs.findIndex((t) => t.id === id);
  const tab = ws.tabs[at];
  if (!tab) return true;
  if (tab.kind === "table" && isDirty(tab)) {
    const yes = await ask({
      title: `Discard the changes to ${tab.name}?`,
      body: `${describe(summary(tab.pending))}, not saved yet.`,
      confirmLabel: "Discard changes",
      tone: "danger",
    });
    if (!yes) return false;
  }
  if (tab.kind === "query" && tab.transaction !== "none") {
    const yes = await ask({
      title: "Close with a transaction open?",
      body: "What it changed is rolled back.",
      confirmLabel: "Roll back and close",
      tone: "danger",
    });
    if (!yes) return false;
  }
  const now = ws.tabs.findIndex((t) => t.id === id);
  if (now < 0) return true;
  ws.tabs.splice(now, 1);
  closed.push({ ws: ws.id, tab, at: now });
  if (closed.length > 20) closed.shift();
  if (ws.active === id) ws.active = (ws.tabs[now] ?? ws.tabs[now - 1])?.id ?? OVERVIEW;
  if (tab.kind === "query" && ws.state === "open") void dbCloseLane(ws.id, laneOf(tab)).catch(() => {});
  return true;
}

/** Brings the last closed tab back, text and place included. */
export function reopenTab(ws: Workspace): void {
  const at = closed.map((c) => c.ws).lastIndexOf(ws.id);
  if (at < 0) return;
  const [{ tab, at: place }] = closed.splice(at, 1) as [(typeof closed)[number]];
  if (tab.kind === "table") tab.pending = nothingPending();
  if (tab.kind === "query") tab.transaction = "none";
  ws.tabs.splice(place, 0, tab);
  ws.active = tab.id;
}

export function moveTab(ws: Workspace, from: number, to: number): void {
  const [tab] = ws.tabs.splice(from, 1);
  if (tab) ws.tabs.splice(to, 0, tab);
}

/** The tab `by` places away, the overview included, round the end. */
export function stepTab(ws: Workspace, by: number): void {
  const ids = [OVERVIEW, ...ws.tabs.map((t) => t.id)];
  const at = Math.max(0, ids.indexOf(ws.active));
  ws.active = ids[(at + by + ids.length) % ids.length]!;
}

// ── a table's rows ──────────────────────────────────────────────────────────

const latest = new Map<string, number>();
function turn(tab: Tab, what: string): () => boolean {
  const key = `${tab.id} ${what}`;
  const mine = (latest.get(key) ?? 0) + 1;
  latest.set(key, mine);
  return () => latest.get(key) === mine;
}

export async function loadTable(
  ws: Workspace,
  tab: TableTab,
  options: { fresh?: boolean; count?: boolean } = {},
): Promise<void> {
  const mine = turn(tab, "page");
  tab.loading = true;
  tab.error = null;
  if (options.count ?? options.fresh) void countRows(ws, tab, COUNT_LIMIT);
  try {
    const { table, page } = await dbPage(placeOf(ws, tab), tab.query, options.fresh ?? !tab.table);
    if (!mine()) return;
    tab.table = markRaw(table);
    tab.page = markRaw(page);
    tab.tableKind = table.kind;
    ws.sshStep = null;
  } catch (e) {
    if (mine()) tab.error = told(ws, e);
  } finally {
    if (mine()) tab.loading = false;
  }
}

export async function countRows(ws: Workspace, tab: TableTab, limit: number | null): Promise<void> {
  const mine = turn(tab, "count");
  tab.counting = true;
  try {
    const count = await dbCount(placeOf(ws, tab), tab.query, limit);
    if (mine()) tab.count = count;
  } catch {
    if (mine()) tab.count = null;
  } finally {
    if (mine()) tab.counting = false;
  }
}

/** Shows the rows with the filters as written. */
export function applyFilters(ws: Workspace, tab: TableTab): void {
  const { filters, any, raw } = tab.draft;
  tab.query = { ...tab.query, filters: filters.map((f) => ({ ...f })), any, raw: raw.trim(), offset: 0 };
  tab.count = null;
  tab.preview = false;
  void loadTable(ws, tab, { count: true });
}

/** One column: ascending, descending, then as the table is. With `add` it is
 *  another column to sort by. */
export function sortBy(ws: Workspace, tab: TableTab, column: string, add: boolean): void {
  const known = tab.query.sort.find((s) => s.column === column);
  const next = !known ? { column, descending: false } : known.descending ? null : { column, descending: true };
  const others = add ? tab.query.sort.filter((s) => s.column !== column) : [];
  const at = add ? tab.query.sort.findIndex((s) => s.column === column) : -1;
  const sort = [...others];
  if (next) sort.splice(at < 0 ? sort.length : at, 0, next);
  tab.query = { ...tab.query, sort, offset: 0 };
  tab.preview = false;
  void loadTable(ws, tab);
}

export function goTo(ws: Workspace, tab: TableTab, offset: number): void {
  tab.query = { ...tab.query, offset: Math.max(0, offset) };
  void loadTable(ws, tab);
}

export function setPageSize(ws: Workspace, tab: TableTab, limit: number): void {
  localStorage.setItem(PAGE_SIZE_KEY, String(limit));
  tab.query = { ...tab.query, limit, offset: Math.floor(tab.query.offset / limit) * limit };
  void loadTable(ws, tab);
}

// ── running statements ──────────────────────────────────────────────────────

export const laneOf = (tab: QueryTab): string => `query-${tab.id}`;

const rowsOf = (ran: Ran["outcomes"][number]): number | null =>
  ran.error ? null : (ran.sets[ran.sets.length - 1]?.rows.length ?? ran.done.affected ?? 0);

/** Runs what an editor asks for: the statements of `text`, which starts at
 *  `offset` in the tab. Asks first when it has to. */
export async function runScript(ws: Workspace, tab: QueryTab, text: string, offset: number): Promise<void> {
  if (tab.running || !ws.opened) return;
  const statements = await dbReadScript(ws.opened.engine, text);
  if (!statements.length) return;
  const question = questionFor(ws.opened, statements);
  if (question && !(await ask(question))) return;
  await run(ws, tab, statements.map((s) => s.sql), offset + (statements[0]?.start ?? 0));
  if (statements.some((s) => s.effect === "schema" || s.verb === "USE")) void structureChanged(ws);
}

export async function explain(ws: Workspace, tab: QueryTab, sql: string, measure: boolean): Promise<void> {
  if (tab.running || !ws.opened) return;
  try {
    const statement = await dbExplain(ws.opened.engine, sql, measure);
    await run(ws, tab, [statement], -1, false);
  } catch (e) {
    tab.error = (e as IpcError).message;
  }
}

export async function run(ws: Workspace, tab: QueryTab, statements: string[], offset: number, keep = true): Promise<void> {
  tab.running = { since: Date.now() };
  tab.error = null;
  try {
    const ran = await dbRun(ws.id, tab.database, laneOf(tab), statements, tab.limit);
    tab.ran = markRaw(ran);
    tab.offset = offset;
    tab.transaction = ran.transaction;
    if (ran.database) tab.database = ran.database;
    const failed = ran.outcomes.findIndex((o) => o.error);
    const withRows = ran.outcomes.map((o) => o.sets.length > 0).lastIndexOf(true);
    tab.shown = failed >= 0 ? failed : withRows >= 0 ? withRows : ran.outcomes.length - 1;
    if (keep) {
      const at = Math.floor(Date.now() / 1000);
      ws.history = remember(
        ws.id,
        ran.outcomes.map((o) => ({ sql: o.sql, database: tab.database, at, took_ms: Math.round(o.took_ms), rows: rowsOf(o) })),
      );
    }
    ws.sshStep = null;
  } catch (e) {
    tab.error = told(ws, e);
  } finally {
    tab.running = null;
  }
}

export async function stopQuery(ws: Workspace, tab: QueryTab): Promise<void> {
  try {
    await dbCancel(ws.id, laneOf(tab));
  } catch (e) {
    useToast().error("Couldn't stop it", (e as IpcError).message);
  }
}

/** Runs statements of the app's own, such as a change to the structure, and
 *  says why when one fails. */
export async function runPlan(ws: Workspace, database: string, statements: string[]): Promise<string | null> {
  try {
    const wrapped = statements.length > 1 && ws.opened?.engine !== "mysql" && ws.opened?.engine !== "mariadb";
    const all = wrapped ? ["BEGIN", ...statements, "COMMIT"] : statements;
    const ran = await dbRun(ws.id, database, "structure", all, 1);
    const failed = ran.outcomes.find((o) => o.error);
    if (failed && wrapped) await dbRun(ws.id, database, "structure", ["ROLLBACK"], 1);
    if (failed) return failed.error!.message;
    void structureChanged(ws);
    return null;
  } catch (e) {
    return (e as IpcError).message;
  }
}

/** A tab whose editor or grid should take the focus, once it is there. */
export const wantsFocus = shallowRef<string | null>(null);

/** Forgets every workspace, for the tests. */
export function resetWorkspaces(): void {
  resetDiagrams();
  workspaces.clear();
  closed.length = 0;
}
