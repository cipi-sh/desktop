import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listServers: vi.fn(), readPasted: vi.fn(), chooseServer: vi.fn(), saveServer: vi.fn(), removeServer: vi.fn(), turnServer: vi.fn(), freeServer: vi.fn(),
  allowServer: vi.fn(), moveServer: vi.fn(), tryServer: vi.fn(), signIn: vi.fn(), stopSignIn: vi.fn(), signOut: vi.fn(), lookAround: vi.fn(), importServers: vi.fn(),
}));
vi.mock("./api", () => api);
const open = vi.hoisted(() => vi.fn());
vi.mock("@/ipc/client", () => ({ openInBrowser: open }));

import type { Server } from "./api";
import ServersPanel from "./ServersPanel.vue";

const server = (more: Partial<Server>): Server =>
  ({ id: "1", name: "tides", kind: "address", url: "https://t.dev/mcp", headers: [], on: true, from: "everywhere", file: null, fields: [], missing: [], written: null, allowed: true, hidden: false, ...more }) as Server;
const OFFER = { title: null, version: null, tools: [{ name: "search", about: "", looks: true }] };
let servers: Server[] = [];
let w: VueWrapper;
const show = async (props: Record<string, unknown> = {}) => {
  w = mount(ServersPanel, { props, attachTo: document.body });
  await flushPromises();
};
const el = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = async (id: string) => {
  el(id)?.click();
  await flushPromises();
};
const type = async (input: Element | null | undefined, text: string) => {
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) throw new Error("no field");
  input.value = text;
  input.dispatchEvent(new Event("input"));
  await flushPromises();
};

