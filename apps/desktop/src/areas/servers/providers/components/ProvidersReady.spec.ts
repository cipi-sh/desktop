import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

const php = vi.hoisted(() => ({ availablePhp: vi.fn(), installPhpWithProgress: vi.fn() }));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@/ipc/client", async (original) => ({ ...(await original<object>()), ...php }));

import { resetProviders } from "../store";
import { account, connector } from "../testing";
import ProvidersReady from "./ProvidersReady.vue";

let wrapper: VueWrapper;
let replies: Record<string, unknown>;
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:any(.*)*", component: { template: "<div />" } }] });

async function open(): Promise<void> {
  wrapper = mount(ProvidersReady, { slots: { default: "<p>The page</p>" }, global: { plugins: [router] } });
  await flushPromises();
}
const press = async (text: string): Promise<void> => {
  await wrapper.findAll("button").find((b) => b.text().includes(text))?.trigger("click");
  await flushPromises();
};

beforeEach(() => {
  resetProviders();
  replies = { connectors_state: { bundled: true, php: "8.4", accounts: [account()] }, connectors_catalog: [connector()] };
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string) => {
    const reply = replies[cmd];
    if (reply && typeof reply === "object" && "code" in reply) throw reply;
    return reply;
  });
  php.availablePhp.mockReset().mockResolvedValue({ available: ["8.2", "8.4"], installed: [] });
  php.installPhpWithProgress.mockReset();
});
afterEach(() => wrapper.unmount());

describe("what the providers need", () => {
  it("shows the page when the connectors and PHP are there", async () => {
    await open();
    expect(wrapper.text()).toBe("The page");
  });

  it("says that a build has no connectors, and that the accounts are safe", async () => {
    replies.connectors_state = { bundled: false, php: "8.4", accounts: [account()] };
    await open();
    expect(wrapper.text()).toContain("This build has no connectors");
    expect(wrapper.text()).toContain("Your 1 account");
    expect(invoke).not.toHaveBeenCalledWith("connectors_catalog", undefined);
  });

  it("installs the newest PHP, says how far it is, then opens the page", async () => {
    replies.connectors_state = { bundled: true, php: null, accounts: [] };
    let finish = (): void => {};
    php.installPhpWithProgress.mockImplementation((_: string, onLines: (lines: string[]) => void) => {
      onLines(["Reading", "Downloading php-8.4"]);
      return new Promise<void>((resolve) => (finish = resolve));
    });
    await open();
    await press("Install PHP 8.4");
    expect(php.installPhpWithProgress).toHaveBeenCalledWith("8.4", expect.any(Function));
    expect(wrapper.text()).toContain("Downloading php-8.4");
    replies.connectors_state = { bundled: true, php: "8.4", accounts: [] };
    finish();
    await flushPromises();
    expect(wrapper.text()).toBe("The page");
  });

  it("says why an installation failed, and offers it again", async () => {
    replies.connectors_state = { bundled: true, php: null, accounts: [] };
    php.installPhpWithProgress.mockRejectedValue(new Error("No space left on the disk."));
    await open();
    await press("Install PHP 8.4");
    expect(wrapper.text()).toContain("No space left on the disk.");
    expect(wrapper.text()).toContain("Install PHP 8.4");
  });

  it("asks again when the connectors did not answer", async () => {
    replies.connectors_catalog = { code: "stopped", message: "PHP stopped while it was starting." };
    await open();
    expect(wrapper.text()).toContain("PHP stopped while it was starting.");
    replies.connectors_catalog = [connector()];
    await press("Try again");
    expect(wrapper.text()).toBe("The page");
  });
});
