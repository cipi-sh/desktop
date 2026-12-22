import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { vaultLock } from "../api";
import { peekVault } from "../useVault";
import { useAsked } from "./ask";
import { edit, rowId } from "./grid";
import { called, id, startDb } from "./testDb";
import {
  activeTab,
  applyFilters,
  closeTab,
  connect,
  disconnect,
  loadTable,
  moveTab,
  openQuery,
  openSaved,
  openTable,
  openWorkspaces,
  OVERVIEW,
  reopenTab,
  resetWorkspaces,
  runScript,
  sortBy,
  stepTab,
  stopQuery,
  workspace,
  type QueryTab,
  type TableTab,
  type Workspace,
} from "./workspace";

const entry = (name: string) => ({ schema: "", name, kind: "table" as const });
const titles = (ws: Workspace): string[] => ws.tabs.map((t) => (t.kind === "table" ? t.name : t.title));

async function opened(key = "harbourDbStaging"): Promise<Workspace> {
  const ws = workspace(id(key));
  await connect(ws);
  await flushPromises();
  return ws;
}

beforeEach(() => startDb());
afterEach(() => vi.useRealTimers());

describe("tabs", () => {
  it("takes the place of a tab that is only looked at, never of one that was opened", async () => {
    const ws = await opened();
    openTable(ws, entry("orders"), { preview: true });
    openTable(ws, entry("customers"), { preview: true });
    expect(titles(ws)).toEqual(["customers"]);

    openTable(ws, entry("customers"));
    openTable(ws, entry("products"), { preview: true });
    expect(titles(ws)).toEqual(["customers", "products"]);
  });

  it("goes to the tab of a table that is open already, except for a filtered look", async () => {
    const ws = await opened();
    const first = openTable(ws, entry("orders"));
    openTable(ws, entry("customers"));
    expect(openTable(ws, entry("orders")).id).toBe(first.id);
    expect(ws.active).toBe(first.id);

    openTable(ws, entry("customers"), { filters: [{ column: "id", op: "is", value: "7" }] });
    expect(titles(ws)).toEqual(["orders", "customers", "customers"]);
    expect((activeTab(ws) as TableTab).draft).toMatchObject({ open: true, filters: [{ column: "id", op: "is", value: "7" }] });
  });

  it("numbers new queries, and opens a saved one once", async () => {
    const ws = await opened();
    openQuery(ws);
    openQuery(ws);
    await closeTab(ws, ws.tabs[0]!.id);
    openQuery(ws);
    expect(titles(ws)).toEqual(["Query 2", "Query 1"]);

    const saved = { id: "q1", connection_id: null, name: "Best customers", text: "SELECT 1", updated_at: 0 };
    const tab = openSaved(ws, saved);
    stepTab(ws, 1);
    expect(openSaved(ws, saved).id).toBe(tab.id);
  });

  it("steps round the end, the overview included, and moves", async () => {
    const ws = await opened();
    openQuery(ws);
    const second = openQuery(ws);
    stepTab(ws, 1);
    expect(ws.active).toBe(OVERVIEW);
    stepTab(ws, -1);
    expect(ws.active).toBe(second.id);
    moveTab(ws, 1, 0);
    expect(titles(ws)).toEqual(["Query 2", "Query 1"]);
  });

  it("goes to the neighbour when a tab closes, and brings it back where it was", async () => {
    const ws = await opened();
    openTable(ws, entry("orders"));
    const middle = openQuery(ws, { text: "SELECT 42" });
    openTable(ws, entry("products"));
    ws.active = middle.id;
    await closeTab(ws, middle.id);
    expect((activeTab(ws) as TableTab).name).toBe("products");
    expect(called("db_close_lane")).toHaveLength(1);

    reopenTab(ws);
    expect(titles(ws)).toEqual(["orders", "Query 1", "products"]);
    expect((activeTab(ws) as QueryTab).text).toBe("SELECT 42");
  });

  it("asks before it closes over changes that are not saved", async () => {
    const ws = await opened();
    const tab = openTable(ws, entry("orders"));
    await loadTable(ws, tab, { fresh: true });
    edit(tab.pending, rowId(["3"]), "total", "124.38", "59.00");

    const kept = closeTab(ws, tab.id);
    expect(useAsked().value).toMatchObject({ title: "Discard the changes to orders?", body: "1 row changed, not saved yet." });
    useAsked().value!.answer(false);
    expect(await kept).toBe(false);
    expect(ws.tabs).toHaveLength(1);

    const gone = closeTab(ws, tab.id);
    useAsked().value!.answer(true);
    expect(await gone).toBe(true);
    expect(ws.tabs).toHaveLength(0);
  });
});

