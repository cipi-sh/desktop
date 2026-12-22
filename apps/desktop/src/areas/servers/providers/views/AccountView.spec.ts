import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { useToast } from "@/composables/useToast";

import ConfirmHost from "../../ui/ConfirmHost.vue";
import type { Listing } from "../api";
import { forgetListings } from "../lib/listings";
import { resetProviders } from "../store";
import { account, action, cell, column, connector, field, row, section } from "../testing";
import AccountView from "./AccountView.vue";

const AT = "/servers/providers/a1b2c3d4e5f60718";
const SECTIONS = [
  section({
    key: "servers", label: "Servers", columns: [column("name"), column("status", "badge")],
    actions: [action({ key: "reboot", label: "Reboot", confirm: "Reboot the server?" }), action({ key: "delete", label: "Delete", danger: true })],
    toolbar: [action({ key: "create", label: "New server", primary: true, fields: [field({ name: "name", label: "Name", required: true })] })],
  }),
  section({ key: "zones", label: "Zones", icon: "globe", actions: [action({ key: "records", label: "DNS records", opens: "records" })] }),
  section({ key: "records", label: "DNS records", parent: "zones", parent_label: "zone_name", columns: [column("type", "badge"), column("name", "mono")] }),
  section({ key: "about", label: "About", kind: "info", columns: [] }),
];
let lists: Record<string, Listing | { code: string; message: string }>;
let wrapper: VueWrapper;
let router: Router;
const asks = (method: string): Record<string, unknown>[] => invoke.mock.calls.filter(([cmd, args]) => cmd === "connectors_ask" && args.ask.method === method).map(([, args]) => args.ask);
const toasted = (): string[] => useToast().toasts.value.map((t) => [t.title, t.detail].filter(Boolean).join(": "));
let ran: unknown;

