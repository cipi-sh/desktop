import { describe, expect, it } from "vitest";

import en from "./locales/en.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]): [string, string][] => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [[path, value]] : flatten(value, path);
  });
}

describe("the catalog", () => {
  it("has no empty messages", () => {
    for (const [key, message] of flatten(en as Tree)) expect(message.trim(), key).not.toBe("");
  });

  it("writes the brand as Cipi, never in capitals", () => {
    for (const [key, message] of flatten(en as Tree)) expect(message, key).not.toMatch(/\bCIPI\b/);
  });
});
