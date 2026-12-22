import { mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Cell } from "./api";
import DataGrid, { type GridColumn } from "./DataGrid.vue";
import { addRow, edit, nothingPending, rowId, toggleDeleted } from "./grid";

vi.mock("@/lib/shortcuts/platform", () => ({ isMac: () => false }));

const column = (name: string, more: Partial<GridColumn> = {}): GridColumn => ({ name, type_name: "varchar(255)", kind: "text", nullable: true, ...more }) as GridColumn;
const columns = [
  column("id", { kind: "integer" as GridColumn["kind"], nullable: false, auto: true }),
  column("name"),
  column("status", { options: ["new", "paid"] }),
];
const rows: Cell[][] = Array.from({ length: 500 }, (_, i) => [String(i + 1), `Name ${i + 1}`, "new"]);
const rowIds = rows.map((r) => rowId([r[0] as string]));

let grid: VueWrapper;
function open(more: Record<string, unknown> = {}): void {
  grid = mount(DataGrid, { props: { columns, rows, rowIds, editable: true, pending: nothingPending(), label: "orders", ...more }, attachTo: document.body });
}
afterEach(() => grid.unmount());

const cell = (row: number, name: string) => grid.get(`[data-row="${row}"] [data-cell="${name}"]`);
const view = () => grid.get('[tabindex="0"]');
const press = (key: string, more: Record<string, unknown> = {}) => view().trigger("keydown", { key, ...more });
const last = () => grid.emitted("cursor")!.slice(-1)[0];
const choose = (row: number, name: string, more: Record<string, unknown> = {}) => cell(row, name).trigger("pointerdown", { button: 0, ...more });

describe("the grid", () => {
  it("draws only the rows in view", () => {
    open();
    const drawn = grid.findAll("[data-row]").length;
    expect(drawn).toBeGreaterThan(5);
    expect(drawn).toBeLessThan(80);
  });

  it("moves with the keyboard and tells where it is", async () => {
    open();
    await choose(0, "id");
    await press("ArrowDown");
    await press("ArrowRight");
    expect(last()).toEqual([1, 1]);
    await press("End", { ctrlKey: true });
    expect(last()).toEqual([499, 2]);
  });

  it("starts an edit with the key that was typed, and keeps it on Enter", async () => {
    open();
    await choose(2, "name");
    await press("E");
    const input = grid.get<HTMLInputElement>('input[aria-label="Value"]');
    expect(input.element.value).toBe("E");
    await input.setValue("Eve");
    await input.trigger("keydown", { key: "Enter" });
    expect(grid.emitted("edit")).toEqual([[rowIds[2], "name", "Name 3", "Eve"]]);
  });

  it("drops an edit on Escape", async () => {
    open();
    await choose(2, "name");
    await press("Enter");
    const input = grid.get<HTMLInputElement>('input[aria-label="Value"]');
    expect(input.element.value).toBe("Name 3");
    await input.setValue("Eve");
    await input.trigger("keydown", { key: "Escape" });
    expect(grid.emitted("edit")).toBeUndefined();
    expect(grid.find('input[aria-label="Value"]').exists()).toBe(false);
  });

  it("does not edit what cannot be changed", async () => {
    open({ editable: false });
    await choose(2, "name");
    await press("E");
    await press("Delete");
    expect(grid.find("input").exists()).toBe(false);
    expect(grid.emitted("edit")).toBeUndefined();
    await press(" ");
    expect(grid.emitted("open")).toHaveLength(1);
  });

  it("copies the block between two cells", async () => {
    open();
    await choose(1, "id");
    await choose(3, "name", { shiftKey: true });
    await press("c", { ctrlKey: true });
    expect(grid.emitted("copy")).toEqual([["tsv", [1, 2, 3], [0, 1]]]);
  });

  it("spreads what is pasted over the cells it covers", async () => {
    open();
    await choose(0, "name");
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => "Ada\tpaid\nBea\tnew" } });
    view().element.dispatchEvent(event);
    expect(grid.emitted("edit")!.map(([row, name, , value]) => [row, name, value])).toEqual([
      [rowIds[0], "name", "Ada"],
      [rowIds[0], "status", "paid"],
      [rowIds[1], "name", "Bea"],
      [rowIds[1], "status", "new"],
    ]);
  });

  it("shows what is pending in the place of what is there", () => {
    const pending = nothingPending();
    edit(pending, rowIds[1]!, "name", "Name 2", "Eve");
    edit(pending, rowIds[2]!, "name", "Name 3", null);
    toggleDeleted(pending, [rowIds[4]!]);
    addRow(pending);
    open({ pending });
    expect(cell(1, "name").text()).toBe("Eve");
    expect(cell(2, "name").text()).toBe("NULL");
    expect(grid.get('[data-row="4"]').html()).toContain("line-through");
  });
});
