import { describe, expect, it } from "vitest";

import type { WorkFile } from "../api";
import { keepSelection, rangeOf, sectionsOf, type Entry } from "./changes";

const file = (path: string, more: Partial<WorkFile> = {}): WorkFile => ({
  path,
  from: null,
  staged: null,
  unstaged: "modified",
  conflict: null,
  submodule: false,
  ...more,
});

const flat = (files: WorkFile[]): Entry[] => {
  const s = sectionsOf(files);
  return [...s.conflicts, ...s.staged, ...s.unstaged];
};

describe("sectionsOf", () => {
  it("lists a partly staged file on both sides and a conflict on its own", () => {
    const sections = sectionsOf([
      file("a", { staged: "modified" }),
      file("b", { staged: "added", unstaged: null }),
      file("c", { unstaged: null, conflict: "both_modified" }),
      file("d", { unstaged: "untracked" }),
    ]);
    expect(sections.staged.map((e) => e.path)).toEqual(["a", "b"]);
    expect(sections.unstaged.map((e) => e.path)).toEqual(["a", "d"]);
    expect(sections.conflicts.map((e) => e.path)).toEqual(["c"]);
  });

  it("filters by every word", () => {
    const files = [file("app/Cart.php"), file("app/Order.php"), file("tests/CartTest.php")];
    expect(sectionsOf(files, "CART app").unstaged.map((e) => e.path)).toEqual(["app/Cart.php"]);
  });
});

describe("keepSelection", () => {
  const before = flat([file("a"), file("b"), file("c")]);

  it("goes on to the next file when one is staged", () => {
    const now = flat([file("a"), file("b", { staged: "modified", unstaged: null }), file("c")]);
    expect(keepSelection(["unstaged:b"], before, now)).toEqual(["unstaged:c"]);
  });

  it("goes back when the last of the list is staged", () => {
    const now = flat([file("a"), file("b"), file("c", { staged: "modified", unstaged: null })]);
    expect(keepSelection(["unstaged:c"], before, now)).toEqual(["unstaged:b"]);
  });

  it("follows the only file to the other list", () => {
    const one = flat([file("a")]);
    const now = flat([file("a", { staged: "modified", unstaged: null })]);
    expect(keepSelection(["unstaged:a"], one, now)).toEqual(["staged:a"]);
  });

  it("keeps what is still there, starts at the first, and can be empty", () => {
    expect(keepSelection(["unstaged:a", "unstaged:x"], before, before)).toEqual(["unstaged:a"]);
    expect(keepSelection([], [], before)).toEqual(["unstaged:a"]);
    expect(keepSelection(["unstaged:a"], before, [])).toEqual([]);
  });
});

describe("rangeOf", () => {
  it("works in both directions, and without a start", () => {
    const rows = ["a", "b", "c", "d"];
    expect(rangeOf(rows, "b", "d")).toEqual(["b", "c", "d"]);
    expect(rangeOf(rows, "d", "b")).toEqual(["b", "c", "d"]);
    expect(rangeOf(rows, undefined, "b")).toEqual(["b"]);
    expect(rangeOf(rows, "gone", "b")).toEqual(["b"]);
  });
});
