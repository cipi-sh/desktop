import { describe, expect, it } from "vitest";

import type { Cell, Column } from "./api";
import {
  addRow,
  copyAs,
  describe as inWords,
  duplicateValues,
  easyName,
  edit,
  guessWidths,
  inputOf,
  nothingPending,
  parsePasted,
  rowId,
  shown,
  summary,
  toChanges,
  toggleDeleted,
  visibleRange,
} from "./grid";

const ada = rowId(["1"]);
const bea = rowId(["2"]);

describe("pending changes", () => {
  it("forgets an edit that puts the old value back", () => {
    const pending = nothingPending();
    edit(pending, ada, "name", "Ada", "Eve");
    edit(pending, ada, "note", null, "");
    expect(pending.edits[ada]).toEqual({ name: "Eve", note: "" });
    edit(pending, ada, "name", "Ada", "Ada");
    edit(pending, ada, "note", null, null);
    expect(summary(pending).total).toBe(0);
  });

  it("keeps an edit of a value the page only has the start of", () => {
    const pending = nothingPending();
    edit(pending, ada, "body", { text: "Once", size: 9000 }, "Once");
    expect(summary(pending).edited).toBe(1);
  });

  it("deletes first, then edits, then inserts, and knows which row is which", () => {
    const pending = nothingPending();
    addRow(pending, { id: "3" });
    edit(pending, ada, "name", "Ada", null);
    edit(pending, bea, "name", "Bea", "x");
    toggleDeleted(pending, [bea]);
    expect(toChanges(pending)).toEqual({
      rows: [bea, ada, "new-1"],
      changes: [
        { type: "delete", key: ["2"] },
        { type: "update", key: ["1"], values: [["name", null]] },
        { type: "insert", values: [["id", "3"]] },
      ],
    });
    expect(inWords(summary(pending))).toBe("1 row added, 1 changed, 1 deleted");
  });

  it("takes marks away when all have one, and drops new rows", () => {
    const pending = nothingPending();
    const added = addRow(pending);
    toggleDeleted(pending, [ada]);
    toggleDeleted(pending, [ada, bea, added.id]);
    expect(Object.keys(pending.deleted)).toEqual([ada, bea]);
    expect(pending.added).toEqual([]);
    toggleDeleted(pending, [ada, bea]);
    expect(pending.deleted).toEqual({});
  });

  it("leaves out what the server fills when a row is duplicated", () => {
    const columns = [
      { name: "id", auto: true, generated: null },
      { name: "total", auto: false, generated: null },
      { name: "net", auto: false, generated: "total / 1.2" },
      { name: "body", auto: false, generated: null },
    ];
    expect(duplicateValues(columns, ["1", null, "3", { text: "Once", size: 9000 }])).toEqual({ total: null });
  });
});

describe("showing", () => {
  it.each<[Cell, string]>([
    [null, "NULL"],
    ["", ""],
    [{ text: "Once", size: 9000 }, "Once…"],
    [{ hex: "00ff", size: 2 }, "0x00FF"],
    [{ hex: "00ff", size: 900 }, "0x00FF…"],
  ])("%j as %s", (cell, text) => {
    expect(shown(cell)).toBe(text);
  });

  it("only takes whole values for input", () => {
    expect(inputOf({ hex: "00ff", size: 2 })).toEqual({ hex: "00ff" });
    expect(inputOf({ hex: "00ff", size: 3 })).toBeUndefined();
  });
});

describe("copying", () => {
  const columns: Column[] = [
    { name: "id", type_name: "bigint", kind: "integer" },
    { name: "name", type_name: "text", kind: "text" },
    { name: "meta", type_name: "json", kind: "json" },
  ];
  const rows: Cell[][] = [
    ["9007199254740993", 'O\'Neil, "Jo"', '{"a": 1}'],
    ["2", null, null],
  ];
  const target = { engine: "mysql" as const, table: "`people`" };

  it("writes each format without losing anything", () => {
    expect(copyAs("csv", columns, rows, target)).toBe(
      'id,name,meta\n9007199254740993,"O\'Neil, ""Jo""","{""a"": 1}"\n2,,',
    );
    expect(JSON.parse(copyAs("json", columns, rows, target))).toEqual([
      { id: "9007199254740993", name: 'O\'Neil, "Jo"', meta: { a: 1 } },
      { id: 2, name: null, meta: null },
    ]);
    expect(copyAs("insert", columns, [["1", "a\\'b", null]], target)).toBe(
      "INSERT INTO `people` (`id`, `name`, `meta`) VALUES\n(1, 'a\\\\''b', NULL);",
    );
    expect(copyAs("markdown", columns, [["1", "a|b", null]], target)).toContain("| 1 | a\\|b |  |");
  });

  it("reads back what it put on the clipboard", () => {
    const copied = copyAs("tsv", columns, [["1", "two\nlines", 'a "b"'], ["2", "tab\there", ""]], target);
    expect(parsePasted(copied)).toEqual([["1", "two\nlines", 'a "b"'], ["2", "tab\there", ""]]);
    expect(parsePasted("a\tb\r\nc\td\r\n")).toEqual([["a", "b"], ["c", "d"]]);
  });

  it("quotes a name only when it has to", () => {
    expect(easyName("mysql", "orders")).toBe("orders");
    expect(easyName("mysql", "order")).toBe("`order`");
    expect(easyName("postgres", "Orders")).toBe('"Orders"');
  });
});

describe("layout", () => {
  it("shows the rows between two positions and some more", () => {
    const offsets = [0, 10, 20, 30, 40, 50];
    expect(visibleRange(offsets, 20, 10, 0)).toEqual({ first: 2, last: 3 });
    expect(visibleRange(offsets, 21, 10, 0)).toEqual({ first: 2, last: 4 });
    expect(visibleRange(offsets, 0, 999, 2)).toEqual({ first: 0, last: 5 });
    expect(visibleRange([0], 0, 100, 1)).toEqual({ first: 0, last: 0 });
  });

  it("gives long values room, up to a point", () => {
    const [id, body] = guessWidths(
      [
        { name: "id", type_name: "int", kind: "integer" },
        { name: "body", type_name: "text", kind: "text" },
      ],
      [["1", "x".repeat(500)]],
    );
    expect(id).toBe(72);
    expect(body).toBeGreaterThan(300);
  });
});
