import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
const info = vi.hoisted(() => vi.fn());
const shared = vi.hoisted(() => ({ router: null as unknown }));

vi.mock("@/ipc/client", async (original) => ({
  ...(await original<typeof import("@/ipc/client")>()),
  call,
  sitesAndParked: async () => ({ sites: [], parked: [], groups: { order: [], members: {} } }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info, success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/router", () => ({
  get router() {
    return shared.router;
  },
}));

import { forgetHandOver } from "../lib/handover";
import { forgetAll } from "../lib/kept";
import { reloadShelf } from "../lib/shelf";
import Nav from "../Nav.vue";
import { openTool } from "../open";
import HomeView from "./HomeView.vue";
import ToolView from "./ToolView.vue";

const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMDQyIiwibmFtZSI6IkFkYSJ9.c2lnbmVkLWJ5LW5vYm9keQ";
const mounted: VueWrapper[] = [];
let router: Router;

/** The Toolbox as the app shows it: the sidebar next to the page. */
async function open(path = "/toolbox"): Promise<VueWrapper> {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/toolbox", name: "toolbox", component: HomeView },
      { path: "/toolbox/:tool", name: "toolbox-tool", component: ToolView },
    ],
  });
  shared.router = router;
  await router.push(path);
  const w = mount({ components: { Nav }, template: "<Nav /><RouterView />" }, { global: { plugins: [router] }, attachTo: document.body });
  mounted.push(w);
  await flushPromises();
  return w;
}

const box = (w: VueWrapper) => w.get<HTMLTextAreaElement>('[data-testid="toolbox-box"]');
const shows = (w: VueWrapper, selector: string): Promise<void> => vi.waitFor(() => expect(w.find(selector).exists(), selector).toBe(true));

function clipboard(readText?: () => Promise<string>): void {
  Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockResolvedValue(undefined), readText }, configurable: true });
}

beforeEach(() => {
  localStorage.clear();
  reloadShelf();
  forgetAll();
  forgetHandOver();
  info.mockReset();
  call.mockReset().mockImplementation(async (cmd: string) => (cmd === "toolbox_listening" ? [] : null));
  clipboard(async () => "");
});
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

describe("the box of the home page", () => {
  it("has the focus, and reads a pasted token in its tool", async () => {
    const w = await open();
    expect(document.activeElement).toBe(box(w).element);
    await box(w).setValue(JWT);
    expect(w.get('[data-testid="looks-like"]').text()).toBe("Looks like a JWT");
    await box(w).trigger("keydown", { key: "Enter" });
    await flushPromises();
    await shows(w, '[data-testid="standing"]');
    expect(w.text()).toContain("Ada");
    // Neither in the address nor in what is stored.
    expect(router.currentRoute.value.fullPath).toBe("/toolbox/jwt");
    expect(JSON.stringify(localStorage)).not.toContain("eyJ");
  });

  it("searches the tools with words, and goes through them with the arrows", async () => {
    const w = await open();
    await box(w).setValue("hash");
    expect(w.findAll('[role="option"]').map((o) => o.attributes("data-testid"))).toEqual(["result-hash", "result-password"]);
    await box(w).trigger("keydown", { key: "ArrowDown" });
    expect(w.get('[aria-selected="true"]').attributes("data-testid")).toBe("result-password");
    await box(w).trigger("keydown", { key: "ArrowDown" });
    expect(w.get('[aria-selected="true"]').attributes("data-testid")).toBe("result-hash");
    await box(w).trigger("keydown", { key: "ArrowUp" });
    await box(w).trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/toolbox/password");
    await shows(w, "form");
    expect(w.findAll<HTMLInputElement>("main input").map((i) => i.element.value).join("")).not.toContain("hash");
  });

  it("is emptied by Esc, and offers what can be done with any text", async () => {
    const w = await open();
    await box(w).setValue("nothing is called like this");
    expect(w.get('[data-testid="looks-like"]').text()).toContain("No tool has this name");
    expect(w.find('[data-testid="result-text"]').exists()).toBe(true);
    await box(w).trigger("keydown", { key: "Escape" });
    expect(box(w).element.value).toBe("");
    expect(w.find('[data-testid="toolbox-results"]').exists()).toBe(false);
    expect(w.find('[data-testid="tool-json"]').exists()).toBe(true);
  });

  it("takes a paste made anywhere in the page", async () => {
    const w = await open();
    box(w).element.blur();
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => '{"a": 1}' } });
    document.body.dispatchEvent(event);
    await flushPromises();
    expect(box(w).element.value).toBe('{"a": 1}');
    expect(w.find('[data-testid="result-json"]').exists()).toBe(true);
  });
});

