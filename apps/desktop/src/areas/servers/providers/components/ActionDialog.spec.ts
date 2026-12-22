import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import type { Action, Place } from "../api";
import { action, field } from "../testing";
import ActionDialog from "./ActionDialog.vue";

const RECORD = action({
  key: "edit",
  label: "Edit",
  fields: [
    field({ name: "content", label: "Value", type: "suggest", required: true, dynamic_options: true }),
    field({ name: "zone", label: "Zone", type: "select", required: true, dynamic_options: true }),
    field({ name: "proxied", label: "Proxied", type: "checkbox" }),
  ],
});
const place: Place = { section: "records", action: "edit", toolbar: false, row: "{}", context: {} };
const run = vi.fn<(input: Record<string, unknown>) => Promise<string | null>>();
let wrapper: VueWrapper;
let options: Record<string, unknown>;

async function open(shown: Action = RECORD, typeName: string | null = null): Promise<void> {
  wrapper = mount(ActionDialog, { props: { account: "a1", place, action: shown, about: "A example.com", typeName, run }, attachTo: document.body });
  await flushPromises();
}
function input(label: string): HTMLInputElement {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim().startsWith(label));
  return document.getElementById(found?.getAttribute("for") ?? "") as HTMLInputElement;
}
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
async function type(label: string, value: string): Promise<void> {
  input(label).value = value;
  input(label).dispatchEvent(new Event("input"));
  await flushPromises();
}
async function submit(): Promise<void> {
  document.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}

beforeEach(() => {
  options = { content: [{ value: "web-01", label: "web-01" }, { value: "web-02", label: "web-02" }], zone: [{ value: "z1", label: "example.com" }] };
  run.mockReset();
  run.mockResolvedValue(null);
  invoke.mockReset();
  invoke.mockImplementation(async (_: string, { ask }: { ask: { method: string; field: string } }) => {
    if (ask.method === "defaults") return { content: "203.0.113.10", zone: "z1", proxied: true };
    const reply = options[ask.field];
    if (reply && typeof reply === "object" && "code" in reply) throw reply;
    return reply;
  });
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

describe("the form of an action", () => {
  it("starts with the values of the row, and closes when it is done", async () => {
    await open();
    expect(document.body.textContent).toContain("Edit: A example.com");
    expect([input("Value").value, input("Zone").value]).toEqual(["203.0.113.10", "z1"]);
    await submit();
    expect(run).toHaveBeenCalledWith({ content: "203.0.113.10", zone: "z1", proxied: true });
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("takes a server by its name", async () => {
    await open();
    button("web-02")?.click();
    await flushPromises();
    await submit();
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ content: "web-02" }));
  });

  it("lets a value be typed when its choices cannot be read, and asks again", async () => {
    options.zone = { code: "provider", message: "The token may not list zones." };
    await open();
    expect(document.body.textContent).toContain("The token may not list zones.");
    expect(input("Zone").tagName).toBe("INPUT");
    options.zone = [{ value: "z1", label: "example.com" }];
    button("ask again")?.click();
    await flushPromises();
    expect(input("Zone").tagName).toBe("SELECT");
  });

  it("stays with what was typed when the provider says no", async () => {
    run.mockResolvedValue("Content for A record must be a valid IPv4 address.");
    await open();
    await type("Value", "nonsense");
    await submit();
    expect(document.querySelector("[role=alert]")?.textContent).toContain("must be a valid IPv4");
    expect(input("Value").value).toBe("nonsense");
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("wants the name first when nothing brings it back", async () => {
    await open(action({ key: "delete", label: "Delete", danger: true, confirm: "Its disk goes too.", fields: [field({ name: "snapshot", label: "Final snapshot" })] }), "web-01");
    expect(document.body.textContent).toContain("Its disk goes too.");
    expect(button("Delete")?.disabled).toBe(true);
    await submit();
    expect(run).not.toHaveBeenCalled();
    await type("Type web-01", "web-01");
    expect(button("Delete")?.disabled).toBe(false);
    await submit();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