describe("what is remembered", () => {
  it("brings back the tabs with their text and filters, but not rows, previews or changes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ws = workspace(id("harbourDbStaging"));
    ws.database = "harbour_staging";
    const orders = openTable(ws, entry("orders"));
    orders.query = { ...orders.query, filters: [{ column: "status", op: "is", value: "paid" }], offset: 400 };
    edit(orders.pending, rowId(["3"]), "total", "1", "2");
    openQuery(ws, { text: "SELECT 1" });
    openTable(ws, entry("products"), { preview: true });
    ws.active = orders.id;
    await vi.advanceTimersByTimeAsync(500);
    vi.useRealTimers();

    resetWorkspaces();
    const again = workspace(id("harbourDbStaging"));
    expect(titles(again)).toEqual(["orders", "Query 1"]);
    expect(again.database).toBe("harbour_staging");
    const tab = activeTab(again) as TableTab;
    expect(tab.query).toMatchObject({ offset: 0, filters: [{ column: "status", op: "is", value: "paid" }] });
    expect(tab.draft.open).toBe(true);
    expect(Object.keys(tab.pending.edits)).toEqual([]);
    expect((again.tabs[1] as QueryTab).text).toBe("SELECT 1");
  });

  it("starts empty when what was kept cannot be read", () => {
    localStorage.setItem(`cipi.db.workspace.${id("meadowDb")}`, "{not json");
    expect(workspace(id("meadowDb")).tabs).toEqual([]);
  });
});

describe("the connection", () => {
  it("reads the tables, and says why when it cannot", async () => {
    const ws = await opened();
    expect(ws.state).toBe("open");
    expect(ws.objects!.tables.map((t) => t.name)).toContain("orders");
    expect(openWorkspaces.value.map((w) => w.id)).toEqual([ws.id]);

    await startDb({ db: "refused" });
    const other = await opened();
    expect(other.state).toBe("failed");
    expect(other.error).not.toBe("");
    expect(other.sshStep).toBeNull();
  });

  it("leads to the SSH connection whose host key has to be checked", async () => {
    await startDb({ db: "host_key" });
    const ws = await opened("harbourDb");
    expect(ws.state).toBe("failed");
    expect(ws.sshStep).toEqual({ path: `/vault/ssh/${id("harbourWeb")}`, label: "Check the key in SSH" });

    await startDb({ db: "needs_answer" });
    const asking = await opened("harbourDb");
    expect(asking.sshStep?.label).toBe("Open the server in SSH");
  });

  it("offers the server on the way when the connection is lost and it asks for something", async () => {
    const ws = await opened("harbourDb");
    const tab = openTable(ws, entry("orders"));
    await startDb({ db: "lost" });
    await loadTable(ws, tab, { fresh: true });
    await flushPromises();
    expect(tab.error).toContain("only you can give");
    expect(ws.sshStep?.label).toBe("Open the server in SSH");
    await startDb();
    await connect(ws);
    expect(ws.sshStep).toBeNull();
    expect(tab.error).toBeNull();
    expect(tab.page).not.toBeNull();
  });

  it("lets go of the rows but keeps tabs and changes when it is closed", async () => {
    const ws = await opened();
    const tab = openTable(ws, entry("orders"));
    await loadTable(ws, tab, { fresh: true });
    edit(tab.pending, rowId(["3"]), "total", "124.38", "59.00");
    await disconnect(ws);
    expect(called("db_close")).toEqual([{ connection: ws.id }]);
    expect(tab.page).toBeNull();
    expect(Object.keys(tab.pending.edits)).toHaveLength(1);
    expect(openWorkspaces.value).toEqual([]);
  });

  it("is let go when the vault locks, unless it is a database of this computer", async () => {
    const ws = await opened();
    const local = workspace("local:mysql:3306");
    await connect(local);
    await vaultLock();
    await peekVault().refresh();
    await flushPromises();
    expect(ws.state).toBe("idle");
    expect(local.state).toBe("open");
  });
});

