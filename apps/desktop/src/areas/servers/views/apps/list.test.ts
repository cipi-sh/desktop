import { describe, expect, it } from "vitest";

import type { App } from "./app";
import { groupApps, searchApps, sortApps, typeCounts } from "./list";

const app = (name: string, more: Partial<App> = {}): App => ({ app: name, domain: `${name}.example.com`, custom: false, engine: "mariadb", ...more });
const names = (groups: ReturnType<typeof groupApps>): string[] => groups.flatMap((g) => [g.app.app, ...g.previews.map((p) => `- ${p.app}`)]);

const APPS = [
  app("shopvat", { preview_of: "shop", branch: "fix/vat" }),
  app("shop", { aliases: ["store.example.org"] }),
  app("shopcheckout", { preview_of: "shop", branch: "feature/checkout" }),
  app("lost", { preview_of: "gone" }),
  app("web", { node: true, node_mode: "ssr" }),
  app("app10"),
  app("app9", { suspended: true }),
];

describe("the list of apps", () => {
  it("puts previews under their app, by branch, and keeps the ones that lost theirs", () => {
    expect(names(groupApps(APPS))).toEqual(["shop", "- shopcheckout", "- shopvat", "lost", "web", "app10", "app9"]);
  });

  it("shows an app that says it is a preview of itself or of a preview", () => {
    const odd = [app("a", { preview_of: "a" }), app("b", { preview_of: "a" })];
    expect(names(groupApps(odd))).toEqual(["a", "b"]);
  });

  it("counts types without the previews", () => {
    expect(typeCounts(groupApps(APPS)).map(({ key, count }) => [key, count])).toEqual([
      ["laravel", 4],
      ["node", 1],
    ]);
  });

  it("finds an app by any of its words, and a preview with its app above it", () => {
    const groups = groupApps(APPS);
    expect(names(searchApps(groups, "store"))).toEqual(["shop", "- shopcheckout", "- shopvat"]);
    expect(names(searchApps(groups, "fix/VAT"))).toEqual(["shop", "- shopvat"]);
    expect(names(searchApps(groups, "node web"))).toEqual(["web"]);
    expect(searchApps(groups, "nothing")).toEqual([]);
  });

  it("sorts numbers as numbers, and deploys newest first with the never deployed last", () => {
    const groups = groupApps(APPS);
    expect(sortApps(groups, { by: "name", down: false }, {}).map((g) => g.app.app)).toEqual(["app9", "app10", "lost", "shop", "web"]);
    const deploys = { web: { finished_at: "2026-11-27T10:00:00+0100" }, shop: { finished_at: "2026-11-26T10:00:00+0100" }, lost: null };
    expect(sortApps(groups, { by: "deploy", down: false }, deploys).map((g) => g.app.app)).toEqual(["web", "shop", "app9", "app10", "lost"]);
    expect(sortApps(groups, { by: "status", down: false }, {})[0]?.app.app).toBe("app9");
  });
});
