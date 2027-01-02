import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ipc/client", async (original) => ({ ...(await original<object>()), pickSaveFile: async (name: string) => `/tmp/${name}` }));

import { called, id, startDb } from "../testDb";
import { connect, structureChanged, workspace, type Workspace } from "../workspace";
import DiagramView from "./DiagramView.vue";

let w: VueWrapper | null = null;
let ws: Workspace;
const show = async (table?: { schema: string; name: string }): Promise<VueWrapper> => {
  w = mount(DiagramView, { props: { ws, database: ws.database, ...(table ? { table } : {}) }, attachTo: document.body });
  await flushPromises();
  return w;
};
const cards = (): string[] => w!.findAll("[data-card]").map((c) => c.attributes("data-card")!).sort();
const press = async (text: string): Promise<void> => {
  const all = [...document.querySelectorAll<HTMLElement>("button, [role=menuitem], [role=radio], [role=checkbox]")];
  const found = all.find((b) => b.textContent?.trim().startsWith(text) || b.getAttribute("aria-label") === text);
  if (!found) throw new Error(`nothing says ${text}`);
  found.click();
  await flushPromises();
};
const menu = async (name: string): Promise<void> => {
  w!.get(`[data-testid="${name}"]`).element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await flushPromises();
};

beforeEach(async () => {
  vi.stubGlobal("ResizeObserver", class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  await startDb({}, { api_write_file: () => null });
  ws = workspace(id("harbourDbStaging"));
  await connect(ws);
});
afterEach(() => {
  w?.unmount();
  w = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("the diagram of a database", () => {
  it("draws the tables, and the views when asked", async () => {
    await show();
    expect(cards()).toContain("orders");
    expect(cards()).not.toContain("daily_sales");
    await menu("diagram-tables");
    await press("Views");
    expect(cards()).toContain("daily_sales");
    await press("Tables tied to nothing");
    expect(cards()).not.toContain("migrations");
  });

  it("finds a column, and keeps only the tables that have it", async () => {
    await show();
    await w!.get('[data-testid="diagram-find"]').setValue("coupon_id");
    await w!.get('[data-testid="diagram-only"]').trigger("click");
    expect(cards()).toEqual(["orders"]);
    await w!.get('[data-testid="diagram-all"]').trigger("click");
    expect(cards().length).toBeGreaterThan(8);
  });

  it("says what a table is tied to, and goes around it", async () => {
    await show();
    const card = w!.get('[data-card="payments"]').element;
    card.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    window.dispatchEvent(new MouseEvent("pointerup"));
    await flushPromises();
    expect(w!.get('[data-testid="diagram-table"]').text()).toContain("Points atordersorder_id");
    await w!.get('[data-testid="diagram-around"]').trigger("click");
    expect(cards()).toEqual(["orders", "payments"]);
  });

  it("keeps a table where it was moved", async () => {
    await show();
    const at = (): string => w!.get('[data-card="jobs"]').attributes("transform")!;
    const before = at();
    w!.get('[data-card="jobs"]').element.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 90, clientY: 60 }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 90, clientY: 60 }));
    await flushPromises();
    const after = at();
    expect(after).not.toBe(before);
    w!.unmount();
    await show();
    expect(at()).toBe(after);
    await press("Arrange again");
    expect(at()).toBe(before);
  });

  it("opens the structure of a table with a double click", async () => {
    await show();
    await w!.get('[data-card="orders"]').trigger("dblclick");
    expect(ws.tabs).toMatchObject([{ kind: "table", name: "orders", view: "structure" }]);
  });

  it("is saved where the user says", async () => {
    await show();
    await menu("diagram-export");
    await press("Document");
    await vi.waitFor(() => expect(called("api_write_file")).toHaveLength(1));
    const [{ path, text, base64 }] = called("api_write_file") as [{ path: string; text: string; base64: boolean }];
    expect([path, base64, atob(text).slice(0, 5)]).toEqual([`/tmp/${ws.database}-diagram.pdf`, true, "%PDF-"]);
  });

  it("prints only the drawing", async () => {
    const print = vi.fn(() => expect(document.querySelectorAll("#print-sheets section")).toHaveLength(1));
    vi.stubGlobal("print", print);
    await show();
    await menu("diagram-print");
    await press("On one sheet");
    await vi.waitFor(() => expect(print).toHaveBeenCalled());
    window.dispatchEvent(new Event("afterprint"));
    await vi.waitFor(() => expect(document.querySelector("#print-sheets")).toBeNull());
  });

  it("is read again after the structure changes", async () => {
    await show();
    expect(called("db_diagram")).toHaveLength(1);
    await structureChanged(ws);
    await flushPromises();
    expect(called("db_diagram")).toHaveLength(2);
  });
});

describe("the diagram of a table", () => {
  it("has those around it, as many steps as asked", async () => {
    await show({ schema: "", name: "coupons" });
    expect(cards()).toEqual(["coupons", "orders"]);
    await menu("diagram-tables");
    await press("More");
    expect(cards()).toEqual(["coupons", "customers", "order_items", "orders", "payments"]);
  });
});
