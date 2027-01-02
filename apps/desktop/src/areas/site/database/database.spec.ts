import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import { called, id, startDb } from "@/areas/vault/db/testDb";
import { openQuery, openWorkspaces, workspace } from "@/areas/vault/db/workspace";
import type { ServiceStatus, SiteEntry } from "@/ipc/types";

import DatabaseView from "./DatabaseView.vue";
import { fileOf, readSettings, sourcesOf, whyNone } from "./sources";

const site = (more: Partial<SiteEntry> = {}): SiteEntry => ({ name: "crm", document_root: "/Sites/crm", php: "8.4", secure: true, kind: "linked", framework: "laravel", ...more }) as SiteEntry;
const service = (type_id: string, port: number, more: Partial<ServiceStatus> = {}): ServiceStatus =>
  ({ service: type_id, type_id, display_name: { mysql: "MySQL", postgres: "PostgreSQL", redis: "Redis" }[type_id] ?? type_id, installed_versions: ["8"], selected_version: "8", state: "running", port, supports_databases: true, enabled: true, pid: 1, listen: null, ...more }) as ServiceStatus;
const MYSQL = service("mysql", 3306);
const LARAVEL = "DB_CONNECTION=mysql\nDB_HOST=127.0.0.1\nDB_PORT=3306\nDB_DATABASE=crm\nREDIS_HOST=127.0.0.1";

describe("what a site keeps its data in", () => {
  const first = (s: SiteEntry, files: Record<string, string>, services = [MYSQL, service("postgres", 5432), service("redis", 6379)]) => {
    const settings = readSettings(s, files);
    const all = sourcesOf(s, settings, services, []);
    return { own: all.filter((x) => x.group === "site").map((x) => `${x.id} ${x.database ?? ""}`.trim()), why: whyNone(settings, all) };
  };
  it("is read from the settings of each framework", () => {
    expect(first(site(), { ".env": LARAVEL })).toEqual({ own: ["local:mysql:3306:crm crm", "local:redis:6379:crm"], why: "" });
    expect(first(site({ framework: "symfony" }), { ".env": 'DATABASE_URL="postgresql://app:pw@127.0.0.1:5432/app?serverVersion=16"' }).own).toEqual(["local:postgres:5432:crm app"]);
    expect(first(site({ framework: "wordpress" }), { "wp-config.php": "<?php\ndefine( 'DB_NAME', 'blog' );\ndefine( 'DB_HOST', 'localhost' );\n" }).own).toEqual(["local:mysql:3306:crm blog"]);
    expect(first(site({ framework: undefined }), { ".env": "database.default.hostname = localhost\ndatabase.default.database = ci4\ndatabase.default.DBDriver = MySQLi" }).own).toEqual(["local:mysql:3306:crm ci4"]);
  });
  it("can be a file of the project", () => {
    expect(first(site(), { ".env": "DB_CONNECTION=sqlite" }).own).toEqual(["local:sqlite:/Sites/crm/database/database.sqlite"]);
    expect(first(site({ framework: "symfony" }), { ".env": "DATABASE_URL=sqlite:///%kernel.project_dir%/var/data_%kernel.environment%.db" }).own).toEqual(["local:sqlite:/Sites/crm/var/data_dev.db"]);
    expect(fileOf(site(), "/tmp/x.sqlite")).toBe("/tmp/x.sqlite");
  });
  it("is told when it cannot be opened", () => {
    expect(first(site(), {}).why).toBe("Its settings do not name a database.");
    expect(first(site(), { ".env": LARAVEL.replace("127.0.0.1", "mysql") }).why).toContain("only its containers can reach");
    expect(first(site(), { ".env": LARAVEL.replace("3306", "3399") }).why).toContain("port 3399, and Cipi has no such service");
    expect(first(site(), { ".env": LARAVEL.replace("DB_HOST=127.0.0.1", "DB_HOST=db.example.com") }).why).toContain("Save a connection to it");
  });
});

