import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

import type { SiteEntry } from "@/ipc/types";

import db from "../../../../../../scripts/screenshots/mocks/db.js?raw";
import git from "../../../../../../scripts/screenshots/mocks/git.js?raw";
import vault from "../../../../../../scripts/screenshots/mocks/vault.js?raw";

const push = vi.hoisted(() => vi.fn());
vi.mock("vue-router", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push }) }));
vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ report: ref({ tld: "test", http: { bound: 80 }, https: { bound: 443 }, mail: { enabled: true, port: 2525 } }), refresh: vi.fn() }) }));
const heard = vi.hoisted(() => ({ job: (_: { payload: unknown }): void => undefined }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (event: string, handler: typeof heard.job) => {
    if (event === "db-job") heard.job = handler;
    return () => undefined;
  },
}));
vi.mock("@tauri-apps/api/path", () => ({ downloadDir: async () => "/home/me/Downloads", join: async (...parts: string[]) => parts.join("/") }));

import { resetRepositories } from "@/areas/git/store";
import { resetSiteCode } from "@/areas/git/lib/useSiteCode";

import OnlineView from "./OnlineView.vue";

type Args = Record<string, never> & { path: string; method: string; task: { options: { masks: unknown[]; skip_data: unknown[] } } };
type Handler = (args: Args) => unknown;
const globals = globalThis as unknown as { __SHOT: object; __MOCK_AREAS: Record<string, Handler>; __EMIT: (event: string, payload: unknown) => void; __TAURI_INTERNALS__: unknown };
const calls: { cmd: string; args: Args }[] = [];
const called = (cmd: string): Args[] => calls.filter((c) => c.cmd === cmd).map((c) => c.args);
const ENV = "APP_ENV=production\nDB_CONNECTION=mysql\nDB_HOST=127.0.0.1\nDB_DATABASE=crm\nDB_USERNAME=crm\nDB_PASSWORD=pw\nSENTRY_DSN=https://x";
let answers: Record<string, Handler>;

beforeEach(() => {
  globals.__SHOT = {};
  globals.__MOCK_AREAS = {};
  for (const source of [git, vault, db]) new Function(source)();
  const apps = globals.__MOCK_AREAS.servers_request as Handler;
  answers = {
    ...globals.__MOCK_AREAS,
    servers_request: (args) => {
      if (args.path.endsWith("/env/raw")) return { data: { text: ENV } };
      return /^\/apps\/[^/]+$/.test(args.path) ? { data: { php: "8.3" } } : apps(args);
    },
    site_file_read: ({ path }) => {
      if (path === ".env") return { text: "APP_ENV=local\nDB_CONNECTION=mysql\nDB_DATABASE=crm\nMY_KEY=1", stamp: "1" };
      throw { code: "not_found", message: "no" };
    },
    site_files_look: () => ({ folders: {}, files: {} }),
    list_services: () => ({ type: "services", services: [{ service: "mysql", type_id: "mysql", display_name: "MySQL", installed_versions: ["8.4.7"], selected_version: "8.4.7", state: "running", port: 3306, supports_databases: true }] }),
    addable_service_types: () => ({ type: "addable_services", types: [] }),
    list_site_processes: () => ({ type: "site_processes", sites: [] }),
    list_databases: () => ({ type: "databases", databases: [{ name: "crm" }] }),
    list_sites: () => ({ type: "sites", sites: [{ name: "crm", document_root: "/srv/crm" }], parked: [] }),
  };
  globals.__EMIT = (_, payload) => heard.job({ payload });
  globals.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd: string, args: Args) => {
      calls.push({ cmd, args });
      const found = answers[cmd];
      return found ? JSON.parse(JSON.stringify((await found(args)) ?? null)) : { type: "ok" };
    },
  };
  calls.length = 0;
  localStorage.clear();
  push.mockClear();
  resetRepositories();
  resetSiteCode();
});
let page: VueWrapper;
afterEach(() => page.unmount());

const site: SiteEntry = { name: "crm", document_root: "/srv/crm", php: "8.4", secure: true, kind: "linked", framework: "laravel" };
async function show(name = "crm"): Promise<void> {
  page = mount(OnlineView, { props: { site: { ...site, name }, url: "https://crm.test" } });
  await vi.waitFor(() => expect(page.text()).not.toContain("Asking your servers"));
  await flushPromises();
}
const at = (id: string) => page.get(`[data-testid="${id}"]`);

describe("a site and its copy online", () => {
  it("says where the work is, what to do next and what differs", async () => {
    await show();
    await vi.waitFor(() => at("differences"));
    expect(at("next").attributes("data-do")).toBe("commit");
    expect(at("differences").text()).toContain("PHP 8.4 here, 8.3 online");
    expect(at("differences").text()).toContain("MY_KEY");
    expect(at("differences").text()).toContain("SENTRY_DSN");
    expect(at("differences").text()).not.toContain("https://x");
  });

  it("guides a site that is not online", async () => {
    answers.servers_list = () => [];
    await show();
    expect(at("guide").text()).toContain("Add your Cipi server");
  });

  it("asks for the vault before anything is kept in it", async () => {
    answers.vault_status = () => ({ state: "locked", reason: "password", key_store: "keychain" });
    await show();
    await at("bring-start").trigger("click");
    await vi.waitFor(() => expect(at("bring").attributes("data-stage")).toBe("locked"));
    expect(called("vault_save_item")).toEqual([]);
    await page.get('[data-testid="bring"]').findAll("button").find((b) => b.text() === "Cancel")?.trigger("click");
  });

  it("brings the database here without the people in it", async () => {
    await show();
    await at("bring-start").trigger("click");
    await vi.waitFor(() => at("bring-go"));
    expect(calls.some((c) => c.cmd === "db_start")).toBe(false);
    await at("bring-go").trigger("click");
    await vi.waitFor(() => at("bring-done"), { timeout: 6000 });
    const [sent] = called("db_start") as unknown as { task: { to: string; to_database: string; options: { masks: unknown[]; skip_data: unknown[]; drop: boolean } } }[];
    expect(sent?.task).toMatchObject({ type: "copy", to: "local:mysql:3306", to_database: "crm", options: { drop: true } });
    expect(sent?.task.options.masks).toHaveLength(10);
    expect(sent?.task.options.skip_data).toHaveLength(3);
    // What was here is saved before its tables go.
    const order = calls.map((c) => c.cmd).filter((c) => c === "backup_database" || c === "db_start");
    expect(order).toEqual(["backup_database", "db_start"]);
  }, 10_000);

});
