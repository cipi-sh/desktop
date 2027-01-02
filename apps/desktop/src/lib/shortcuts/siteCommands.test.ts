import { describe, expect, it, vi } from "vitest";

import { buildSiteCommands, type SiteCommandHandlers } from "./useSiteCommands";
import { commandTitle, type ShortcutCtx } from "./registry";
import type { SiteEntry } from "@/ipc/types";

function site(name: string, secure: boolean): SiteEntry {
  return { name, document_root: `/srv/${name}`, php: "8.4", secure, kind: "linked" };
}

const noop: SiteCommandHandlers = { onOpen: vi.fn(), onEdit: vi.fn(), onShow: vi.fn(), onToggleSecure: vi.fn() };
const ctx = {} as ShortcutCtx;

describe("buildSiteCommands", () => {
  it("yields open, edit, show and secure for each site, by name", () => {
    const cmds = buildSiteCommands([site("zeta", true), site("alpha", false)], "test", noop);
    expect(cmds.map((c) => c.id)).toEqual([
      "site-open:alpha",
      "site-edit:alpha",
      "site-show:alpha",
      "site-secure:alpha",
      "site-open:zeta",
      "site-edit:zeta",
      "site-show:zeta",
      "site-secure:zeta",
    ]);
    expect(cmds.every((c) => c.group === "Sites" && c.inPalette && c.onSearch && !c.chord)).toBe(true);
  });

  it("names the action by the site's state and address", () => {
    const titles = (s: SiteEntry, tld: string) => buildSiteCommands([s], tld, noop).map(commandTitle);
    expect(titles(site("alpha", false), "test")).toEqual(["Open alpha.test", "Edit alpha.test", "Show alpha.test", "Secure alpha.test"]);
    expect(titles(site("beta", true), "dev")[3]).toBe("Unsecure beta.dev");
    expect(titles({ ...site("alpha", false), primary_domain: "corp.test" }, "test")[0]).toBe("Open corp.test");
  });

  it("delegates run to the injected handlers", () => {
    const handlers = { onOpen: vi.fn(), onEdit: vi.fn(), onShow: vi.fn(), onToggleSecure: vi.fn() };
    const s = site("alpha", false);
    for (const command of buildSiteCommands([s], "test", handlers)) command.run(ctx);
    for (const handler of Object.values(handlers)) expect(handler).toHaveBeenCalledWith(s);
  });
});
