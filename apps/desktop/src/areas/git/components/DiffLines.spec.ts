import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import type { FileDiff, LineKind } from "../api";
import DiffLines from "./DiffLines.vue";

Element.prototype.scrollIntoView = () => {};

const KINDS: Record<string, LineKind> = { " ": "context", "+": "added", "-": "removed" };
const hunk = (start: number, ...lines: string[]): FileDiff["hunks"][number] => ({
  old_start: start,
  new_start: start,
  old_lines: 1,
  new_lines: 1,
  heading: "class Cart",
  lines: lines.map((l) => ({ kind: KINDS[l[0]], text: l.slice(1) })),
});
const diff: FileDiff = {
  path: "app/Cart.php",
  from: null,
  change: "modified",
  mode: null,
  binary: false,
  added: 2,
  removed: 1,
  hunks: [hunk(1, " <?php", "-return 1;", "+return 2;", "+// more"), hunk(40, "-gone")],
  cut: false,
  digest: "abc",
};

const show = (props = {}) =>
  mount(DiffLines, { props: { diff, mode: "unified", picks: ["stage", "discard"], ...props }, attachTo: document.body });

describe("DiffLines", () => {
  it("stages a whole hunk, or only the lines chosen in it", async () => {
    const view = show();
    const stage = () => view.findAll('[data-testid="stage-hunk"]')[0];
    expect(stage().text()).toBe("Stage hunk");
    await stage().trigger("click");
    expect(view.emitted("pick")![0]).toEqual(["stage", [{ hunk: 0 }]]);

    const numbers = view.findAll('[data-testid="gutter"]');
    await numbers[2].trigger("mousedown", { button: 0 });
    await view.find('[data-line="0:3"]').trigger("mouseenter");
    globalThis.dispatchEvent(new MouseEvent("mouseup"));
    expect(stage().text()).toBe("Stage 2 lines");
    await stage().trigger("click");
    expect(view.emitted("pick")![1]).toEqual(["stage", [{ hunk: 0, lines: [2, 3] }]]);
    view.unmount();
  });

  it("does not choose lines that did not change", async () => {
    const view = show();
    await view.findAll('[data-testid="gutter"]')[0].trigger("mousedown", { button: 0 });
    expect(view.find('[data-testid="stage-hunk"]').text()).toBe("Stage hunk");
    view.unmount();
  });

  it("works with the keys alone", async () => {
    const view = show();
    const root = view.find('[data-testid="diff-lines"]');
    for (const key of ["ArrowDown", "ArrowDown", " ", "Enter"]) await root.trigger("keydown", { key });
    expect(view.emitted("pick")![0]).toEqual(["stage", [{ hunk: 0, lines: [2] }]]);
    await root.trigger("keydown", { key: "Escape" });
    for (const key of ["ArrowDown", "ArrowDown", "Enter"]) await root.trigger("keydown", { key });
    expect(view.emitted("pick")![1]).toEqual(["stage", [{ hunk: 1 }]]);
    view.unmount();
  });

  it("lets go of the lines when the file changes under them", async () => {
    const view = show();
    await view.findAll('[data-testid="gutter"]')[1].trigger("mousedown", { button: 0 });
    expect(view.find('[data-testid="stage-hunk"]').text()).toBe("Stage 1 line");
    await view.setProps({ diff: { ...diff, digest: "other" } });
    expect(view.find('[data-testid="stage-hunk"]').text()).toBe("Stage hunk");
    view.unmount();
  });

  it("shows both sides, and nothing to press when it is only read", () => {
    const view = show({ mode: "split", picks: [] });
    expect(view.findAll(".grid-cols-2")).toHaveLength(4);
    expect(view.findAll("button")).toHaveLength(0);
    expect(view.text()).toContain("class Cart");
    view.unmount();
  });
});
