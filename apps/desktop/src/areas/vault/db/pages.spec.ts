import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";

import { peekVault } from "../useVault";
import { databaseCommands } from "./commands";
import { databaseRoutes } from "./routes";
import { called, id, startDb } from "./testDb";
import { openWorkspaces, workspace } from "./workspace";

let page: VueWrapper | null = null;
async function open(path: string): Promise<{ page: VueWrapper; router: Router }> {
  const elsewhere = { path: "/:rest(.*)*", component: { template: "<p>Elsewhere</p>" } };
  const router = createRouter({ history: createMemoryHistory(), routes: [...databaseRoutes, elsewhere] });
  await router.push(path);
  page = mount(RouterView, { global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return { page, router };
}
const at = (router: Router): string => router.currentRoute.value.fullPath;
async function press(text: string): Promise<void> {
  const found = [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find((b) => b.textContent?.trim() === text);
  if (!found) throw new Error(`nothing says ${text}`);
  found.click();
  await flushPromises();
}

beforeEach(async () => {
  await Promise.all(databaseRoutes.map((r) => (r.component as () => Promise<unknown>)()));
  await startDb();
});
afterEach(() => {
  page?.unmount();
  page = null;
  document.body.innerHTML = "";
});

describe("the list", () => {
  it("tests a connection without opening it", async () => {
    const { page } = await open(`/vault/databases?item=${id("harbourDbStaging")}`);
    await press("Test connection");
    expect(page.get('[data-testid="test-report"]').text()).toContain("Connected");
    expect(called("db_open")).toHaveLength(0);
  });

  it("leads to the SSH connection when its host key stops the test", async () => {
    await startDb({ db: "host_key" });
    const { router } = await open(`/vault/databases?item=${id("harbourDbStaging")}`);
    await press("Test connection");
    await press("Check the key in SSH");
    expect(at(router)).toMatch(/^\/vault\/ssh\/.+/);
  });
});

describe("a workspace", () => {
  it("opens, shows its tables, and stays open while one is elsewhere", async () => {
    const connection = id("harbourDbStaging");
    const { page, router } = await open(`/vault/databases/${connection}`);
    expect(page.get('[data-testid="schema-tree"]').text()).toContain("orders");
    await router.push("/elsewhere");
    await flushPromises();
    expect(called("db_close")).toHaveLength(0);
    await router.push(`/vault/databases/${connection}`);
    await flushPromises();
    expect(called("db_open")).toHaveLength(1);
  });

  it("closes the database it shows when it is told to disconnect", async () => {
    const connection = id("harbourDbStaging");
    const { page, router } = await open(`/vault/databases/${connection}`);
    page.get('[aria-label="More"]').element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flushPromises();
    await press("Disconnect");
    await flushPromises();
    expect(at(router)).toBe("/vault/databases");
    expect(called("db_close")).toEqual([{ connection }]);
    expect(openWorkspaces.value).toEqual([]);
  });

  it("says why it did not open, and where to check the host key", async () => {
    await startDb({ db: "host_key" });
    const { page, router } = await open(`/vault/databases/${id("harbourDb")}`);
    expect(page.find('[data-testid="connect-failed"]').exists()).toBe(true);
    await press("Check the key in SSH");
    expect(at(router)).toMatch(/^\/vault\/ssh\/.+/);
  });
});

describe("the palette", () => {
  it("has every connection, and the tables of those that are open", async () => {
    const titles = (): string[] => databaseCommands().map((c) => c.title ?? "");
    expect(titles()).toEqual(expect.arrayContaining(["Databases", "New database connection", "Open database Shop staging"]));
    expect(titles()).not.toContain("orders");
    await open(`/vault/databases/${id("harbourDbStaging")}`);
    expect(titles()).toEqual(expect.arrayContaining(["Go to Shop staging", "New query on Shop staging", "orders"]));

    const pushed: string[] = [];
    databaseCommands().find((c) => c.title === "orders")!.run({ push: (path: string) => void pushed.push(path) } as unknown as Parameters<ReturnType<typeof databaseCommands>[number]["run"]>[0]);
    expect(pushed).toEqual([`/vault/databases/${id("harbourDbStaging")}`]);
    expect(workspace(id("harbourDbStaging")).tabs).toHaveLength(1);
  });

  it("does not open the vault to fill itself", async () => {
    await startDb({ vault: "locked" });
    databaseCommands();
    expect(called("vault_unlock")).toHaveLength(0);
    expect(peekVault().open.value).toBe(false);
  });
});