describe("rows", () => {
  it("sorts up, down and not at all, and adds a second column", async () => {
    const ws = await opened();
    const tab = openTable(ws, entry("orders"));
    await loadTable(ws, tab, { fresh: true });
    sortBy(ws, tab, "total", false);
    expect(tab.query.sort).toEqual([{ column: "total", descending: false }]);
    sortBy(ws, tab, "total", false);
    sortBy(ws, tab, "id", true);
    expect(tab.query.sort).toEqual([{ column: "total", descending: true }, { column: "id", descending: false }]);
    sortBy(ws, tab, "total", true);
    expect(tab.query.sort).toEqual([{ column: "id", descending: false }]);
    await flushPromises();
  });

  it("goes back to the first page when the filters change", async () => {
    const ws = await opened();
    const tab = openTable(ws, entry("orders"));
    await loadTable(ws, tab, { fresh: true });
    tab.query = { ...tab.query, offset: 400 };
    tab.draft.filters = [{ column: "status", op: "is", value: "refunded" }];
    applyFilters(ws, tab);
    await flushPromises();
    expect(tab.query.offset).toBe(0);
    expect(tab.page!.rows.length).toBeGreaterThan(0);
    expect(tab.count!.rows).toBeLessThan(12_480);
  });

  it("shows the last answer asked for, whatever comes first", async () => {
    const waiting: (() => void)[] = [];
    const page = (sql: string) => ({ table: { columns: [], key: { kind: "none", columns: [] }, kind: "table" }, page: { rows: [], keys: [], more: false, sql } });
    await startDb({}, { db_page: () => new Promise((resolve) => { const n = waiting.length; waiting.push(() => resolve(page(`answer ${n}`))); }) });
    const ws = await opened();
    const tab = openTable(ws, entry("orders"));
    const first = loadTable(ws, tab);
    const second = loadTable(ws, tab);
    await flushPromises();
    waiting[1]!();
    await second;
    waiting[0]!();
    await first;
    expect(tab.page!.sql).toBe("answer 1");
    expect(tab.loading).toBe(false);
  });
});

describe("statements", () => {
  it("runs a SELECT at once, and remembers it", async () => {
    const ws = await opened();
    const tab = openQuery(ws);
    await runScript(ws, tab, "SELECT * FROM orders;", 0);
    expect(tab.ran!.outcomes).toHaveLength(1);
    expect(ws.history[0]!.sql).toContain("SELECT * FROM orders");
  });

  it("does not run what takes something away until the answer is yes", async () => {
    const ws = await opened();
    const tab = openQuery(ws);
    const refused = runScript(ws, tab, "DROP TABLE orders;", 0);
    await flushPromises();
    expect(useAsked().value!.tone).toBe("danger");
    useAsked().value!.answer(false);
    await refused;
    expect(called("db_run")).toHaveLength(0);
  });

  it("asks for every write in production, by the name of the connection", async () => {
    const ws = await opened("atlasDb");
    const tab = openQuery(ws);
    const running = runScript(ws, tab, "UPDATE orders SET notes = 'x' WHERE id = 1;", 0);
    await flushPromises();
    expect(useAsked().value!.title).toContain("Bookings");
    useAsked().value!.answer(true);
    await running;
    expect(called("db_run")).toHaveLength(1);
  });

  it("can be stopped", async () => {
    await startDb({ db: "slow_query" });
    const ws = await opened();
    const tab = openQuery(ws);
    const running = runScript(ws, tab, "SELECT * FROM orders;", 0);
    await flushPromises();
    expect(tab.running).not.toBeNull();
    await stopQuery(ws, tab);
    await running;
    expect(tab.running).toBeNull();
    expect(tab.ran!.outcomes[0]!.error!.message).toBe("Stopped.");
  });
});
