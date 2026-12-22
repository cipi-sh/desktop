import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { answering, fill, openPage, page, press, server, toasts } from "../../../testing";
import ApiAccessTab from "./ApiAccessTab.vue";

let wrapper: VueWrapper;
beforeEach(() => {
  invoke.mockReset();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

async function open(list: object): Promise<ReturnType<typeof answering>> {
  const world = answering([server()], { "GET /ip-whitelist": list, "PUT /ip-whitelist": {}, "POST /ip-whitelist/allow-all": {} });
  invoke.mockImplementation(world.invoke);
  wrapper = await openPage(ApiAccessTab);
  return world;
}
const remove = async (address: string): Promise<void> => {
  document.querySelector<HTMLButtonElement>(`[aria-label="Remove ${address}"]`)?.click();
  await new Promise((done) => setTimeout(done));
};

describe("who may call the API", () => {
  it("says what the first address does, and asks the server to keep this app in", async () => {
    const world = await open({ allow_all: true, entries: ["*"], client_ip: "198.51.100.9" });
    await fill("Allowed addresses", "10.0.0.0/8");
    await press("Add");
    expect(page()).toContain("From now on only 10.0.0.0/8 and 198.51.100.9, which this app calls from, may.");
    expect(world.changes()).toEqual([]);
    await press("Restrict it");
    expect(world.asked.find((a) => a.method === "PUT")?.body).toEqual({ entries: ["10.0.0.0/8"], ensure_client_ip: true });
  });

  it("never takes out the address this app calls from", async () => {
    const world = await open({ allow_all: false, entries: ["10.0.0.0/8", "198.51.100.9"], client_ip: "198.51.100.9" });
    await remove("198.51.100.9");
    expect(world.changes()).toEqual([]);
    expect(toasts()).toEqual(["Remove the address: failed"]);
  });

  it("asks before the last address goes, since that opens the API to all", async () => {
    const world = await open({ allow_all: false, entries: ["10.0.0.0/8"], client_ip: "10.0.0.4" });
    await remove("10.0.0.0/8");
    expect(page()).toContain("Let any address call the API?");
    await press("Open it");
    expect(world.changes()).toEqual(["here POST /ip-whitelist/allow-all"]);
  });
});
