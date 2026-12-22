import { describe, expect, it } from "vitest";

import { familyOf, highlight, pieces } from "./highlight";

const show = (path: string, text: string): string =>
  highlight(text, familyOf(path))
    .filter((t) => t.kind !== "plain")
    .map((t) => `${t.kind}:${t.text}`)
    .join(" ");

describe("highlight", () => {
  it.each([
    ["a.php", "return $this->items->first('id', 10); // done", "keyword:return string:'id' number:10 comment:// done"],
    ["a.php", "     * @return int", "comment:     * @return int"],
    ["a.ts", 'const url = "https://example.com";', 'keyword:const string:"https://example.com"'],
    ["deploy.yml", "php: 8.4 # version", "keyword:php number:8.4 comment:# version"],
    [".env.example", "APP_DEBUG=false", "keyword:APP_DEBUG keyword:false"],
    ["a.sql", "select id from users -- all", "keyword:select keyword:from comment:-- all"],
    ["a.blade.php", '<div class="p-4">', 'keyword:<div string:"p-4" keyword:>'],
    ["notes.txt", "return 1", ""],
  ])("colours %s: %s", (path, text, expected) => {
    expect(show(path, text)).toBe(expected);
  });

  it("never loses a character", () => {
    for (const text of ["", "  \t", "'open", "a /* b */ c", "$x-1", "`${a}`"]) {
      expect(highlight(text, "c").map((t) => t.text).join("")).toBe(text);
    }
  });
});

describe("pieces", () => {
  it("cuts the coloured text where the marks change", () => {
    const tokens = highlight("return 'a b';", "c");
    const out = pieces(tokens, [
      { text: "return 'a ", changed: false },
      { text: "b", changed: true },
      { text: "';", changed: false },
    ]);
    expect(out.map((p) => p.text).join("")).toBe("return 'a b';");
    expect(out.filter((p) => p.changed)).toEqual([{ kind: "string", text: "b", changed: true }]);
  });
});
