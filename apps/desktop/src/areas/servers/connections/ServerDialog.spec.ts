import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("vue-router", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push }) }));

import type { Server } from "../api";
import { resetServers } from "../useServers";
import ServerDialog from "./ServerDialog.vue";

const SERVER: Server = {
  id: "aaaaaaaaaa", name: "web-01", url: "https://web-01.example.com", production: false, paused: false, from_cli: false,
  ip: null, hostname: null, cipi: null, access_client_id: null, last_seen: null, last_error: null,
};
const STATUS = { data: { system: { cipi: "6.0.0" } } };
let wrapper: VueWrapper;
let replies: Record<string, unknown>;

async function open(server: Server | null = null): Promise<void> {
  wrapper = mount(ServerDialog, { props: { open: true, server }, attachTo: document.body });
  await flushPromises();
}
function field(label: string): HTMLInputElement {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label));
  return document.getElementById(found?.getAttribute("for") ?? "") as HTMLInputElement;
}
async function type(label: string, value: string): Promise<void> {
  const input = field(label);
  input.value = value;
  input.dispatchEvent(new Event("input"));
  await flushPromises();
}
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
async function submit(): Promise<void> {
  document.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}
const called = (cmd: string): unknown[] => invoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args);

beforeEach(() => {
  resetServers();
  push.mockReset();
  replies = { servers_list: [SERVER], servers_test: STATUS, servers_add: SERVER, servers_edit: SERVER };
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string) => {
    const reply = replies[cmd];
    if (reply && typeof reply === "object" && "code" in reply) throw reply;
    return reply;
  });
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

describe("connecting a server", () => {
  it("asks the server first, names it after its address, then opens it", async () => {
    await open();
    expect(button("Connect")?.disabled).toBe(true);
    await type("Address", "https://web-01.example.com");
    await type("Token", "1|abc");
    await submit();
    const draft = expect.objectContaining({ name: "web-01", url: "https://web-01.example.com", token: "1|abc" });
    expect(called("servers_test")).toEqual([{ id: null, draft }]);
    expect(called("servers_add")).toEqual([{ draft }]);
    expect(push).toHaveBeenCalledWith("/servers/aaaaaaaaaa");
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
  });

  it("puts a refused token beside the token, and saves nothing", async () => {
    replies.servers_test = { code: "unauthorized", message: "The server does not know this token.", status: 401 };
    await open();
    await type("Address", "https://web-01.example.com");
    await type("Token", "wrong");
    await submit();
    expect(document.body.textContent).toContain("The server does not know this token.");
    expect(field("Token").getAttribute("aria-invalid")).toBe("true");
    expect(called("servers_add")).toEqual([]);
    expect(button("Save without checking")).toBeUndefined();
  });

  it("lets a server that is down be saved all the same", async () => {
    replies.servers_test = { code: "unreachable", message: "web-01.example.com does not answer.", status: null };
    await open();
    await type("Address", "https://web-01.example.com");
    await type("Token", "1|abc");
    await submit();
    expect(document.body.textContent).toContain("web-01.example.com does not answer.");
    button("Save without checking")?.click();
    await flushPromises();
    expect(called("servers_add")).toHaveLength(1);
  });

  it("keeps the token of a server it edits, until the address changes", async () => {
    await open(SERVER);
    expect(button("Save")?.disabled).toBe(false);
    await type("Address", "https://other.example.com");
    expect(button("Save")?.disabled).toBe(true);
    await type("Token", "2|new");
    await submit();
    expect(called("servers_edit")).toEqual([{ id: "aaaaaaaaaa", draft: expect.objectContaining({ url: "https://other.example.com", token: "2|new" }) }]);
  });
});
