import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import type { Listing } from "../api";
import { row } from "../testing";
import { forgetListings } from "./listings";
import { useListing, type List, type Target } from "./useListing";

const listing = (...names: string[]): Listing => ({ kind: "table", rows: names.map((name) => row(name, { name })) });
const target = ref<Target | null>(null);
const to = (section: string): Target => ({ account: "a1", section, context: {} });
let list: List;
let wrapper: VueWrapper;

function start(): void {
  wrapper = mount(defineComponent({ setup: () => ((list = useListing(target)), () => null) }));
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  invoke.mockReset();
  target.value = to("servers");
});
afterEach(() => {
  wrapper.unmount();
  forgetListings("a1");
  vi.useRealTimers();
});

describe("the list of a section", () => {
  it("is read once, and at once again within two minutes", async () => {
    invoke.mockResolvedValue(listing("web-01"));
    start();
    expect(list.busy.value).toBe(true);
    await flushPromises();
    expect(list.listing.value).toEqual(listing("web-01"));
    target.value = to("keys");
    await flushPromises();
    target.value = to("servers");
    await flushPromises();
    expect(list.listing.value).toEqual(listing("web-01"));
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("shows what it had while an older one is read again", async () => {
    invoke.mockResolvedValueOnce(listing("web-01"));
    start();
    await flushPromises();
    target.value = null;
    await flushPromises();
    vi.advanceTimersByTime(121_000);
    let answer = (_: Listing): void => {};
    invoke.mockReturnValueOnce(new Promise<Listing>((resolve) => (answer = resolve)));
    target.value = to("servers");
    await flushPromises();
    expect([list.listing.value, list.busy.value]).toEqual([listing("web-01"), true]);
    answer(listing("web-02"));
    await flushPromises();
    expect([list.listing.value, list.busy.value]).toEqual([listing("web-02"), false]);
  });

  it("drops the answer about a page that was left", async () => {
    let late = (_: Listing): void => {};
    invoke.mockReturnValueOnce(new Promise<Listing>((resolve) => (late = resolve))).mockResolvedValueOnce(listing("alex@laptop"));
    start();
    target.value = to("keys");
    await flushPromises();
    late(listing("web-01"));
    await flushPromises();
    expect(list.listing.value).toEqual(listing("alex@laptop"));
  });

  it("keeps the rows when reading again fails", async () => {
    invoke.mockResolvedValueOnce(listing("web-01")).mockRejectedValueOnce({ code: "provider", message: "Too many requests" });
    start();
    await flushPromises();
    await list.refresh();
    expect(list.listing.value).toEqual(listing("web-01"));
    expect(list.problem.value).toEqual({ code: "provider", message: "Too many requests" });
  });

  it("looks twice after a change, as machines take a moment", async () => {
    invoke.mockResolvedValue(listing("web-01"));
    start();
    await flushPromises();
    await list.changed();
    expect(invoke).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(invoke).toHaveBeenCalledTimes(3);
  });
});
