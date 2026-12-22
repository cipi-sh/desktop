import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import type { Account } from "../api";
import { resetProviders, useProviders } from "../store";
import { account, connector, field } from "../testing";
import AccountDialog from "./AccountDialog.vue";

const CUMULUS = connector({
  fields: [
    field({ name: "token", label: "API token", type: "password", required: true, secret: true }),
    field({ name: "region", label: "Region", type: "select", options: [{ value: "eu", label: "Europe" }], default: "eu" }),
    field({ name: "extra", label: "Second key", type: "password", secret: true }),
  ],
});
let wrapper: VueWrapper;
let replies: Record<string, unknown>;

async function open(edited: Account | null = null): Promise<void> {
  wrapper = mount(AccountDialog, { props: { open: true, connector: CUMULUS, account: edited }, attachTo: document.body });
  await flushPromises();
}
function input(label: string): HTMLInputElement {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label));
  return document.getElementById(found?.getAttribute("for") ?? "") as HTMLInputElement;
}
async function type(label: string, value: string): Promise<void> {
  input(label).value = value;
  input(label).dispatchEvent(new Event("input"));
  await flushPromises();
}
async function submit(): Promise<void> {
  document.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}
const drafts = (): unknown[] => invoke.mock.calls.filter(([cmd]) => cmd === "connectors_save").map(([, args]) => args.draft);

beforeEach(async () => {
  resetProviders();
  replies = {
    connectors_state: { bundled: true, php: "8.4", accounts: [] },
    connectors_catalog: [CUMULUS],
    connectors_save: account({ name: "Cumulus Cloud" }),
    connectors_values: { values: { region: "eu" }, stored: ["token", "extra"] },
  };
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string) => {
    const reply = replies[cmd];
    if (reply && typeof reply === "object" && "code" in reply) throw reply;
    return reply;
  });
  await useProviders().load();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

describe("connecting an account", () => {
  it("is drawn from the fields of the connector, and named after it", async () => {
    await open();
    expect(input("Name").value).toBe("Cumulus Cloud");
    expect(input("API token").type).toBe("password");
    expect(input("Region").value).toBe("eu");
    expect(document.body.textContent).toContain("Open the console, then API tokens.");
    await type("API token", " secret ");
    await submit();
    expect(drafts()).toEqual([{ id: null, connector: "cumulus", name: "Cumulus Cloud", values: { token: "secret", region: "eu", extra: "" } }]);
    expect(wrapper.emitted("saved")).toHaveLength(1);
    expect(useProviders().accounts.value).toHaveLength(1);
  });

  it("asks for what is missing before the provider is asked", async () => {
    await open();
    await submit();
    expect(document.body.textContent).toContain("Enter the API token");
    expect(document.activeElement).toBe(input("API token"));
    expect(drafts()).toEqual([]);
  });

  it("stays open with what was typed when the provider refuses it", async () => {
    replies.connectors_save = { code: "provider", message: "Invalid API Token" };
    await open();
    await type("API token", "wrong");
    await submit();
    expect(document.querySelector("[role=alert]")?.textContent).toContain("Invalid API Token");
    expect(input("API token").value).toBe("wrong");
    expect(wrapper.emitted("update:open")).toBeUndefined();
    expect(useProviders().accounts.value).toEqual([]);
  });

  it("gives a second account of a provider a name of its own", async () => {
    replies.connectors_state = { bundled: true, php: "8.4", accounts: [account({ name: "Cumulus Cloud" })] };
    await useProviders().load();
    await open();
    expect(input("Name").value).toBe("Cumulus Cloud 2");
  });
});

describe("editing an account", () => {
  it("keeps the secrets that are left empty, and never shows them", async () => {
    await open(account());
    expect([input("API token").value, input("API token").placeholder]).toEqual(["", "Stored"]);
    await submit();
    expect(drafts()).toEqual([{ id: "a1b2c3d4e5f60718", connector: "cumulus", name: "Acme", values: { token: "", region: "eu", extra: "" } }]);
  });

  it("can remove a stored one that is optional", async () => {
    await open(account());
    const remove = [...document.querySelectorAll("button")].filter((b) => b.textContent?.includes("Remove the stored one"));
    expect(remove).toHaveLength(1);
    remove[0]?.click();
    await flushPromises();
    expect(input("Second key").disabled).toBe(true);
    await submit();
    expect(drafts()).toMatchObject([{ values: { token: "", extra: null } }]);
  });
});
