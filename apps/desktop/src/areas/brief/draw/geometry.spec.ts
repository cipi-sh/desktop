import { describe, expect, it } from "vitest";

import { aligned, beside, facing, grown, linesOf, strokeBox, thinned, touch, wayOf, withContents } from "./geometry";
import { empty, join, newShape, without } from "./model";

const box = (x: number, y: number, w = 100, h = 50) => ({ x, y, w, h });

describe("geometry", () => {
  it("joins the sides that look at each other", () => {
    expect(facing(box(0, 0), box(300, 10))).toEqual(["right", "left"]);
    expect(facing(box(0, 300), box(20, 0))).toEqual(["top", "bottom"]);
  });
  it("puts two arrows between the same shapes side by side", () => {
    const d = empty();
    d.shapes.push(newShape(d, "box", { x: 0, y: 0 }));
    d.shapes.push(newShape(d, "box", { x: 400, y: 0 }));
    const [a, b] = [join(d, "n1", "n2"), join(d, "n2", "n1")];
    const [one, two] = [wayOf(a, d.shapes[0]!, d.shapes[1]!, d.arrows), wayOf(b, d.shapes[1]!, d.shapes[0]!, d.arrows)];
    expect(Math.abs(one.middle.y - two.middle.y)).toBe(22);
    expect(wayOf(join(d, "n1", "n1"), d.shapes[0]!, d.shapes[0]!, d.arrows).path).toContain("C");
  });
  it("goes around what is in between", () => {
    const d = empty();
    for (const y of [0, 150, 300]) d.shapes.push(newShape(d, "box", { x: 0, y }));
    d.shapes.push(newShape(d, "box", { x: 185, y: 150 }));
    const back = join(d, "n3", "n1");
    const [one, , three] = d.shapes;
    expect(Math.abs(wayOf(back, three!, one!, d.arrows).middle.x)).toBeLessThan(1);
    // There is more in the way on the right.
    expect(wayOf(back, three!, one!, d.arrows, d.shapes).middle.x).toBeLessThan(-one!.w / 2 - 15);
    const near = join(d, "n1", "n2");
    expect(wayOf(near, one!, d.shapes[1]!, d.arrows, d.shapes)).toEqual(wayOf(near, one!, d.shapes[1]!, d.arrows));
  });
  it("breaks lines at spaces, and words that do not fit", () => {
    expect(linesOf("one two three", 60, "")).toEqual(["one two", "three"]);
    expect(linesOf("a\n\nb", 60, "")).toEqual(["a", "", "b"]);
    expect(linesOf("abcdefghijklmnop", 60, "").every((l) => l.length <= 8)).toBe(true);
  });
  it("makes room for a longer text, and never less", () => {
    const d = empty();
    const s = newShape(d, "box", { x: 0, y: 0 }, { text: "word ".repeat(30) });
    expect(grown(s).h).toBeGreaterThan(64);
    expect(grown({ ...s, text: "x" }).h).toBe(64);
  });
  it("lines up with what is near", () => {
    const found = aligned(box(103, 200), [box(100, 0)]);
    expect(found.dx).toBe(-3);
    expect(found.dy).toBe(0);
    expect(found.lines).toHaveLength(1);
    expect(aligned(box(130, 200), [box(100, 0)], 5).lines).toHaveLength(0);
  });
  it("finds a free place beside", () => {
    const d = empty();
    d.shapes.push(newShape(d, "box", { x: 0, y: 0 }));
    for (let n = 0; n < 5; n++) {
      const at = beside(d, d.shapes[0]!, "right", { w: 160, h: 64 });
      const next = newShape(d, "box", at);
      expect(d.shapes.some((s) => touch(s, next))).toBe(false);
      d.shapes.push(next);
    }
  });
  it("moves an area with what is in it, and takes arrows away with their shapes", () => {
    const d = empty();
    d.shapes.push(newShape(d, "area", { x: 0, y: 0 }));
    d.shapes.push(newShape(d, "box", { x: 0, y: 0 }));
    d.shapes.push(newShape(d, "box", { x: 900, y: 0 }));
    join(d, "n2", "n3");
    expect([...withContents(d, new Set(["n1"]))].sort()).toEqual(["n1", "n2"]);
    expect(without(d, new Set(["n3"])).arrows).toEqual([]);
  });
  it("thins what is drawn by hand", () => {
    const points = Array.from({ length: 100 }, (_, i): [number, number] => [i, 0]);
    expect(thinned(points).length).toBeLessThan(40);
    expect(strokeBox({ id: "s1", colour: "plain", points })).toEqual({ x: 0, y: 0, w: 99, h: 0 });
  });
});
