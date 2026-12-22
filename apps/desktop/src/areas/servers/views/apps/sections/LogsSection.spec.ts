import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import LogsSection from "./LogsSection.vue";
import { openSection, type Bench } from "./parts/testing";

const ANSWERS: Record<string, unknown> = {
  laravel: { files: [{ path: "/home/shop/shared/storage/logs/laravel.log", total_pages: 3, lines: ["[2026-11-27 10:00:00] production.INFO: Order placed", "[2026-11-27 10:01:00] production.ERROR: Card refused"] }] },
  nginx: { files: [{ path: "/home/shop/logs/access.log", lines: ["GET / 200"] }, { path: "/home/shop/logs/error.log", lines: ["upstream timed out"] }] },
};
let bench: Bench;
const open = async (): Promise<void> => {
  bench = await openSection(LogsSection, invoke, { "GET /apps/shop/logs": ({ query }: { query: { type: string } }) => ({ data: ANSWERS[query.type] ?? { files: [] } }) });
};
const lines = (): string => document.querySelector(".terminal")?.textContent ?? "";
const last = (): Record<string, unknown> | null | undefined => bench.asked[bench.asked.length - 1].query;
afterEach(() => bench?.wrapper.unmount());

describe("the logs of an app", () => {
  it("start at the app's own log, and keep the lines that hold a word", async () => {
    await open();
    expect(lines()).toContain("Order placed");
    await bench.type("Filter these lines", "refused");
    await vi.waitFor(() => expect(lines()).not.toContain("Order placed"));
    expect(lines()).toContain("Card refused");
  });

  it("show another kind, one of its files, and older pages", async () => {
    await open();
    await bench.click("Older lines");
    expect(last()).toMatchObject({ type: "laravel", page: 2 });
    await bench.click("Nginx");
    expect(last()).toMatchObject({ type: "nginx", page: 1 });
    expect(lines()).toContain("GET / 200");
    await bench.type("File", "/home/shop/logs/error.log");
    await vi.waitFor(() => expect(lines()).not.toContain("GET / 200"));
    expect(lines()).toContain("upstream timed out");
  });

  it("ask for more lines", async () => {
    await open();
    await bench.type("How many lines", "1000");
    expect(last()).toMatchObject({ per_page: 1000 });
  });
});
