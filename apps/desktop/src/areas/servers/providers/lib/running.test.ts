import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { useToast } from "@/composables/useToast";

import type { Outcome } from "../api";
import { account } from "../testing";
import { useResults } from "./running";

const results = useResults();
const { toasts, dismiss } = useToast();
const at = account();
const open = vi.fn();
const outcome = (more: Partial<Outcome>): Outcome => ({ message: null, title: null, data: null, poll: null, ...more });
const DATA = { title: "", lines: null, text: "Fix the cookie." };
const titles = (): string[] => toasts.value.map((t) => t.title);

beforeEach(() => {
  vi.useFakeTimers();
  invoke.mockReset();
  open.mockReset();
  results.close();
  for (const toast of [...toasts.value]) dismiss(toast.id);
});
afterEach(() => vi.useRealTimers());

describe("what an action answered", () => {
  it("is a notice when there is nothing to read", () => {
    results.present(at, "Reboot", outcome({}), open);
    results.present(at, "Purge", outcome({ message: "The cache is purged" }), open);
    expect(titles()).toEqual(["Reboot: done", "The cache is purged"]);
    expect(results.shown.value).toBeNull();
  });

  it("stays on screen when there is", () => {
    results.present(at, "Reset", outcome({ title: "Root password", data: DATA }), open);
    expect(results.shown.value).toMatchObject({ title: "Root password", data: DATA, waiting: false });
    expect(titles()).toEqual([]);
  });
});

describe("work that goes on at the provider", () => {
  it("is asked about until it ends, and shown where it was waited for", async () => {
    invoke.mockResolvedValueOnce(outcome({ poll: "two" })).mockResolvedValueOnce(outcome({ data: DATA }));
    const before = results.finished.value;
    results.present(at, "Prompt", outcome({ poll: "one" }), open);
    expect(results.shown.value?.waiting).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(results.shown.value?.waiting).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(results.shown.value).toMatchObject({ waiting: false, data: DATA });
    expect(invoke.mock.calls.map(([, args]) => args.ask.token)).toEqual(["one", "two"]);
    expect(results.finished.value).toBe(before + 1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("can be left, and then a notice brings it back", async () => {
    invoke.mockResolvedValue(outcome({ message: "The prompt is ready", data: DATA }));
    results.present(at, "Prompt", outcome({ poll: "one" }), open);
    results.close();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(results.shown.value).toBeNull();
    expect(titles()).toEqual(["The prompt is ready"]);
    toasts.value[0]?.action?.run();
    expect(open).toHaveBeenCalledWith(at);
    expect(results.shown.value?.data).toEqual(DATA);
  });

  it("says when it could not ask, and asks again when told to", async () => {
    invoke.mockRejectedValueOnce({ code: "provider", message: "Cumulus does not answer." }).mockResolvedValueOnce(outcome({ data: DATA }));
    results.present(at, "Prompt", outcome({ poll: "one" }), open);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(results.shown.value).toMatchObject({ waiting: false, problem: "Cumulus does not answer." });
    results.again(open);
    expect(results.shown.value).toMatchObject({ waiting: true, problem: null });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(results.shown.value?.data).toEqual(DATA);
  });

  it("gives up asking after a long while", async () => {
    invoke.mockResolvedValue(outcome({ poll: "same" }));
    results.present(at, "Prompt", outcome({ poll: "one" }), open);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(invoke).toHaveBeenCalledTimes(120);
    expect(results.shown.value?.problem).toContain("longer than expected");
  });
});
