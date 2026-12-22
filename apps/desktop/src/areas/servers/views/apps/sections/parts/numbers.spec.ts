import { describe, expect, it } from "vitest";

import { periodQuery, daysProblem } from "../analytics/read";
import { statsOf, trouble, type OwnMetrics, type Overview } from "../metrics/read";
import { matching, rowsOf } from "../sbom/read";
import { agentName, change, countryName, milliseconds } from "./numbers";

describe("the words for visitors", () => {
  it("name a browser, a bot and what gives no name", () => {
    expect(agentName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toBe("Chrome on Windows");
    expect(agentName("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe("Googlebot");
    expect(agentName("-")).toBe("No name given");
  });
  it("compare with before", () => {
    expect([change(107, 100), change(88, 100), change(100, 100), change(5, 0)]).toEqual(["up 7%", "down 12%", "as before", null]);
    expect([milliseconds(83.4), milliseconds(1842), milliseconds(null)]).toEqual(["83 ms", "1.8 s", "-"]);
    expect([countryName("IT"), countryName("-")]).toEqual(["Italy", "Not known"]);
  });
  it("ask for a range or for the days between two dates", () => {
    expect(periodQuery("30d")).toEqual({ range: "30d", top: 10 });
    expect(periodQuery("2026-10-01..2026-10-31")).toEqual({ from: "2026-10-01", to: "2026-10-31", top: 10 });
    expect([daysProblem("30", 1), daysProblem("0", 1) !== null, daysProblem("366", 0) !== null]).toEqual([null, true, true]);
  });
});

describe("the components of a release", () => {
  const rows = rowsOf({ release: "1", total: 3, components: [{ ecosystem: "composer", group: "laravel", name: "framework", version: "v13.2.0", licenses: ["MIT"] }, { ecosystem: "wordpress", group: "wordpress-plugin", name: "akismet", version: "5.3" }, { ecosystem: "npm", name: "vite", version: "7.1", licenses: ["MIT"], dev: true }] });
  it("are named by their group, and WordPress ones by their kind", () => {
    expect(rows.map((r) => [r.name, r.kind])).toEqual([["laravel/framework", ""], ["akismet", "plugin"], ["vite", ""]]);
  });
  it("are found by every word that is typed", () => {
    expect(matching(rows, "", "mit v").map((r) => r.name)).toEqual(["laravel/framework", "vite"]);
    expect(matching(rows, "npm", "mit").map((r) => r.name)).toEqual(["vite"]);
    expect(matching(rows, "", "plugin")).toHaveLength(1);
  });
});

describe("what was measured of an app", () => {
  const collector = (now: object): Overview["collector"] => now as Overview["collector"];
  it("says why there is nothing new", () => {
    expect(trouble(collector({ enabled: true, last_run: 1000 }), 1060)).toBeNull();
    expect(trouble(collector({ enabled: true, last_run: 1000 }), 2800)?.text).toContain("30 minutes");
    expect(trouble(collector({ enabled: false }), 0)?.act).toBe("enable");
    expect(trouble(collector({ sqlite: false }), 0)?.act).toBe("install");
  });
  it("calls an app that does not answer down, and one without numbers unknown", () => {
    const mb = (n: number): string => `${n} MB`;
    const down = statsOf({ values: { http_ok: 0, http_ms: 20, http_code: 503 }, health: { expect: 200 } } as unknown as OwnMetrics, mb);
    expect(down[0]).toMatchObject({ value: "Down", note: "HTTP 503, 200 expected", tone: "bad" });
    expect(statsOf(null, mb).map((s) => s.value)).toEqual(["-", "-", "-", "-"]);
  });
});
