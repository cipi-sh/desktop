import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import docsMock from "../../../../../scripts/screenshots/mocks/docs.js?raw";
import siteMock from "../../../../../scripts/screenshots/mocks/site.js?raw";

const SITES = ["portal", "invoicing", "crm"].map((name) => ({ name, document_root: `/Users/dev/Sites/${name}`, framework: "laravel", php: "8.4", secure: true, web_subpath: "public" }));
vi.mock("@/ipc/client", async (original) => ({ ...(await original<object>()), sitesAndParked: async () => ({ sites: SITES, parked: [] }) }));
vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ report: ref({ tld: "test", resolver_installed: true, http: { bound: 80 }, https: { bound: 443 } }), refresh: vi.fn() }) }));
// What it says to the assistant is enough here.
const { ask } = vi.hoisted(() => ({ ask: vi.fn(async () => null) }));
vi.mock("@/areas/brief/assistant", async () => ({ ask, paneShown: (await import("vue")).ref(false), draft: (await import("vue")).ref(null) }));
vi.mock("@/areas/brief/ui/AssistantPane.vue", () => ({ default: { template: "<i/>" } }));

import Nav from "./Nav.vue";
import { routes } from "./routes";
import { useDocsStore } from "./store";

type Handler = (args: Record<string, unknown>) => unknown;
const globals = globalThis as unknown as { __SHOT: object; __MOCK_AREAS: Record<string, Handler>; __TAURI_INTERNALS__: unknown; __FILES: { filesOf: (site: string) => Map<string, { body: string }> } };
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
const body = (site: string, path: string): string | undefined => globals.__FILES.filesOf(site).get(path)?.body;
vi.stubGlobal("ResizeObserver", class { observe(): void {} unobserve(): void {} disconnect(): void {} });
let router: Router;
const opened: VueWrapper[] = [];

async function at(path: string): Promise<VueWrapper> {
  router = createRouter({ history: createMemoryHistory(), routes: [...routes, { path: "/sites/:name/:tab?", name: "site", component: { template: "<i/>" } }] });
  await router.push(path);
  const w = mount({ components: { Nav }, template: "<div><Nav /><RouterView /></div>" }, { global: { plugins: [router] }, attachTo: document.body });
  opened.push(w);
  await settle();
  return w;
}
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await vi.dynamicImportSettled();
    await flushPromises();
  }
}
const click = async (selector: string): Promise<void> => {
  document.querySelector<HTMLElement>(selector)!.click();
  await settle();
};
beforeEach(() => {
  localStorage.clear();
  ask.mockClear();
  calls.length = 0;
  const { docs, git, beside } = useDocsStore();
  for (const all of [docs, git, beside]) for (const k of Object.keys(all)) delete all[k];
  Object.assign(globals, { __SHOT: {}, __MOCK_AREAS: {} });
  new Function(siteMock)();
  new Function(docsMock)();
  Element.prototype.scrollIntoView ??= () => {};
  globals.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      const found = globals.__MOCK_AREAS[cmd];
      if (!found) throw { code: "not_found", message: cmd };
      return JSON.parse(JSON.stringify((await found(args)) ?? null));
    },
  };
});
afterEach(() => opened.splice(0).forEach((w) => w.unmount()));

describe("the docs of every project", () => {
  it("says what has docs, what is not committed and what may be old", async () => {
    const w = await at("/docs");
    const cards = w.findAll('[data-testid="docs-card"]').map((c) => c.text());
    expect(cards).toHaveLength(2);
    expect(cards.find((c) => c.startsWith("portal"))).toMatch(/10 pages, 1 to commit.*2 may be old/);
  });
  it("finds a page in any of them, at its heading", async () => {
    const w = await at("/docs");
    await w.get('[data-testid="docs-search"]').setValue("holes");
    await w.get('[data-testid="docs-results"] button').trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/docs/invoicing/numbers");
  });
});

describe("a page", () => {
  it("says that the code it talks about changed, until somebody says it is right", async () => {
    const w = await at("/docs/portal/bookings");
    expect(w.get('[data-testid="doc-behind"]').text()).toContain("app/Actions/BookClass.php");
    await click('[data-testid="doc-right"]');
    expect(w.find('[data-testid="doc-behind"]').exists()).toBe(false);
    await vi.waitFor(() => expect(body("portal", ".docs/bookings.md")).toMatch(/^---\nchecked: \d{4}-\d\d-\d\d\n---\n\n# How bookings work/), { timeout: 3000 });
  });
  it("asks the assistant with the files that changed", async () => {
    await at("/docs/portal/bookings");
    await click('[data-testid="doc-update"]');
    expect(ask).toHaveBeenCalledTimes(1);
    const text = (ask.mock.calls[0] as unknown as [unknown, string])[1];
    expect(text).toContain("`.docs/bookings.md`");
    expect(text).toContain("`config/gym.php`");
  });
  it("is made where it was asked for, and opens to be written", async () => {
    await at("/docs/portal/decisions");
    await click('[aria-label="New page under Decisions"]');
    const title = document.querySelector<HTMLInputElement>('[data-testid="doc-title"]')!;
    title.value = "One database";
    title.dispatchEvent(new Event("input"));
    await settle();
    document.querySelector("#doc-new")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(body("portal", ".docs/decisions/one-database.md")).toMatch(/^# One database\n/);
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/docs/portal/decisions/one-database"));
    await settle();
    expect(document.querySelector('[data-testid="doc-editor"]')).not.toBeNull();
  });
  it("of Larapilot is only to read", async () => {
    const w = await at("/docs/invoicing/~/.larapilot/docs/PRD.md");
    expect(w.get('[data-testid="doc-beside"]').text()).toContain("commands of Larapilot");
    expect(w.find('[data-testid="doc-edit"]').exists()).toBe(false);
  });
  it("commits only what was chosen", async () => {
    await at("/docs/portal");
    await click('[data-testid="docs-commit"]');
    document.querySelector("#doc-commit")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(calls.find((c) => c.cmd === "docs_commit")?.args).toEqual({ site: "portal", message: "Docs: The timetable", paths: [".docs/bookings/timetable.md"] });
  });
});

describe("a project without docs", () => {
  it("starts from a page to write, and tells the assistants", async () => {
    await at("/docs/crm");
    await click('[data-testid="docs-begin"]');
    expect(body("crm", ".docs/README.md")).toMatch(/^# crm\n/);
    expect(body("crm", ".docs/AGENTS.md")).toContain("cipi-docs:");
    expect(body("crm", "AGENTS.md")).toContain(".docs/README.md");
    expect(document.querySelector('[data-testid="doc-editor"]')).not.toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
  it("can have them written by the assistant", async () => {
    await at("/docs/crm");
    await click('[data-testid="docs-write"]');
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
