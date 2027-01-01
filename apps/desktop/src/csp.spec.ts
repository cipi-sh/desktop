import { describe, expect, it } from "vitest";

import html from "../index.html?raw";
import tauri from "../src-tauri/tauri.conf.json";

/** Both are in force at once: what one forbids, the other cannot allow. */
const rules = (csp: string): Record<string, string[]> =>
  Object.fromEntries(csp.split(";").map((r) => r.trim().split(/\s+/)).map(([name, ...from]) => [name, from.sort()]));
const page = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html)![1]!;
const app = tauri.app.security.csp;

describe("the content security policies", () => {
  it("let pictures made here be seen", () => {
    expect(rules(page)["img-src"]).toContain("blob:");
    expect(rules(app)["img-src"]).toEqual(rules(page)["img-src"]);
  });
  it("run no code but ours", () => {
    for (const csp of [page, app]) {
      expect(rules(csp)["default-src"]).toEqual(["'self'"]);
      expect(rules(csp)["script-src"]).toBeUndefined();
    }
  });
});