describe("the tools at hand", () => {
  it("are pinned from a card and from a page, and come first", async () => {
    const w = await open();
    expect(w.find('[data-testid="shelves"]').exists()).toBe(false);
    await w.get('main [data-testid="pin-cron"]').trigger("click");
    expect(w.get('[data-testid="shelf-pinned"]').text()).toContain("Cron");
    expect(w.findAll("nav a, aside a").filter((a) => a.attributes("href") === "/toolbox/cron")).toHaveLength(1);

    await router.push("/toolbox/json");
    await flushPromises();
    await w.get('[data-testid="pin-json"]').trigger("click");
    expect(w.get('[data-testid="pin-json"]').text()).toBe("Pinned");
    await router.push("/toolbox/text");
    await router.push("/toolbox");
    await flushPromises();
    expect(w.get('[data-testid="shelf-pinned"]').text()).toMatch(/Cron.*JSON and PHP/s);
    expect(w.get('[data-testid="shelf-recent"]').text()).toContain("Text");
    expect(w.get('[data-testid="shelf-recent"]').text()).not.toContain("JSON");
  });

  it("are found from the sidebar", async () => {
    const w = await open("/toolbox/json");
    await w.get('[data-testid="nav-filter"]').setValue("jwt");
    await w.get('[data-testid="nav-filter"]').trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/toolbox/jwt");
    expect(w.get<HTMLInputElement>('[data-testid="nav-filter"]').element.value).toBe("");
  });
});

describe("the page around a tool", () => {
  it("fills it with an example, and empties it", async () => {
    const w = await open("/toolbox/json");
    await shows(w, '[data-testid="tool-example"]');
    expect(w.get('[data-testid="tool-sends"]').text()).toBe("Nothing leaves this computer.");
    expect(w.get('[data-testid="tool-clear"]').attributes("disabled")).toBeDefined();
    await w.get('[data-testid="tool-example"]').trigger("click");
    expect(w.get<HTMLTextAreaElement>("main textarea").element.value).toContain("{");
    await w.get('[data-testid="tool-clear"]').trigger("click");
    expect(w.get<HTMLTextAreaElement>("main textarea").element.value).toBe("");
  });

  it("every example says something, and every Clear leaves the fields empty", async () => {
    const w = await open("/toolbox");
    for (const id of ["encode", "json", "curl", "time", "text", "compare", "hash", "qr", "cron", "regex", "jwt", "address"]) {
      await router.push(`/toolbox/${id}`);
      await shows(w, '[data-testid="tool-example"]');
      await w.get('[data-testid="tool-example"]').trigger("click");
      await flushPromises();
      const values = (): string[] => w.findAll<HTMLInputElement>("main textarea, main input:not([type=checkbox])").map((f) => f.element.value);
      expect(values().join(""), id).not.toBe("");
      expect(w.find("main [aria-invalid=true]").exists(), id).toBe(false);
      await w.get('[data-testid="tool-clear"]').trigger("click");
      await flushPromises();
      expect(values().join(""), id).toBe("");
    }
  });

  it("takes the clipboard, or says how to paste when it may not read it", async () => {
    clipboard(async () => "%7B%22a%22%3A1%7D");
    const w = await open("/toolbox/encode");
    await shows(w, '[data-testid="tool-paste"]');
    await w.get('[data-testid="tool-paste"]').trigger("click");
    await flushPromises();
    expect(w.text()).toContain('{"a":1}');
    clipboard(async () => {
      throw new DOMException("no", "NotAllowedError");
    });
    await w.get('[data-testid="tool-paste"]').trigger("click");
    await flushPromises();
    expect(info.mock.calls[0]?.[0]).toBe("Paste it with the keyboard");
    expect(document.activeElement?.tagName).toBe("TEXTAREA");
  });

  it("goes home when there is no such tool", async () => {
    await open("/toolbox/nothing");
    expect(router.currentRoute.value.path).toBe("/toolbox");
  });
});

describe("opening a tool from elsewhere", () => {
  it("checks an address and a folder at once, and keeps them out of the URL", async () => {
    const w = await open();
    await openTool("site", "https://shop.test/?token=abc");
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith("toolbox_request", expect.objectContaining({ ask: expect.objectContaining({ url: "https://shop.test/?token=abc" }) })));
    expect(router.currentRoute.value.fullPath).toBe("/toolbox/site");
    await openTool("project", "/srv/shop/.env");
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith("toolbox_project", { path: "/srv/shop" }));
    // Also when the tool is open already.
    await openTool("project", "/srv/blog");
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith("toolbox_project", { path: "/srv/blog" }));
    await openTool("gone", "x");
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/toolbox");
    expect(w.find('[data-testid="toolbox-box"]').exists()).toBe(true);
  });

  it("gives the text to one tool, once", async () => {
    const w = await open();
    await openTool("text", "only once");
    await shows(w, "main textarea");
    expect(w.get<HTMLTextAreaElement>("main textarea").element.value).toBe("only once");
    forgetAll();
    await router.push("/toolbox/hash");
    await shows(w, "main textarea");
    expect(w.get<HTMLTextAreaElement>("main textarea").element.value).toBe("");
  });
});
