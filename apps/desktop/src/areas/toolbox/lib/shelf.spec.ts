import { beforeEach, describe, expect, it } from "vitest";

import { isPinned, pinnedTools, recentTools, reloadShelf, togglePin, used } from "./shelf";

const ids = (tools: { id: string }[]): string[] => tools.map((t) => t.id);

beforeEach(() => {
  localStorage.clear();
  reloadShelf();
});

describe("the tools at hand", () => {
  it("are kept in the order they were pinned, by their name alone", () => {
    togglePin("json");
    togglePin("cron");
    expect(ids(pinnedTools())).toEqual(["json", "cron"]);
    expect(JSON.parse(localStorage.getItem("cipi.toolbox")!)).toEqual({ pinned: ["json", "cron"], recent: [] });
    togglePin("json");
    reloadShelf();
    expect([isPinned("json"), isPinned("cron")]).toEqual([false, true]);
  });

  it("show the last used first, once each, and not those that are pinned", () => {
    for (const id of ["json", "cron", "text", "json"]) used(id);
    expect(ids(recentTools())).toEqual(["json", "text", "cron"]);
    togglePin("text");
    expect(ids(recentTools())).toEqual(["json", "cron"]);
    for (const id of ["site", "qr", "keys", "hash", "jwt", "time", "ports"]) used(id);
    expect(ids(recentTools())).toHaveLength(6);
  });

  it("do without what is no longer there, and without what cannot be read", () => {
    localStorage.setItem("cipi.toolbox", JSON.stringify({ pinned: ["gone", "json", 3, "json"], recent: "cron" }));
    reloadShelf();
    expect([ids(pinnedTools()), ids(recentTools())]).toEqual([["json"], []]);
    for (const broken of ["{", "null", "[]"]) {
      localStorage.setItem("cipi.toolbox", broken);
      reloadShelf();
      expect(pinnedTools()).toEqual([]);
    }
  });
});
