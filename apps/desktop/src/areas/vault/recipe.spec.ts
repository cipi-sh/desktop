import { describe, expect, it } from "vitest";

import { readRecipe, theRecipe } from "./recipe";
import { exportName, outcomeParts } from "./transfer";

describe("readRecipe", () => {
  it.each([null, "", "not json", "null", "[]"])("starts from the defaults with %o", (stored) => {
    const choices = readRecipe(stored);
    expect(theRecipe(choices)).toMatchObject({ kind: "characters", length: 20, symbols: true });
  });

  it("keeps the choices, within what a password can be", () => {
    const stored = JSON.stringify({ kind: "words", words: { count: 99, separator: "." }, characters: { length: 2, symbols: false } });
    const choices = readRecipe(stored);
    expect(theRecipe(choices)).toMatchObject({ kind: "words", count: 10, separator: "." });
    expect(choices.characters).toMatchObject({ length: 8, symbols: false, digits: true });
  });
});

it("says what an import did, without the zeros", () => {
  const none = { added: 0, updated: 0, skipped: 0, removed: 0, projects: 0, queries: 0, snippets: 0, hosts: 0 };
  expect(outcomeParts({ ...none, added: 3, projects: 1, queries: 2 })).toEqual(["3 added", "1 new project", "2 saved queries"]);
  expect(outcomeParts(none)).toEqual([]);
});

it("names an export after its day", () => {
  expect(exportName("backup", "cipi", new Date(2026, 0, 5))).toBe("cipi-backup-2026-01-05.cipi");
});
