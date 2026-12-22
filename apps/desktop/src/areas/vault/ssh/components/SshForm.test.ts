import { mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";

import type { SshData } from "@/areas/vault/api";
import { IpcError } from "@/ipc/client";

import { sshCancel, sshTest, type SshEvent } from "../api";
import { emptySshData } from "../lib";
import SshForm from "./SshForm.vue";

const { vault } = await vi.hoisted(async () => {
  const { ref: make } = await import("vue");
  const item = (id: string, name: string, jump_id: string | null = null) => ({
    id,
    name,
    host: `${name}.example.com`,
    port: 22,
    username: "cipi",
    jump_id,
  });
  const connections = make([item("gate", "gate"), item("web", "web", "gate"), item("db", "db", "web")]);
  return {
    vault: {
      connections,
      keys: make([{ id: "k1", name: "Laptop", algorithm: "ssh-ed25519" }]),
      book: make({ local_user: "dev" }),
      connection: (id: string | null) => connections.value.find((c) => c.id === id),
    },
  };
});

vi.mock("../useSsh", () => ({ useSsh: () => vault }));
vi.mock("../api", () => ({
  sshTest: vi.fn(async () => {}),
  sshWaysIn: vi.fn(async () => ({ agent: [], files: [] })),
  sshCancel: vi.fn(async () => {}),
  sshAnswer: vi.fn(async () => {}),
  sshTrustHost: vi.fn(async () => {}),
}));

let form: VueWrapper;
let data = ref<SshData>(emptySshData());

/** The form with somebody on the other side who keeps what it says. */
function open(start: Partial<SshData> = {}, props: Record<string, unknown> = {}): void {
  data = ref({ ...emptySshData(), ...start });
  const Holder = defineComponent(
    () => () => h(SshForm, { ...props, modelValue: data.value, "onUpdate:modelValue": (v: SshData) => (data.value = v) }),
  );
  form = mount(Holder, {
    attachTo: document.body,
    global: { stubs: { GenerateKeyDialog: true, ImportKeyDialog: true } },
  });
}
const field = (label: string) => {
  const found = form.findAll("label").find((l) => l.text().startsWith(label));
  const id = found?.attributes("for");
  return id ? form.get(`[id="${id}"]`) : found!.get("input");
};
const button = (text: string) => form.findAll("button").find((b) => b.text().trim() === text)!;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await nextTick();
};

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  form.unmount();
  document.body.innerHTML = "";
});

describe("SshForm", () => {
  it("says every change and nothing else", async () => {
    open({ directory: "/srv" });
    await field("Host").setValue("web.example.com");
    await field("User").setValue("deploy");
    await field("Port").setValue("2x222");
    expect(data.value).toEqual({
      ...emptySshData(),
      directory: "/srv",
      host: "web.example.com",
      username: "deploy",
      port: 2222,
    });
  });

  it("spreads a pasted command over the fields", async () => {
    open();
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => "ssh -p 2222 deploy@web.example.com" } });
    field("Host").element.dispatchEvent(event);
    await nextTick();
    expect(event.defaultPrevented).toBe(true);
    expect(data.value).toMatchObject({ host: "web.example.com", port: 2222, username: "deploy" });
    expect((field("Port").element as HTMLInputElement).value).toBe("2222");
  });

  it("points out what is missing only once it matters", async () => {
    open();
    expect(form.find("[data-testid='ssh-address-problem']").exists()).toBe(false);
    await field("Host").trigger("blur");
    expect(form.get("[data-testid='ssh-address-problem']").text()).toContain("Enter the host");
    form.unmount();
    open({ host: "web", auth: { method: "key", key_id: "" } }, { strict: true });
    expect(form.text()).toContain("Choose a key, or make one.");
  });

  it("keeps what was typed for another way of signing in", async () => {
    open({ host: "web" });
    await button("Password").trigger("click");
    await form.get("input[aria-label='Password']").setValue("s3cret");
    await button("Key in the vault").trigger("click");
    expect(data.value.auth).toEqual({ method: "key", key_id: "" });
    await button("Password").trigger("click");
    expect(data.value.auth).toEqual({ method: "password", password: "s3cret" });
    expect(form.get("input[aria-label='Password']").attributes("type")).toBe("password");
  });

  it("does not offer a way that comes back to the same server", async () => {
    open({ host: "web" }, { itemId: "web" });
    await form.get("[aria-label='Go through']").trigger("click");
    await vi.waitFor(() => expect(document.querySelectorAll("[role='option']").length).toBeGreaterThan(0));
    const offered = [...document.querySelectorAll("[role='option']")].map((o) => o.textContent ?? "");
    expect(offered).toHaveLength(1);
    expect(offered[0]).toContain("gate.example.com");
  });

  it("tests what is in the form, unsaved, and shows how far it got", async () => {
    vi.mocked(sshTest).mockImplementationOnce(async (_source, _id, say) => {
      const event: SshEvent = { event: "stage", stage: "reaching", host: "web", port: 22, via: null };
      say(event);
      throw new IpcError("web refuses connections on port 22.", "refused");
    });
    open({ host: "web" });
    await button("Test connection").trigger("click");
    await settle();
    expect(vi.mocked(sshTest).mock.lastCall![0]).toEqual({ kind: "draft", data: data.value });
    expect(form.text()).toContain("web refuses connections on port 22.");
    await field("Host").setValue("web2");
    expect(form.text()).not.toContain("refuses connections");
    expect(button("Test connection")).toBeTruthy();
  });

  it("drops a test overtaken by an edit", async () => {
    let stop: (e: IpcError) => void = () => {};
    vi.mocked(sshTest).mockReturnValueOnce(new Promise((_resolve, reject) => (stop = reject)));
    open({ host: "web" });
    await button("Test connection").trigger("click");
    await settle();
    expect(button("Stop")).toBeTruthy();
    await field("Host").setValue("web2");
    expect(sshCancel).toHaveBeenCalledTimes(1);
    stop(new IpcError("Cancelled", "cancelled"));
    await settle();
    expect(button("Test connection")).toBeTruthy();
    expect(form.text()).not.toContain("Cancelled");
  });

  it("cannot test half a connection", () => {
    open();
    expect(button("Test connection").attributes("disabled")).toBeDefined();
  });
});
