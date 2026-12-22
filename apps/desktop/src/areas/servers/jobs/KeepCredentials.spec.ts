import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const vault = vi.hoisted(() => ({ state: "open", reason: "password", saved: [] as { data: { kind: string } }[] }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock("@/areas/vault/api", async (original) => ({
  ...(await original<object>()),
  vaultStatus: async () => (vault.state === "open" ? { state: "open" } : { state: "locked", reason: vault.reason }),
  vaultContents: async () => ({ projects: [], items: [] }),
  vaultSaveItem: async (draft: { data: { kind: string } }) => `i${vault.saved.push(draft)}`,
  vaultUnlock: async (password: string) => {
    if (password !== "right") throw { code: "wrong_password", message: "That is not the master password." };
    vault.state = "open";
  },
}));
vi.mock("vue-router", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push }) }));
const push = vi.hoisted(() => vi.fn());
const openSsh = vi.hoisted(() => vi.fn());
vi.mock("@/areas/vault/ssh/open", () => ({ openSsh }));

import { server } from "../testing";
import KeepCredentials from "./KeepCredentials.vue";

const result = { app: "shop", ssh: { user: "shop", password: "pw" } };
const show = () => mount(KeepCredentials, { props: { server: server(), result }, attachTo: document.body });
const button = (view: ReturnType<typeof show>, text: string) => view.findAll("button").find((b) => b.text() === text)!;

beforeEach(() => {
  Object.assign(vault, { state: "open", reason: "password", saved: [] });
  vi.clearAllMocks();
});

describe("KeepCredentials", () => {
  it("saves with a click, then opens a terminal", async () => {
    const view = show();
    await button(view, "Save to the vault").trigger("click");
    await flushPromises();
    expect(vault.saved.map((s) => s.data.kind)).toEqual(["ssh"]);
    await button(view, "Open terminal").trigger("click");
    await flushPromises();
    expect(view.emitted("leave")).toHaveLength(1);
    expect(openSsh).toHaveBeenCalledWith({ itemId: "i1" });
    expect(view.text()).not.toContain("Browse the database");
  });

  it("unlocks a locked vault without leaving, and says when the password is wrong", async () => {
    vault.state = "locked";
    const view = show();
    await button(view, "Save to the vault").trigger("click");
    await flushPromises();
    expect(document.activeElement?.id).toBe("keep-password");
    await view.get("input").setValue("wrong");
    await view.get("form").trigger("submit");
    await flushPromises();
    expect(view.get("[role=alert]").text()).toBe("That is not the master password.");
    expect(vault.saved).toHaveLength(0);
    await view.get("input").setValue("right");
    await view.get("form").trigger("submit");
    await flushPromises();
    expect(vault.saved).toHaveLength(1);
    expect(view.text()).toContain("In the vault");
  });

  it("leads to the vault when a password would not open it", async () => {
    Object.assign(vault, { state: "locked", reason: "damaged" });
    const view = show();
    await button(view, "Save to the vault").trigger("click");
    await flushPromises();
    await button(view, "See why").trigger("click");
    expect(push).toHaveBeenCalledWith("/vault");
  });

  it("shows nothing when there is nothing to keep", () => {
    expect(mount(KeepCredentials, { props: { server: server(), result: { app: "shop" } } }).html()).toBe("<!--v-if-->");
  });
});
