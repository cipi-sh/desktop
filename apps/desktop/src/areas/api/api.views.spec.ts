import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import api from "../../../../../scripts/screenshots/mocks/api.js?raw";

import type { Ask } from "./backend";
import { dialogs, tabs, unfolded } from "./state";
import { flush, resetApi, useApi } from "./store";

vi.mock("@/ipc/client", async (original) => ({ ...(await original<object>()), pickSaveFile: async () => "/tmp/out.yaml", pickOpenFile: async () => "/tmp/api.json", sitesAndParked: async () => ({ sites: [{ name: "crm", framework: "laravel", secure: true }, { name: "blog", framework: "wordpress", secure: true }], parked: [] }) }));

vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ report: ref({ tld: "test", resolver_installed: true, http: { bound: 80 }, https: { bound: 443 } }), refresh: vi.fn() }) }));

import Nav from "./Nav.vue";
import { routes } from "./routes";

type Args = Record<string, unknown> & { ask: Ask; workspace: { collections: unknown[] }; secrets: Record<string, string> | null; text: string };
type Handler = (args: Args) => unknown;
const globals = globalThis as unknown as { __SHOT: object; __MOCK_AREAS: Record<string, Handler>; __TAURI_INTERNALS__: unknown };
const calls: { cmd: string; args: Args }[] = [];
const called = (cmd: string): Args[] => calls.filter((c) => c.cmd === cmd).map((c) => c.args);
const api_ = (): Ask[] => called("api_send").map((a) => a.ask).filter((a) => a.url.includes("/api/"));
let router: Router;
const open: VueWrapper[] = [];

async function at(path: string, wait = 200): Promise<VueWrapper> {
  router = createRouter({ history: createMemoryHistory(), routes: [...routes, { path: "/sites/:name", component: { template: "<i/>" } }] });
  await router.push(path);
  const w = mount({ components: { Nav }, template: "<div><Nav /><RouterView /></div>" }, { global: { plugins: [router] }, attachTo: document.body });
  open.push(w);
  await vi.waitFor(() => expect(useApi().ready.value).toBe(true));
  await new Promise((done) => setTimeout(done, wait));
  await flushPromises();
  return w;
}
beforeAll(() => {
  // jsdom does not lay text out, and CodeMirror asks where it is.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
beforeEach(() => {
  localStorage.clear();
  tabs.value = [];
  unfolded.clear();
  Object.assign(dialogs, { bring: null, export: null, environments: false });
  resetApi();
  globals.__SHOT = {};
  globals.__MOCK_AREAS = {};
  new Function(api)();
  calls.length = 0;
  globals.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd: string, args: Args) => {
      calls.push({ cmd, args });
      const found = globals.__MOCK_AREAS[cmd];
      if (cmd.startsWith("site_")) throw { code: "not_found", message: "no" };
      return found ? JSON.parse(JSON.stringify((await found(args)) ?? null)) : { type: "ok" };
    },
  };
});
afterEach(async () => {
  open.splice(0).forEach((w) => w.unmount());
  await flush();
});
const press = async (w: VueWrapper, id: string, wait = 200): Promise<void> => {
  await w.get(`[data-testid="${id}"]`).trigger("click");
  await new Promise((done) => setTimeout(done, wait));
  await flushPromises();
};