beforeEach(() => {
  servers = [];
  for (const f of Object.values(api)) f.mockReset();
  open.mockReset();
  api.listServers.mockImplementation(async () => ({ servers, trouble: null }));
  api.lookAround.mockResolvedValue({ others: [], project: [] });
  api.stopSignIn.mockResolvedValue(undefined);
});
afterEach(() => {
  w.unmount();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("the servers of a project", () => {
  it("come apart from those of every project, and the unseen ones first", async () => {
    servers = [server({}), server({ id: "file:a", name: "a", from: "file", file: ".mcp.json", allowed: false, written: "p" }), server({ id: "2", name: "b", from: "project" })];
    await show({ site: "crm" });
    expect([...document.querySelectorAll('[data-testid^="mcp-group-"]')].map((g) => g.getAttribute("data-testid"))).toEqual(["mcp-group-waiting", "mcp-group-own", "mcp-group-all"]);
  });

  it("does not turn on one from a file before a yes to what is written there", async () => {
    servers = [server({ id: "file:a", name: "a", from: "file", file: ".mcp.json", allowed: false, written: "print", on: false, fields: [{ name: "KEY", value: "", secret: true }], kind: "command", command: "node", args: ["a.js"], env: [] } as Partial<Server>)];
    await show({ site: "crm" });
    expect(el("mcp-a")?.querySelector('[role="switch"]')).toBeNull();
    el("mcp-a")?.querySelector<HTMLElement>("button[aria-expanded]")?.click();
    await flushPromises();
    const allow = el("mcp-allow") as HTMLButtonElement;
    expect(allow.disabled).toBe(true);
    await type(el("mcp-details")?.querySelector("input"), "s3cret");
    expect(allow.disabled).toBe(false);
    api.tryServer.mockResolvedValue(OFFER);
    allow.closest("form")?.dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(api.allowServer).toHaveBeenCalledWith("crm", "file:a", "print", { KEY: "s3cret" });
    expect(api.tryServer).toHaveBeenCalledWith("crm", "file:a");
  });

  it("turns off one of every project for this one only", async () => {
    servers = [server({})];
    await show({ site: "crm" });
    el("mcp-tides")?.querySelector<HTMLElement>('[role="switch"]')?.click();
    await flushPromises();
    expect(api.turnServer).toHaveBeenCalledWith("crm", "1", false);
  });
});

describe("adding a server", () => {
  const paste = async (text: string) => {
    vi.useFakeTimers();
    await click("mcp-add-open");
    await type(el("mcp-paste"), text);
    await vi.advanceTimersByTimeAsync(300);
    vi.useRealTimers();
    await flushPromises();
  };

  it("takes a command of one's own, for the project, and tries it", async () => {
    await show({ site: "crm" });
    api.readPasted.mockResolvedValue([{ name: "stock", kind: "command", command: "node", args: ["/my tools/stock.js"], env: [] }]);
    await paste("node '/my tools/stock.js'");
    expect(el("mcp-read")?.textContent).toContain("stock");
    await click("mcp-next");
    expect((el("mcp-line") as HTMLInputElement).value).toBe("node '/my tools/stock.js'");
    api.saveServer.mockImplementation(async () => (servers.push(server({ id: "9", name: "stock", from: "project", offer: OFFER })), "9"));
    api.tryServer.mockResolvedValue(OFFER);
    el("mcp-form")?.dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(api.saveServer).toHaveBeenCalledWith("crm", expect.objectContaining({ name: "stock", command: "node", args: ["/my tools/stock.js"], free: false }));
    expect(api.tryServer).toHaveBeenCalledWith("crm", "9");
    expect(el("mcp-outcome")?.textContent).toContain("It works, with 1 tool");
  });

  it("writes it in the file of the team when asked, and takes it back if that fails", async () => {
    await show({ site: "crm" });
    api.chooseServer.mockResolvedValue({ name: "s.py", servers: [{ name: "s", kind: "command", command: "python3", args: ["s.py"], env: [] }], bundle: null });
    await click("mcp-add-open");
    await click("mcp-file");
    document.querySelector<HTMLInputElement>('input[value="file"]')?.click();
    await flushPromises();
    api.saveServer.mockResolvedValue("9");
    api.moveServer.mockRejectedValue({ code: "invalid", message: ".mcp.json cannot be read" });
    api.removeServer.mockResolvedValue(undefined);
    el("mcp-form")?.dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(api.moveServer).toHaveBeenCalledWith("crm", "9", "file");
    expect(api.removeServer).toHaveBeenCalledWith("crm", "9");
    expect(document.body.textContent).toContain(".mcp.json cannot be read");
  });

  it("asks for the token of one that needs it, and sends it as a header", async () => {
    await show();
    await click("mcp-add-open");
    await click("mcp-known-github");
    expect((el("mcp-save") as HTMLButtonElement).disabled).toBe(true);
    await type(el("mcp-form")?.querySelector("input"), "github_pat_1");
    api.saveServer.mockResolvedValue("9");
    el("mcp-form")?.dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(api.saveServer.mock.calls[0]?.[1].headers[0]).toMatchObject({ name: "Authorization", value: "Bearer github_pat_1", secret: true });
  });

  it("signs in in the browser, then tries it", async () => {
    servers = [server({})];
    await show();
    api.tryServer.mockRejectedValueOnce({ code: "sign_in", message: "It wants you to sign in." }).mockResolvedValue(OFFER);
    el("mcp-tides")?.querySelector<HTMLElement>("button[aria-expanded]")?.click();
    await flushPromises();
    [...(el("mcp-details")?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Try it now")?.click();
    await flushPromises();
    let back: () => void = () => {};
    api.signIn.mockImplementation((_site, _id, onPage: (url: string) => void) => (onPage("https://t.dev/authorize"), new Promise<void>((done) => (back = done))));
    await click("mcp-sign");
    expect(open).toHaveBeenCalledWith("https://t.dev/authorize");
    expect(el("mcp-outcome")?.textContent).toContain("Finish in your browser");
    back();
    await flushPromises();
    expect(api.tryServer).toHaveBeenCalledTimes(2);
  });

  it("brings the chosen ones from the other programs", async () => {
    api.lookAround.mockResolvedValue({ others: [{ program: "Cursor", name: "linear", what: "https://mcp.linear.app/mcp", here: false }, { program: "Codex", name: "tides", what: "x", here: true }], project: [] });
    api.importServers.mockResolvedValue(1);
    await show({ site: "crm" });
    await click("mcp-add-open");
    const boxes = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes).toHaveLength(1);
    boxes[0]?.click();
    await flushPromises();
    await click("mcp-bring");
    expect(api.importServers).toHaveBeenCalledWith("crm", [{ program: "Cursor", name: "linear" }]);
  });
});
