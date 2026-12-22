import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { answering, fill, openPage, page, server, submit, tick } from "../../testing";
import ChannelDialog from "./ChannelDialog.vue";

let wrapper: VueWrapper;
beforeEach(() => {
  invoke.mockReset();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

const CATEGORIES = [{ id: "deploy", label: "Deploy", triggers: 4 }];
async function open(channel: object | null, channels: object[] = []): Promise<ReturnType<typeof answering>> {
  const world = answering([server()], { "POST /notifications/channels": {}, "PUT /notifications/channels/ops": {} });
  invoke.mockImplementation(world.invoke);
  wrapper = await openPage(ChannelDialog, { channel, channels, categories: CATEGORIES });
  return world;
}

describe("a notification channel", () => {
  it("is not sent until what it needs is there, and says what", async () => {
    const world = await open(null);
    await submit();
    expect(page()).toContain("is needed");
    expect(world.changes()).toEqual([]);
  });

  it("keeps the secret it has when the field is left empty", async () => {
    const slack = { id: "ops", type: "slack", enabled: true, url: "https://hooks.slack.com/…" };
    const world = await open(slack, [slack]);
    await tick("On");
    await submit();
    expect(world.asked.find((a) => a.method === "PUT")).toMatchObject({ path: "/notifications/channels/ops", body: { enabled: false } });
    expect(world.asked.find((a) => a.method === "PUT")?.body).not.toHaveProperty("url");
  });

  it("asks nothing of the server when nothing was changed", async () => {
    const slack = { id: "ops", type: "slack", enabled: true };
    const world = await open(slack, [slack]);
    await submit();
    expect(world.changes()).toEqual([]);
    expect(wrapper.findComponent(ChannelDialog).emitted("close")).toHaveLength(1);
  });

  it("does not take the name of another one", async () => {
    const world = await open(null, [{ id: "ops", type: "slack" }]);
    await fill("Name", "ops");
    await submit();
    expect(page()).toContain("Another channel has this name");
    expect(world.changes()).toEqual([]);
  });
});