async function open(path: string): Promise<void> {
  router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/servers/providers/:account/:section?", component: AccountView }, { path: "/:any(.*)*", component: { template: "<div />" } }] });
  await router.push(path);
  wrapper = mount({ components: { ConfirmHost }, template: "<div><RouterView /><ConfirmHost /></div>" }, { global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
}
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
async function press(text: string): Promise<void> {
  button(text)?.click();
  await flushPromises();
}
async function choose(name: string, item: string): Promise<void> {
  const trigger = document.querySelector(`[aria-label*="${name}"][aria-haspopup]`);
  trigger?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await flushPromises();
  [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent?.trim() === item)?.click();
  await flushPromises();
}

beforeEach(() => {
  resetProviders();
  forgetListings("a1b2c3d4e5f60718");
  for (const toast of [...useToast().toasts.value]) useToast().dismiss(toast.id);
  ran = { message: "Done at Cumulus", title: null, data: null, poll: null };
  lists = {
    servers: { kind: "table", rows: [row("1", { name: "web-01", status: cell("running", "green") }, ["reboot", "delete"]), row("2", { name: "web-02", status: cell("off", "red") }, ["delete"])] },
    zones: { kind: "table", rows: [row("z1", { name: "example.com" }, ["records"])] },
    records: { kind: "table", rows: [row("r1", { type: "A", name: "www.example.com" })] },
    about: { kind: "info", info: [{ title: "Plan", lines: [{ label: "Name", value: "Team" }], text: null }] },
  };
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string, args: { ask?: { method: string; section: string } }) => {
    const simple: Record<string, unknown> = { connectors_state: { bundled: true, php: "8.4", accounts: [account()] }, connectors_catalog: [connector()], connectors_sections: SECTIONS, servers_list: [] };
    if (cmd !== "connectors_ask") return simple[cmd] ?? null;
    const reply = args.ask?.method === "list" ? lists[args.ask.section] : args.ask?.method === "defaults" ? {} : ran;
    if (reply && typeof reply === "object" && "code" in reply) throw reply;
    return reply;
  });
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

describe("the page of an account", () => {
  it("opens at the first section and lists it by its columns", async () => {
    await open(AT);
    expect(router.currentRoute.value.path).toBe(`${AT}/servers`);
    expect([...document.querySelectorAll("tbody tr")].map((r) => r.textContent?.trim())).toEqual(["web-01running", "web-02off"]);
    expect(asks("list")).toEqual([{ method: "list", section: "servers", context: {} }]);
  });

  it("shows facts as cards", async () => {
    await open(`${AT}/about`);
    expect(document.body.textContent).toContain("Plan");
    expect(document.body.textContent).toContain("Team");
  });

  it("finds a row by what is written in it", async () => {
    await open(`${AT}/servers`);
    const find = document.querySelector<HTMLInputElement>("input[aria-label='Find in Servers']") as HTMLInputElement;
    find.value = "RUNN";
    find.dispatchEvent(new Event("input"));
    await flushPromises();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(document.body.textContent).toContain("1 of 2 items");
    find.value = "nothing";
    find.dispatchEvent(new Event("input"));
    await flushPromises();
    expect(document.body.textContent).toContain("Nothing here matches “nothing”.");
    find.value = "";
    find.dispatchEvent(new Event("input"));
  });

  it("says why a list could not be read, and reads it again", async () => {
    const before = lists.servers as Listing;
    lists.servers = { code: "provider", message: "Cumulus: too many requests" };
    await open(`${AT}/servers`);
    expect(document.body.textContent).toContain("Servers could not be read");
    expect(document.body.textContent).toContain("Cumulus: too many requests");
    lists.servers = before;
    await press("Try again");
    expect(document.querySelectorAll("tbody tr")).toHaveLength(2);
  });

  it("says when the account is gone", async () => {
    await open("/servers/providers/ffffffffffffffff");
    expect(document.body.textContent).toContain("This account is not connected any more");
  });
});

describe("a list below a row", () => {
  it("opens with what the row hands down, and leads back", async () => {
    ran = { opens: "records", scope: { zone_id: "z1", zone_name: "example.com" } };
    await open(`${AT}/zones`);
    await press("DNS records");
    expect(router.currentRoute.value.path).toBe(`${AT}/records`);
    expect(asks("list").at(-1)).toEqual({ method: "list", section: "records", context: { zone_id: "z1", zone_name: "example.com" } });
    expect(document.body.textContent).toContain("example.com");
    expect(document.querySelector(`a[href='${AT}/zones']`)?.textContent).toBe("Zones");
  });

  it("goes to the list above when it is not known of which row", async () => {
    await open(`${AT}/records?in=99`);
    expect(router.currentRoute.value.path).toBe(`${AT}/zones`);
  });
});

describe("what can be done with a row", () => {
  it("is asked first, done, said, and the list is read again", async () => {
    await open(`${AT}/servers`);
    await choose("web-01", "Reboot");
    expect(document.body.textContent).toContain("Reboot web-01?");
    expect(asks("run")).toEqual([]);
    await press("Reboot");
    expect(asks("run")).toEqual([{ method: "run", section: "servers", action: "reboot", toolbar: false, row: '{"id":"1"}', context: {}, input: {} }]);
    expect(toasted()).toContain("Done at Cumulus");
    expect(asks("list")).toHaveLength(2);
  });

  it("wants the name of a server typed before it is deleted", async () => {
    await open(`${AT}/servers`);
    await choose("web-02", "Delete");
    expect(button("Delete")?.disabled).toBe(true);
    const typed = document.querySelector<HTMLInputElement>("[role=dialog] input, [role=alertdialog] input") as HTMLInputElement;
    typed.value = "web-02";
    typed.dispatchEvent(new Event("input"));
    await flushPromises();
    await press("Delete");
    expect(asks("run").map((ask) => ask.action)).toEqual(["delete"]);
  });

  it("only offers what makes sense for the row", async () => {
    await open(`${AT}/servers`);
    document.querySelector('[aria-label*="web-02"][aria-haspopup]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flushPromises();
    expect([...document.querySelectorAll("[role=menuitem]")].map((i) => i.textContent?.trim())).toEqual(["Details", "Delete"]);
  });

  it("explains that a row has changed meanwhile, and reads the list again", async () => {
    ran = { code: "refused", message: "This action does not apply to it." };
    await open(`${AT}/servers`);
    await choose("web-01", "Reboot");
    await press("Reboot");
    expect(toasted().join()).toContain("It has changed since the list was read");
    expect(asks("list")).toHaveLength(2);
  });
});
