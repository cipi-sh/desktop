import { describe, expect, it } from "vitest";

import type { Server } from "./api";
import { KNOWN, suggested } from "./catalog";
import { commandLine, splitLine, stateOf, what, whoUses } from "./words";

const server = (more: Partial<Server> = {}): Server =>
  ({ id: "1", name: "tides", kind: "address", url: "https://t.dev/mcp", headers: [], on: true, from: "everywhere", file: null, fields: [], missing: [], written: null, allowed: true, hidden: false, ...more }) as Server;
const offer = (...looks: boolean[]) => ({ title: null, version: null, tools: looks.map((l, i) => ({ name: `t${i}`, about: "", looks: l })) });

describe("a command line", () => {
  it("is read back as it was", () => {
    for (const words of [["npx", "-y", "@a/b@latest"], ["/my tools/run", "it's", 'say "hi"', "", "${TOKEN}"]]) {
      expect(splitLine(commandLine(words[0] ?? "", words.slice(1)))).toEqual(words);
    }
    expect(splitLine('php "my file.php" a\\ b')).toEqual(["php", "my file.php", "a b"]);
    expect(splitLine("php 'open")).toBeNull();
  });
});

describe("a server", () => {
  it("says how it is", () => {
    expect(stateOf(server())).toEqual({ tone: "idle", text: "Not tried yet" });
    expect(stateOf(server({ offer: offer(true) })).text).toBe("1 tool");
    expect(stateOf(server({ missing: ["KEY"], offer: offer(true) }))).toEqual({ tone: "warn", text: "Needs KEY" });
    expect(stateOf(server({ allowed: false })).tone).toBe("warn");
    expect(stateOf(server({ on: false })).text).toBe("Off");
  });
  it("says who uses it", () => {
    const gets = (s: Server) => whoUses(s).map((w) => w.gets);
    expect(gets(server())).toEqual([true, false, false]);
    expect(gets(server({ offer: offer(true, false) }))).toEqual([true, true, false]);
    expect(gets(server({ free: true }))).toEqual([true, true, true]);
  });
});

describe("the catalog", () => {
  it("has names every assistant takes, and addresses that are encrypted", () => {
    for (const k of KNOWN) {
      expect(k.draft.name).toMatch(/^[a-z0-9-]+$/);
      expect(what(k.draft)).toMatch(/^(https:|php |npx )/);
      expect(k.asks === "token").toBe(k.at !== undefined);
    }
    expect(new Set(KNOWN.map((k) => k.id)).size).toBe(KNOWN.length);
  });
  it("starts with what fits the project", () => {
    expect(suggested("", { site: true, framework: "laravel" }, [])[0]?.id).toBe("boost");
    expect(suggested("", { site: false }, []).some((k) => k.project)).toBe(false);
    expect(suggested("sentry", { site: false }, ["sentry"])).toEqual([]);
    expect(suggested("exceptions", { site: false }, []).map((k) => k.id)).toEqual(["nightwatch"]);
  });
});
