import { describe, expect, it } from "vitest";

import type { Finding, Report, Watch } from "../backend";
import { adviceOf, askFor, commandOf, isExplained, updateAll } from "./advice";
import { groups, humaniseIn, nextTurn, open, pressing, tally, unseen, worst } from "./summary";

const RUST = import.meta.glob<string>("../../../../../../crates/cipi-guard/src/*.rs", { query: "?raw", import: "default", eager: true });
const finding = (more: Partial<Finding> = {}): Finding => ({ id: "1", rule: "code/sql", source: "cipi", stage: "code", severity: "high", online: false, title: "SQL", detail: null, place: null, package: null, more: [], link: null, since: 0, seen: false, ignored: null, ...more });
const pack = (name: string, more: Partial<NonNullable<Finding["package"]>> = {}): Partial<Finding> => ({ rule: "package", package: { ecosystem: "Packagist", name, version: "1.0.0", fixed: "1.2.0", dev: false, ...more } });
const report = (site: string, findings: Finding[], ended = 0): Report => ({ site, started: ended, ended, cause: "time", checkpoint: null, stages: [], findings, solved: [] });

describe("what each finding means", () => {
  it("is written for every rule of the other side", () => {
    const source = Object.values(RUST).map((text) => text.split("#[cfg(test)]")[0]).join("\n");
    const named = [...source.matchAll(/"((?:checkpoint|code|wp|env|open)\/[a-z-]+)"/g)].map((m) => m[1]!);
    expect(new Set(named).size).toBeGreaterThan(55);
    const plain = ["package", "eol", "secret", "tracked", "writable", "headers", "cookies", "powered", "certificate", "plain"];
    expect([...named, ...plain].filter((rule) => !isExplained(rule))).toEqual([]);
  });

  it("names the version to go to", () => {
    expect(adviceOf(finding(pack("a/b"))).fix).toBe("Update it to 1.2.0 or later.");
    expect(adviceOf(finding(pack("a/b", { fixed: null }))).fix).toMatch(/^No version is without it yet/);
  });
});

describe("what fixes it", () => {
  it("is one command for what has one", () => {
    expect(commandOf(finding(pack("league/commonmark")))?.run).toBe("composer update league/commonmark --with-dependencies");
    expect(commandOf(finding(pack("@vue/core", { ecosystem: "npm" })))?.run).toBe("npm update @vue/core");
    expect(commandOf(finding({ ...pack("shop", { ecosystem: "theme" }), rule: "wp/update" }))?.run).toBe("wp theme update shop");
    expect(commandOf(finding())).toBeNull();
  });

  it("never takes a name that a terminal would read as more than a name", () => {
    for (const name of ["a/b; rm -rf ~", "$(x)", "--working-dir=/", "a b", "a`b`"]) {
      expect(commandOf(finding(pack(name)))).toBeNull();
      expect(updateAll([finding(pack(name)), finding(pack(name))])).toBeNull();
    }
    expect(commandOf(finding({ rule: "tracked", place: { path: ".env && x", line: null } }))).toBeNull();
  });

  it("is one command for many packages", () => {
    const all = [finding(pack("a/a")), finding(pack("b/b")), finding(pack("vite", { ecosystem: "npm" })), finding(pack("c/c", { fixed: null }))];
    expect(updateAll(all)?.run).toBe("composer update a/a b/b --with-dependencies && npm update vite");
    expect(updateAll(all.slice(0, 1))).toBeNull();
  });

  it("is asked with the place and the line", () => {
    const one = finding({ place: { path: "app/A.php", line: 4 }, detail: "DB::raw($x)" });
    expect(askFor([one])).toMatch(/^Fix this security problem: SQL in app\/A\.php:4\.\n\nDB::raw\(\$x\)\n/);
    expect(askFor([one, finding({ title: "Other" })])).toMatch(/1\. SQL in app\/A\.php:4: DB::raw\(\$x\)\n2\. Other$/);
  });
});

describe("what counts", () => {
  const all = [finding({ id: "a", severity: "critical" }), finding({ id: "b", severity: "low", seen: true }), finding({ id: "c", online: true }), finding({ id: "d", ignored: { at: 1, why: "" } }), finding({ id: "e", severity: "medium" })];
  const r = report("shop", all);

  it("leaves out what is fine here and what is left alone", () => {
    expect(open(r).map((f) => f.id)).toEqual(["a", "b", "e"]);
    expect(unseen(r).map((f) => f.id)).toEqual(["a", "e"]);
    expect(pressing(r).map((f) => f.id)).toEqual(["a"]);
    expect(tally(open(r))).toEqual({ critical: 1, high: 0, medium: 1, low: 1 });
    expect(worst(open(r))).toBe("critical");
    expect(groups(open(r)).map((g) => [g.id, g.findings.length])).toEqual([["now", 1], ["soon", 1], ["know", 1]]);
  });
});

describe("whose turn it is", () => {
  const watch: Watch = { on: true, every: 6, changes: true, tell: true, skip: ["c"], addresses: {} };
  it("is of who waits the longest", () => {
    const reports = { a: report("a", [], 10_000), b: report("b", [], 5_000), c: report("c", [], 0) };
    expect(nextTurn(watch, ["a", "b", "c"], reports)).toEqual({ site: "b", at: 5_000 + 6 * 3600 });
    expect(nextTurn(watch, ["a", "new"], reports)?.site).toBe("new");
    expect(nextTurn({ ...watch, on: false }, ["a"], reports)).toBeNull();
  });
  it("is said in words", () => {
    expect([0, 300, 3600, 7200, 86_400 * 3].map((s) => humaniseIn(s, 0))).toEqual(["in a minute", "in 5 minutes", "in an hour", "in 2 hours", "in 3 days"]);
  });
});
