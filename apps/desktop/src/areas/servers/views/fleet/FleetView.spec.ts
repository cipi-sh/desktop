import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { answering, HERE, openPage, page, press, server, THERE } from "../../testing";
import { resetFleet } from "../../useFleet";
import FleetView from "./FleetView.vue";

let wrapper: VueWrapper;
beforeEach(() => {
  invoke.mockReset();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

const status = (more: object = {}): object => ({ system: { cipi: "6.1.0" }, resources: { cpu: { usage_percent: 10 }, memory: { usage_percent: 50 }, disk: { usage_percent: 40 } }, apps: 3, services: { nginx: "running" }, ...more });
const names = (): string[] => [...document.querySelectorAll("a")].map((a) => a.textContent?.trim() ?? "").filter((t) => /^(web|staging|paused)/.test(t));

async function open(servers = [server(), server({ id: THERE, name: "staging" }), server({ id: "cccccccccc", name: "paused", paused: true })]): Promise<ReturnType<typeof answering>> {
  resetFleet();
  const world = answering(servers, {
    "GET /status": ({ server: id }: { server: string }) => (id === HERE ? status() : { code: "unreachable", message: "staging does not answer.", errors: {} }),
    "GET /monitor": { checks: [] },
    "GET /health": [],
  });
  invoke.mockImplementation(world.invoke);
  wrapper = await openPage(FleetView, {}, "/servers");
  return world;
}

describe("the fleet", () => {
  it("puts what does not answer first and leaves a paused server alone", async () => {
    const world = await open();
    expect(names()).toEqual(["staging", "web-01", "paused"]);
    expect(page()).toContain("staging does not answer.");
    expect(page()).toContain("1 server not answering");
    expect(new Set(world.asked.map((a) => a.server))).toEqual(new Set([HERE, THERE]));
    await press("My order");
    expect(names()).toEqual(["web-01", "staging", "paused"]);
    await press("Problems first");
  });

  it("explains Cipi when there is no server yet", async () => {
    await open([]);
    expect(page()).toContain("Bring your servers here");
    expect(page()).toContain("Read about Cipi");
  });

  it("asks again every half a minute, never with the window hidden, and stops with the page", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const world = await open([server()]);
      const asked = (): number => world.asked.filter((a) => a.path === "/status").length;
      expect(asked()).toBe(1);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(asked()).toBe(2);
      const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      await vi.advanceTimersByTimeAsync(120_000);
      expect(asked()).toBe(2);
      hidden.mockRestore();
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
      expect(asked()).toBe(3);
      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(asked()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
