import { beforeEach, describe, expect, it } from "vitest";

import type { Command } from "./registry";
import { GROUP_LIMIT, noteRecent, paletteGroups, readRecent, score } from "./search";

function cmd(id: string, title: string, group: string, extra: Partial<Command> = {}): Command {
  return { id, title, group, scopes: ["main"], inPalette: true, run: () => {}, ...extra };
}

const ids = (groups: ReturnType<typeof paletteGroups>) => groups.map((g) => [g.title, g.items.map((c) => c.id)]);

const COMMANDS = [
  cmd("general", "Open Settings", "General"),
  cmd("sites", "Go to Sites", "Go to"),
  cmd("services", "Go to Services", "Go to"),
  cmd("hidden", "Refresh", "Actions", { inPalette: false }),
  cmd("site", "Open shop.test", "Sites", { onSearch: true, detail: "Laravel" }),
  cmd("app", "shop", "Servers", { onSearch: true, detail: "web-1 · shop.example.com" }),
  cmd("login", "Shop admin", "Vault", { onSearch: true, keywords: "acme mario" }),
];

describe("paletteGroups", () => {
  it("is a short menu until something is typed", () => {
    expect(ids(paletteGroups(COMMANDS, " ", []))).toEqual([
      ["Go to", ["sites", "services"]],
      ["General", ["general"]],
    ]);
  });

  it("starts with what was used lately, things of the user included, and skips what is gone", () => {
    expect(ids(paletteGroups(COMMANDS, "", ["login", "deleted", "sites"]))).toEqual([
      ["Recent", ["login", "sites"]],
      ["Go to", ["services"]],
      ["General", ["general"]],
    ]);
  });

  it("finds across areas, best match first", () => {
    expect(ids(paletteGroups(COMMANDS, "shop", []))).toEqual([
      ["Servers", ["app"]],
      ["Vault", ["login"]],
      ["Sites", ["site"]],
    ]);
  });

  it("needs every word, wherever it is", () => {
    expect(ids(paletteGroups(COMMANDS, "shop mario", []))).toEqual([["Vault", ["login"]]]);
    expect(ids(paletteGroups(COMMANDS, "web-1", []))).toEqual([["Servers", ["app"]]]);
    expect(paletteGroups(COMMANDS, "shop nowhere", [])).toEqual([]);
  });

  it("limits each group", () => {
    const many = Array.from({ length: 40 }, (_, i) => cmd(`s${i}`, `Open site-${i}.test`, "Sites", { onSearch: true }));
    const sites = paletteGroups([...many, ...COMMANDS], "open", []).find((g) => g.title === "Sites");
    expect(sites?.items).toHaveLength(GROUP_LIMIT);
  });
});

describe("score", () => {
  it("prefers the start of a word, then the title over the rest", () => {
    const at = (title: string, detail = "") => score(cmd("x", title, "g", { detail }), "ser");
    expect(at("Services")).toBeGreaterThan(at("Laser"));
    expect(at("Laser")).toBeGreaterThan(at("Other", "Services"));
    expect(at("Other")).toBe(0);
  });
});

describe("recent", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the latest first, once, and survives nonsense in storage", () => {
    noteRecent("a");
    noteRecent("b");
    noteRecent("a");
    expect(readRecent()).toEqual(["a", "b"]);
    localStorage.setItem("cipi.palette.recent", "{nope");
    expect(readRecent()).toEqual([]);
  });
});
