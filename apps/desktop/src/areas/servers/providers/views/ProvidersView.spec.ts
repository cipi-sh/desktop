import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import ConfirmHost from "../../ui/ConfirmHost.vue";
import type { Account } from "../api";
import { providerCommands } from "../commands";
import { providerRoutes } from "../routes";
import { resetProviders, useProviders } from "../store";
import { account, connector } from "../testing";

const CATALOG = [
  connector(),
  connector({ key: "zonefile", label: "Zonefile", short: "Zonefile", category: "dns", description: "Domains and their records.", also_in: { storage: "Buckets with a domain." } }),
];
let accounts: Account[];
let wrapper: VueWrapper;
let router: Router;

async function open(path: string): Promise<void> {
  router = createRouter({ history: createMemoryHistory(), routes: providerRoutes });
  await router.push(path);
  wrapper = mount({ components: { ConfirmHost }, template: "<div><RouterView /><ConfirmHost /></div>" }, { global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
}
const text = (): string => document.body.textContent ?? "";
const button = (label: string): HTMLButtonElement | undefined => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
async function press(label: string): Promise<void> {
  button(label)?.click();
  await flushPromises();
}
const offered = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>("[data-connector]")].map((c) => c.dataset.connector);
async function search(typed: string): Promise<void> {
  const input = document.querySelector<HTMLInputElement>("input[aria-label='Find a provider']") as HTMLInputElement;
  input.value = typed;
  input.dispatchEvent(new Event("input"));
  await flushPromises();
}

beforeEach(() => {
  localStorage.clear();
  resetProviders();
  accounts = [account({ id: "b".repeat(16), connector: "zonefile", name: "Old zones", healthy: false, status: "Invalid token" }), account()];
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string) => ({ connectors_state: { bundled: true, php: "8.4", accounts }, connectors_catalog: CATALOG })[cmd] ?? null);
});
afterEach(() => {
  wrapper?.unmount();
  document.body.innerHTML = "";
});

describe("the connected accounts", () => {
  it("are listed by kind, with the one that was refused called out", async () => {
    await open("/servers/providers");
    const rows = [...document.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(rows[0]).toContain("Acme");
    expect(rows[0]).toContain("Connected");
    expect(rows[1]).toContain("Refused");
    expect(text()).toContain("Old zones was refused when last checked.");
  });

  it("say what providers are for when there are none", async () => {
    accounts = [];
    await open("/servers/providers");
    expect(text()).toContain("Point a domain at a server");
    await press("Add a provider");
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/servers/providers/add"));
  });

  it("are forgotten only after a question", async () => {
    await open("/servers/providers");
    document.querySelector('[aria-label="Actions for Acme"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flushPromises();
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent?.trim() === "Disconnect")?.click();
    await flushPromises();
    expect(text()).toContain("Disconnect Acme?");
    expect(text()).toContain("Nothing changes at Cumulus Cloud");
    expect(invoke).not.toHaveBeenCalledWith("connectors_remove", expect.anything());
    await press("Disconnect");
    expect(invoke).toHaveBeenCalledWith("connectors_remove", { id: "a1b2c3d4e5f60718" });
    expect(useProviders().accounts.value.map((a) => a.name)).toEqual(["Old zones"]);
  });
});

describe("the catalogue", () => {
  it("is searched by name and by what a provider does", async () => {
    await open("/servers/providers/add");
    expect(offered()).toEqual(["cumulus", "zonefile"]);
    await search("buckets");
    expect(offered()).toEqual(["zonefile"]);
    await search("nothing like it");
    expect(offered()).toEqual([]);
    expect(text()).toContain("No provider matches “nothing like it”");
  });

  it("shows a provider in each of its kinds, and remembers the kind", async () => {
    await open("/servers/providers/add");
    [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Object storage"))?.click();
    await flushPromises();
    expect(offered()).toEqual(["zonefile"]);
    expect(text()).toContain("Buckets with a domain.");
    expect(localStorage.getItem("cipi.providers.category")).toBe("storage");
  });

  it("asks for the credentials of the one that is chosen", async () => {
    await open("/servers/providers/add");
    document.querySelector<HTMLElement>("[data-connector=cumulus]")?.click();
    await flushPromises();
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Connect Cumulus Cloud");
  });
});

describe("the palette", () => {
  it("opens the page, a new provider and every account", async () => {
    await useProviders().load();
    const push = vi.fn();
    const commands = providerCommands();
    expect(commands.map((c) => c.title)).toEqual(["Providers", "Add provider", "Old zones", "Acme"]);
    for (const command of commands) await command.run({ push } as never);
    expect(push.mock.calls.flat()).toEqual(["/servers/providers", "/servers/providers/add", `/servers/providers/${"b".repeat(16)}`, "/servers/providers/a1b2c3d4e5f60718"]);
  });
});
