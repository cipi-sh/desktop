import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import security from "../../../../../scripts/screenshots/mocks/security.js?raw";

const SITES = [{ name: "crm", framework: "laravel", secure: true }, { name: "blog", framework: "wordpress", secure: true }, { name: "invoicing", framework: "laravel", secure: true }];
vi.mock("@/ipc/client", async (original) => ({ ...(await original<object>()), sitesAndParked: async () => ({ sites: SITES, parked: [] }) }));
vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ report: ref({ tld: "test", resolver_installed: true, http: { bound: 80 }, https: { bound: 443 } }), refresh: vi.fn() }) }));
const { shell } = vi.hoisted(() => ({ shell: vi.fn(async (_: object) => {}) }));
vi.mock("@/areas/site/code/useShells", () => ({ useShells: (site: string) => ({ open: (ask: object) => shell({ site, ...ask }) }) }));

import { securityArea } from ".";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { resetSecurity, useSecurity } from "./store";

type Handler = (args: Record<string, unknown>) => unknown;
const globals = globalThis as unknown as { __SHOT: object; __MOCK_AREAS: Record<string, Handler>; __TAURI_INTERNALS__: unknown };
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
const called = (cmd: string) => calls.filter((c) => c.cmd === cmd).map((c) => c.args);
let router: Router;
const opened: VueWrapper[] = [];

async function at(path: string, shot: object = {}): Promise<VueWrapper> {
  globals.__SHOT = shot;
  new Function(security)();
  router = createRouter({ history: createMemoryHistory(), routes: [...routes, { path: "/sites/:name/:tab?", name: "site", component: { template: "<i/>" } }] });
  await router.push(path);
  const w = mount({ components: { Nav }, template: "<div><Nav /><RouterView /></div>" }, { global: { plugins: [router] }, attachTo: document.body });
  opened.push(w);
  await vi.waitFor(() => expect(useSecurity().state.ready).toBe(true));
  await vi.dynamicImportSettled();
  await flushPromises();
  return w;
}
beforeEach(() => {
  localStorage.clear();
  resetSecurity();
  shell.mockClear();
  globals.__MOCK_AREAS = {};
  calls.length = 0;
  globals.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      const found = globals.__MOCK_AREAS[cmd];
      if (!found) throw { code: "not_found", message: "no" };
      return JSON.parse(JSON.stringify((await found(args)) ?? null));
    },
  };
});
afterEach(() => opened.splice(0).forEach((w) => w.unmount()));
const press = async (w: VueWrapper, selector: string): Promise<void> => {
  await w.get(selector).trigger("click");
  await flushPromises();
};

describe("before anything was looked at", () => {
  it("says what would leave the computer, and starts only when asked", async () => {
    const w = await at("/security", { security: "new" });
    expect(w.text()).toContain("the code stays here");
    expect(called("security_scan")).toEqual([]);
    await press(w, '[data-testid="start"]');
    expect(called("security_watch")[0]?.watch).toMatchObject({ on: true });
    expect(called("security_scan")).toEqual([{ sites: ["crm", "blog", "invoicing"] }]);
  });
  it("can look once and keep no watch", async () => {
    const w = await at("/security", { security: "new" });
    await press(w, '[data-testid="once"]');
    expect(called("security_watch")).toEqual([]);
    expect(called("security_scan")).toHaveLength(1);
  });
});

describe("all the sites", () => {
  it("puts the worst first and counts what is open", async () => {
    const w = await at("/security");
    expect(w.get('[data-testid="totals"]').text()).toBe("Critical1High4Medium2Low4");
    const order = w.findAll('[data-testid^="site-"]').map((s) => s.attributes("data-testid"));
    expect(order).toEqual(["site-blog", "site-crm", "site-invoicing"]);
  });
  it("marks the area while there is something serious nobody saw", async () => {
    await at("/security");
    const signal = securityArea.useSignal!();
    expect(signal.value).toMatchObject({ tone: "danger", title: "2 problems to fix in your sites" });
    await router.push("/security/crm");
    await vi.dynamicImportSettled();
    await vi.waitFor(() => expect(called("security_seen")).toEqual([{ site: "crm" }]));
    await useSecurity().refresh();
    expect(signal.value).toBeNull();
  });
});

describe("one site", () => {
  const unfold = (w: VueWrapper, rule: string) => press(w, `[data-testid="finding-${rule}"] button`);

  it("opens the file at the line", async () => {
    const w = await at("/security/crm");
    await unfold(w, "checkpoint/sql");
    expect(w.text()).toContain("A visitor can read, change or delete the whole database.");
    await press(w, '[data-testid="open-file"]');
    expect(router.currentRoute.value.fullPath).toBe("/sites/crm/code?path=app/Http/Controllers/ReportController.php&line=42");
  });
  it("runs what fixes it in the terminal of the site", async () => {
    const w = await at("/security/blog");
    await unfold(w, "wp/closed");
    await press(w, '[data-testid="fix"]');
    expect(shell).toHaveBeenCalledWith({ site: "blog", run: "wp plugin deactivate display-widgets", title: "Deactivate it" });
    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ terminal: "1" }));
  });
  it("brings it to the assistant, which waits for a yes", async () => {
    const w = await at("/security/crm");
    await unfold(w, "checkpoint/sql");
    await press(w, '[data-testid="ask"]');
    expect(router.currentRoute.value.query.ask).toMatch(/^Fix this security problem: SQL put together from a variable in app\/Http/);
  });
  it("shows one stage at a time", async () => {
    const w = await at("/security/crm");
    expect(w.findAll('[data-testid^="finding-"]')).toHaveLength(6);
    await press(w, '[data-testid="stage-dependencies"]');
    expect(w.findAll('[data-testid^="finding-"]')).toHaveLength(2);
    await press(w, '[data-testid="stage-secrets"]');
    expect(w.text()).toContain("Nothing found in secrets.");
  });
  it("says what could not be looked at, with the way out", async () => {
    const w = await at("/security/invoicing");
    await press(w, '[data-testid="install"]');
    expect(shell).toHaveBeenCalledWith({ site: "invoicing", run: "composer install", title: "composer install" });
  });
  it("shows how far a scan is, and stops it", async () => {
    const w = await at("/security/crm", { security: "running" });
    expect(w.get('[data-testid="verdict"]').text()).toBe("Looking at the site");
    expect(w.get('[data-testid="stage-code"]').text()).toContain("SQL Injection Risks");
    await press(w, '[data-testid="stop"]');
    expect(called("security_stop")).toHaveLength(1);
  });
  it("keeps the address of the site online, and looks at it", async () => {
    const w = await at("/security/blog");
    await press(w, '[data-testid="online"]');
    await w.get('[data-testid="online-address"]').setValue("not an address");
    await w.get("form").trigger("submit");
    expect(w.text()).toContain("That is not an address");
    await w.get('[data-testid="online-address"]').setValue("blog.example.com/page");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(called("security_watch")[0]?.watch).toMatchObject({ addresses: { crm: "https://crm.example.com", blog: "https://blog.example.com" } });
    expect(called("security_scan")).toEqual([{ sites: ["blog"] }]);
  });
  it("says so when the site is gone", async () => {
    const w = await at("/security/gone");
    await vi.waitFor(() => expect(w.text()).toContain("This site is not here any more"));
  });
});
