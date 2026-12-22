import { describe, expect, it } from "vitest";

import { append, changesOf, countOf, dropDuplicates, dump, duplicates, isSecret, move, parse, put, quote, quoteLoose, removeAt, replay, setValue } from "./text";

const FILE = `APP_NAME="My shop"
APP_KEY=base64:abc=

# Mail
MAIL_HOST='smtp.example.com' # the relay
export MAIL_PORT=587 # tls
MAIL_PORT=465
`;
const pairs = (text: string): [string, string][] => parse(text).entries.map(({ key, value }) => [key, value]);

describe("reading a .env", () => {
  it("reads quotes, export and comments", () => {
    expect(pairs(FILE)).toEqual([["APP_NAME", "My shop"], ["APP_KEY", "base64:abc="], ["MAIL_HOST", "smtp.example.com"], ["MAIL_PORT", "587"], ["MAIL_PORT", "465"]]);
    expect(duplicates(parse(FILE).entries)).toEqual(["MAIL_PORT"]);
    expect(parse(FILE).problems).toEqual([]);
  });

  it("names the line of what it cannot read", () => {
    expect(parse('A=1\nnonsense\n1X=2\nB="open\n').problems.map(({ line }) => line)).toEqual([2, 3, 4]);
    expect(parse('A="x" y').problems[0]?.text).toContain("after its closing quote");
  });

  it("keeps a key that runs over several lines whole", () => {
    const text = 'KEY="-----BEGIN\nabcDEF123=\n-----END"\nNEXT=1\n';
    expect(pairs(text)).toEqual([["KEY", "-----BEGIN\nabcDEF123=\n-----END"], ["NEXT", "1"]]);
    expect(removeAt(text, 0)).toBe("NEXT=1\n");
  });

  it("finds spaces without quotes, which Laravel refuses", () => {
    const text = "APP_NAME=My shop\nB=ok\n";
    expect(parse(text).entries.map(({ loose }) => loose)).toEqual([true, false]);
    expect(quoteLoose(text)).toBe('APP_NAME="My shop"\nB=ok\n');
  });

  it("knows a secret by its name", () => {
    expect(["DB_PASSWORD", "APP_KEY", "STRIPE_SECRET", "SENTRY_DSN", "API_TOKEN"].every(isSecret)).toBe(true);
    expect(["APP_NAME", "MAIL_HOST", "KEYBOARD"].some(isSecret)).toBe(false);
  });
});

describe("changing a .env", () => {
  it("writes back what it reads", () => {
    for (const value of ["", "plain", "two words ", 'a "quoted" \\ slash', "it's", "x=y", "#hash", "$HOME`x`"]) {
      expect(pairs(`A=${quote(value)}`)).toEqual([["A", value]]);
    }
  });

  it("touches only the line of the variable", () => {
    const next = setValue(FILE, 0, "Other shop", FILE);
    expect(next).toBe(FILE.replace("My shop", "Other shop"));
    // Back to the old value is back to the old line, quotes and comment too.
    const there = setValue(FILE, 2, "x", FILE);
    expect(setValue(there, 2, "smtp.example.com", FILE)).toBe(FILE);
  });

  it("adds at the end and replaces in place", () => {
    expect(append("A=1", "B", "2 3")).toBe('A=1\nB="2 3"\n');
    expect(put("A=1\nB=2\n", "A", "9")).toBe("A=9\nB=2\n");
    expect(append("A=1\r\n", "B", "2")).toBe("A=1\r\nB=2\r\n");
  });

  it("moves a variable with the comment above it", () => {
    const text = "A=1\n# about B\nB=2\nC=3";
    expect(move(text, 1, 0)).toBe("# about B\nB=2\nA=1\nC=3\n");
    expect(move(text, 1, 2)).toBe("A=1\nC=3\n# about B\nB=2\n");
    expect(move(text, 2, 1)).toBe("A=1\nC=3\n# about B\nB=2\n");
    expect(move(text, 0, 2)).toBe("# about B\nB=2\nC=3\nA=1\n");
  });

  it("keeps the last of two", () => {
    expect(pairs(dropDuplicates(FILE)).slice(-1)[0]).toEqual(["MAIL_PORT", "465"]);
    expect(duplicates(parse(dropDuplicates(FILE)).entries)).toEqual([]);
  });

  it("says what changes", () => {
    const next = append(removeAt(setValue("A=1\nB=2\nC=3\n", 0, "9"), 1), "D", "4");
    const changes = changesOf("A=1\nB=2\nC=3\n", next);
    expect(changes.list).toEqual([
      { key: "A", kind: "changed", from: "1", to: "9" },
      { key: "D", kind: "added", from: null, to: "4" },
      { key: "B", kind: "removed", from: "2", to: null },
    ]);
    expect(countOf(changes)).toBe(3);
    expect(changesOf("A=1\nB=2\n", "B=2\nA=1\n")).toEqual({ list: [], order: true, rest: false });
    expect(changesOf("A=1\n", "# note\nA=1\n")).toEqual({ list: [], order: false, rest: true });
    expect(countOf(changesOf(FILE, FILE))).toBe(0);
  });

  it("makes the same changes on a file that moved on", () => {
    const { list } = changesOf("A=1\nB=2\n", "A=9\nC=3\n");
    expect(replay("# new\nA=1\nB=2\nX=7\n", list)).toBe("# new\nA=9\nX=7\nC=3\n");
  });

  it("writes the list of an older server as text", () => {
    expect(dump({ A: "1", B: "two words", C: null })).toBe('A=1\nB="two words"\nC=\n');
  });
});
