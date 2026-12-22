import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { flushPromises, mount } from "@vue/test-utils";
import { nextTick, ref } from "vue";

import { commands } from "./commands";
import { addingServer } from "./connections/dialogs";
import Nav from "./Nav.vue";
import { SERVER_PAGES } from "./pages";
import { routes } from "./routes";
import { answering, HERE, openPage, page, server, THERE } from "./testing";
import { useEdited } from "./useEdited";

let wrapper: VueWrapper;
beforeEach(() => {
  invoke.mockReset();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

async function open(servers = [server(), server({ id: THERE, name: "web-02", paused: true })], path = `/servers/${HERE}/firewall`): Promise<void> {
  invoke.mockImplementation(answering(servers, {}).invoke);
  wrapper = await openPage(Nav, {}, path);
}
const links = (): (string | null)[] => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));

describe("the sidebar of the servers", () => {
  it("has the fleet and the providers alone until there is a server", async () => {
    await open([], "/servers");
    expect(links()).toEqual(["/servers", "/servers/providers"]);
  });
  it("has every page of the server one is on", async () => {
    await open();
    expect(links().filter((l) => l?.startsWith(`/servers/${HERE}`))).toHaveLength(SERVER_PAGES.length);
    expect(page()).toContain("Operations");
  });
});

describe("the routes and the palette", () => {
  it("has a route for every page, and leaves /servers/providers free", () => {
    const at = routes.find((r) => r.children);
    for (const p of SERVER_PAGES) expect(at?.children?.some((c) => c.path === p.path)).toBe(true);
    expect(new Set(SERVER_PAGES.map((p) => p.path)).size).toBe(SERVER_PAGES.length);
    expect(new RegExp(String(at?.path).replace("/servers/:server", "")).test("providers")).toBe(false);
  });
  it("goes to a page of any server that is not paused", async () => {
    await open();
    const list = commands();
    const push = vi.fn();
    void list.find((c) => c.id === `servers:${HERE}:backups`)?.run({ push } as never);
    expect(push).toHaveBeenCalledWith(`/servers/${HERE}/backups`);
    expect(list.some((c) => c.id === `servers:${THERE}`)).toBe(true);
    expect(list.some((c) => c.id.startsWith(`servers:${THERE}:`))).toBe(false);
    void list.find((c) => c.id === "servers:add")?.run({ push } as never);
    expect(addingServer.value).toBe(true);
    addingServer.value = false;
    await flushPromises();
  });
});

describe("a draft over what the server has", () => {
  it("follows the server until it is changed, then keeps the change", async () => {
    const said = ref({ delay: 0 });
    let edited!: ReturnType<typeof useEdited<{ delay: number }>>;
    wrapper = mount({ setup: () => ((edited = useEdited(() => said.value)), () => null) });
    said.value = { delay: 6 };
    await nextTick();
    expect([edited.draft.value.delay, edited.dirty.value]).toEqual([6, false]);
    edited.draft.value.delay = 12;
    said.value = { delay: 24 };
    await nextTick();
    expect([edited.draft.value.delay, edited.dirty.value]).toEqual([12, true]);
    edited.discard();
    expect([edited.draft.value.delay, edited.dirty.value]).toEqual([24, false]);
  });
});
