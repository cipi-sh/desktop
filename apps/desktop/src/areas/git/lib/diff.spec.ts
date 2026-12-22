import { describe, expect, it } from "vitest";

import type { DiffLine, FileDiff, LineKind } from "../api";
import {
  changedLines,
  compareLines,
  countSelected,
  NOTHING,
  numberLines,
  pairLines,
  partsOf,
  selectLines,
  wordChanges,
} from "./diff";

const KINDS: Record<string, LineKind> = { " ": "context", "+": "added", "-": "removed" };

function hunk(text: string, old_start = 1, new_start = 1): FileDiff["hunks"][number] {
  const lines: DiffLine[] = text.split("\n").map((l) => ({ kind: KINDS[l[0]], text: l.slice(1) }));
  return {
    old_start,
    new_start,
    old_lines: lines.filter((l) => l.kind !== "added").length,
    new_lines: lines.filter((l) => l.kind !== "removed").length,
    heading: "",
    lines,
  };
}

function diffOf(...hunks: FileDiff["hunks"]): FileDiff {
  return {
    path: "a.php",
    from: null,
    change: "modified",
    mode: null,
    binary: false,
    added: 0,
    removed: 0,
    hunks,
    cut: false,
    digest: "d",
  };
}

const EDIT = " one\n-two\n-three\n+TWO\n four\n+five";

describe("numberLines", () => {
  it("counts each side on its own", () => {
    const lines = numberLines(hunk(EDIT, 10, 20));
    expect(lines.map((l) => [l.old, l.new])).toEqual([
      [10, 20],
      [11, null],
      [12, null],
      [null, 21],
      [13, 22],
      [null, 23],
    ]);
  });
});

describe("pairLines", () => {
  it("puts what was removed beside what replaced it", () => {
    const rows = pairLines(numberLines(hunk(EDIT)));
    expect(rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null])).toEqual([
      ["one", "one"],
      ["two", "TWO"],
      ["three", null],
      ["four", "four"],
      [null, "five"],
    ]);
  });

  it("starts a new pair when lines are removed after others were added", () => {
    const rows = pairLines(numberLines(hunk("+new\n-old")));
    expect(rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null])).toEqual([
      [null, "new"],
      ["old", null],
    ]);
  });
});

describe("compareLines", () => {
  it("marks the words that changed and nothing else", () => {
    const [before, after] = compareLines("$cart->add($item);", "$cart->addMany($items);")!;
    expect(before.filter((s) => s.changed).map((s) => s.text)).toEqual(["add", "item"]);
    expect(after.filter((s) => s.changed).map((s) => s.text)).toEqual(["addMany", "items"]);
    expect(after.map((s) => s.text).join("")).toBe("$cart->addMany($items);");
  });

  it("joins neighbours across the blank between them", () => {
    const [, after] = compareLines("return the first value here", "return a last value here")!;
    expect(after.filter((s) => s.changed).map((s) => s.text)).toEqual(["a last"]);
  });

  it.each([
    ["return true;", "// nothing to see"],
    ["", "x"],
    ["a ".repeat(400), "a ".repeat(401)],
  ])("says nothing about lines that have little in common or are endless", (a, b) => {
    expect(compareLines(a, b)).toBeNull();
  });

  it("only looks at runs of the same length", () => {
    const marks = wordChanges(numberLines(hunk("-$a = 1;\n+$a = 2;\n x\n-$b = 1;\n+$b = 2;\n+$c = 3;")));
    expect([...marks.keys()]).toEqual([0, 1]);
  });
});

describe("the chosen part", () => {
  const diff = diffOf(hunk(EDIT), hunk("-a\n+b", 30, 30));

  it("takes a range without the lines that did not change", () => {
    const selection = selectLines(diff, NOTHING, 0, 5, 1, true);
    expect(partsOf(selection)).toEqual([{ hunk: 0, lines: [1, 2, 3, 5] }]);
    expect(countSelected(selection)).toBe(4);
  });

  it("lets lines go, and the hunk with the last one", () => {
    let selection = selectLines(diff, NOTHING, 0, 1, 2, true);
    selection = selectLines(diff, selection, 1, 0, 1, true);
    selection = selectLines(diff, selection, 0, 1, 2, false);
    expect(partsOf(selection)).toEqual([{ hunk: 1, lines: [0, 1] }]);
    expect(countSelected(selection, 0)).toBe(0);
  });

  it("means the whole hunk when nothing is chosen in it", () => {
    expect(partsOf(NOTHING, 1)).toEqual([{ hunk: 1 }]);
    expect(partsOf(selectLines(diff, NOTHING, 1, 0, 0, true), 1)).toEqual([{ hunk: 1, lines: [0] }]);
  });

  it("does not change the selection it started from", () => {
    const first = selectLines(diff, NOTHING, 0, 1, 1, true);
    selectLines(diff, first, 0, 2, 2, true);
    expect(countSelected(first)).toBe(1);
    expect(NOTHING.size).toBe(0);
  });

  it("lists the changed lines in reading order", () => {
    expect(changedLines(diff).map((c) => `${c.hunk}:${c.line}`)).toEqual(["0:1", "0:2", "0:3", "0:5", "1:0", "1:1"]);
  });
});