describe("the Database tab", () => {
  let page: VueWrapper | null = null;
  let services: ServiceStatus[];
  let env: string;
  let router: Router;
  const open = async (): Promise<VueWrapper> => {
    router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:rest(.*)*", component: { template: "<p />" } }] });
    await router.push("/sites/crm/database");
    page = mount(DatabaseView, { props: { site: site() }, global: { plugins: [router] }, attachTo: document.body });
    await vi.waitFor(() => expect(page!.findAll(".animate-spin").map((s) => s.element.parentElement!.outerHTML.slice(0, 300))).toEqual([]));
    await flushPromises();
    return page;
  };
  beforeEach(async () => {
    services = [{ ...MYSQL }, service("postgres", 5432, { state: "stopped" })];
    env = LARAVEL;
    await startDb({}, {
      list_services: () => ({ type: "services", services }),
      start_service: ({ service: name }) => {
        services = services.map((s) => (s.service === name ? { ...s, state: "running" } : s));
        return { type: "ok" };
      },
      create_database: () => ({ type: "ok" }),
      site_file_read: ({ path }) => {
        if (path !== ".env") throw { code: "missing", message: "No such file" };
        return { text: env, hash: "1" };
      },
    });
  });
  afterEach(() => {
    page?.unmount();
    page = null;
    document.body.innerHTML = "";
  });
  const press = async (text: string): Promise<void> => {
    [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find((b) => b.textContent?.includes(text))!.click();
    await flushPromises();
  };
  const pickOther = async (text: string): Promise<void> => {
    document.querySelector('[data-testid="database-source"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flushPromises();
    await press(text);
  };

  it("has all of Databases on the one of the site, which stays apart from the others", async () => {
    const w = await open();
    const own = workspace("local:mysql:3306:crm");
    expect(own.state).toBe("open");
    expect(w.get('[data-testid="schema-tree"]').text()).toContain("orders");
    expect(w.text()).toContain("New query");
    expect(workspace("local:mysql:3306").state).toBe("idle");
    openQuery(own, { text: "select 1" });
    expect(workspace("local:mysql:3306").tabs).toHaveLength(0);
    // Away and back: it is as it was.
    page!.unmount();
    await open();
    expect(called("db_open")).toHaveLength(1);
    expect(own.tabs).toHaveLength(1);
  });

  it("makes the database the settings name, when it is missing", async () => {
    env = LARAVEL.replace("DB_DATABASE=crm", "DB_DATABASE=not_there");
    const w = await open();
    await vi.waitFor(() => expect(w.find('[data-testid="database-notice"]').text()).toContain("has no database called that"));
    await press("Create it");
    expect(called("create_database")).toEqual([{ service: "mysql", name: "not_there" }]);
    expect(workspace("local:mysql:3306:crm").database).toBe("not_there");
    await press("Set up the site");
    expect(w.emitted("go")).toEqual([["setup"]]);
  });

  it("starts the service when it is stopped", async () => {
    services = [{ ...MYSQL, state: "stopped" }];
    const w = await open();
    expect(w.text()).toContain("MySQL is not running");
    expect(called("db_open")).toHaveLength(0);
    await w.get('[data-testid="start-database"]').trigger("click");
    await flushPromises();
    await flushPromises();
    expect(w.find('[data-testid="workspace"]').exists()).toBe(true);
  });

  it("opens another one in the same place, and remembers it", async () => {
    await open();
    await pickOther("Shop staging");
    expect(workspace(id("harbourDbStaging")).state).toBe("open");
    expect(router.currentRoute.value.path).toBe("/sites/crm/database");
    page!.unmount();
    const again = await open();
    expect(again.get('[data-testid="database-source"]').text()).toContain("Shop staging");
  });

  it("closes without leaving the site", async () => {
    const w = await open();
    w.get('[aria-label="More"]').element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flushPromises();
    await press("Disconnect");
    expect(openWorkspaces.value).toEqual([]);
    expect(w.text()).toContain("crm is closed");
    await press("Open it");
    await flushPromises();
    expect(w.find('[data-testid="workspace"]').exists()).toBe(true);
  });
});