describe("a request", () => {
  it("is sent with the values of the environment, and looks at what comes back", async () => {
    const w = await at("/api/r/r-customers");
    await press(w, "send");
    expect(api_()).toHaveLength(1);
    expect(api_()[0]).toMatchObject({ method: "GET", url: "https://crm.test/api/customers?page=1&status=active", headers: [["Accept", "application/json"], ["Authorization", "Bearer 9|demo-token"]] });
    expect(w.get('[data-testid="status"]').text()).toBe("200 OK");
    await press(w, "answer-checks");
    expect(w.text()).toContain("meta.total is above 0");
  });
  it("says where the answer is not as it is described", async () => {
    const w = await at("/api/r/r-orders");
    await press(w, "send");
    await press(w, "answer-checks");
    expect(w.text()).toContain("data[1].total should be number, and is string.");
  });
  it("keeps a token for the next ones, in the secret store and not in the file", async () => {
    const w = await at("/api/r/r-login");
    const store = useApi();
    store.environment.value!.variables[1]!.value = "";
    await flush();
    expect(called("api_save").pop()?.secrets).toEqual({ "var/e-live/token": "4|demo-token" });
    await press(w, "send");
    expect(store.environment.value?.variables[1]?.value).toBe("9|demo-token");
    await flush();
    const saved = called("api_save").pop();
    expect(saved?.secrets).toMatchObject({ "var/e-local/token": "9|demo-token" });
    expect(JSON.stringify(saved?.workspace)).not.toContain("demo-token");
  });
  it("does not go out while a value is missing", async () => {
    const w = await at("/api/r/r-customer");
    useApi().requestOf("r-customer")!.path[0]!.value = "";
    await press(w, "send");
    expect(api_()).toHaveLength(0);
    expect(w.get('[data-testid="missing"]').text()).toContain("customer");
  });
  it("takes apart an address with a query, and a pasted curl command", async () => {
    const w = await at("/api/r/r-customers");
    const url = w.get('[data-testid="url"] input');
    await url.setValue("{{base_url}}/teams/:team?sort=name");
    const r = useApi().requestOf("r-customers")!;
    expect(r).toMatchObject({ url: "{{base_url}}/teams/:team", path: [{ name: "team", value: "" }] });
    expect(r.query.map((q) => q.name)).toEqual(["page", "status", "sort"]);
    const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, "clipboardData", { value: { getData: () => `curl -X PUT https://a.b/c -H 'X: 1' --data '{"a":1}'` } });
    url.element.dispatchEvent(event);
    expect(r).toMatchObject({ method: "PUT", url: "https://a.b/c", headers: [{ name: "X", value: "1" }], body: { type: "json" } });
  });
  it("offers to trust a certificate that is not known, and does it only then", async () => {
    const w = await at("/api/r/r-customers");
    globals.__SHOT = { api: "certificate" };
    new Function(api)();
    await press(w, "send");
    expect(api_()[0]?.insecure).toBe(false);
    await w.findAll("button").find((b) => b.text().startsWith("Trust crm.test"))?.trigger("click");
    await new Promise((done) => setTimeout(done, 200));
    expect(api_()[1]?.insecure).toBe(true);
  });
});

describe("a collection", () => {
  it("is run in order, and only what reads is chosen at first", async () => {
    const w = await at("/api/c/crm-api?tab=run");
    await press(w, "run", 900);
    expect(api_().map((a) => a.method)).toEqual(["GET", "GET", "GET", "GET"]);
    expect(w.get('[data-testid="tally"]').text()).toContain("4 of 4 as expected");
  });
  it("is brought up to a newer description", async () => {
    globals.__SHOT = { newer: true };
    new Function(api)();
    const w = await at("/api/c/crm-api", 400);
    expect(w.text()).toContain("Version 1.5.0 of the API is out");
    await press(w, "refresh");
    expect(w.text()).toContain("What you wrote is as it was.");
    expect(useApi().workspace.collections[0]?.source?.version).toBe("1.5.0");
  });
  it("is exported without its secrets", async () => {
    await at("/api/c/crm-api");
    dialogs.export = useApi().workspace.collections[0] ?? null;
    await flushPromises();
    document.querySelector<HTMLElement>('[data-testid="export-save"]')?.click();
    await vi.waitFor(() => expect(called("api_write_file")).toHaveLength(1));
    const text = called("api_write_file")[0]?.text ?? "";
    expect(text).toMatch(/^openapi: /);
    expect(text).not.toContain("demo-token");
  });
});

describe("finding an API", () => {
  it("finds those of the sites, and makes a collection in one click", async () => {
    globals.__SHOT = { api: "empty" };
    new Function(api)();
    const w = await at("/api", 3000);
    expect(w.findAll('[data-testid="found"]').map((f) => f.text())).toEqual([expect.stringContaining("CRM API"), expect.stringContaining("Field Notes")]);
    await press(w, "add-found");
    expect(router.currentRoute.value.path).toMatch(/^\/api\/c\//);
    expect(useApi().workspace.collections[0]).toMatchObject({ name: "CRM API", site: "crm", variables: [{ name: "base_url", value: "https://crm.test/api" }, { name: "token", secret: true }] });
  });
  it("does not write over secrets that could not be read", async () => {
    globals.__SHOT = { api: "locked" };
    new Function(api)();
    await at("/api/r/r-customers");
    useApi().environment.value!.variables[1]!.value = "new";
    await flush();
    expect(called("api_save").pop()?.secrets).toBeNull();
  });
});

describe("the sidebar", () => {
  it("removes with a way back, and closes the tab", async () => {
    const w = await at("/api/r/r-orders");
    const { remove, workspace } = useApi();
    const back = remove("f-orders");
    await flushPromises();
    expect(w.text()).toContain("not here any more");
    back?.();
    await flushPromises();
    expect(workspace.collections[0]?.items.map((i) => i.name)).toEqual(["Sign-in", "Customers", "Orders"]);
  });
  it("finds a request by its address", async () => {
    const w = await at("/api");
    await w.get('input[aria-label="Find a request"]').setValue("/orders/:order");
    expect(w.findAll('[data-testid="tree-row"]').map((r) => r.text())).toEqual(["CRM API", "Orders", "GETShow an order"]);
  });
});
