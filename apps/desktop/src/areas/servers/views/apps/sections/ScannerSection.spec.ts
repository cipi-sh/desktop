import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(), openPath: vi.fn() }));

import { openSection, type Bench } from "./parts/testing";
import { settingsOf, toSend, whenItScans, type Scanner } from "./scanner/read";
import ScannerSection from "./ScannerSection.vue";

const LIVE: Scanner = { enabled: true, profile: "deep", schedule: "weekly", at: "03:30", day: "mon", notify: "issues", min_severity: "low", errors: "on", last: { id: "r1", at: "2026-11-26T03:33:00Z", profile: "deep", grade: "D", score: 53 }, counts: { high: 1 }, by_status: { open: 2 } };
const issue = (code: string, title: string) => ({ code, title, status: "open", severity: "high", category: "headers", remedy: `Do ${code}`, first_seen: "2026-11-01T00:00:00Z", last_seen: "2026-11-26T00:00:00Z", seen: 2, note: "" });
let bench: Bench;
const open = async (live: Scanner = LIVE, zap = true): Promise<void> => {
  bench = await openSection(ScannerSection, invoke, {
    "GET /apps/shop/secscan": { data: live },
    "GET /apps/shop/secscan/issues": { data: { issues: [issue("SHOP-1", "Old framework"), issue("SHOP-3", "No policy")], by_status: { open: 2 } } },
    "GET /secscan/tools": { data: { engines: [{ id: "zap", installed: zap }] } },
  });
};
afterEach(() => bench?.wrapper.unmount());

describe("the scanner", () => {
  it("shows what to do about the chosen issue, and closes it with a note", async () => {
    await open();
    expect(bench.text()).toContain("Do SHOP-1");
    [...document.querySelectorAll<HTMLButtonElement>("ul[aria-label=Issues] button")][1].click();
    await vi.waitFor(() => expect(bench.text()).toContain("Do SHOP-3"));
    await bench.type("Note", " In the proxy ");
    await bench.click("Accept for now");
    expect(bench.changes()).toEqual([{ method: "PUT", path: "/apps/shop/secscan/issues/SHOP-3", body: { status: "ack", note: "In the proxy" } }]);
  });

  it("scans at the depth it is set to", async () => {
    await open();
    await bench.click("Scan now");
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/secscan/scan", body: { profile: "deep" } }]);
  });

  it("is turned on with the settings chosen", async () => {
    await open({ enabled: false });
    expect(bench.text()).not.toContain("Reports");
    await bench.type("How often", "daily");
    await bench.click("Turn the scanner on");
    expect(bench.changes()[0].body).toEqual({ profile: "standard", schedule: "daily", at: "03:30", notify: "issues", min_severity: "low", errors: "off" });
  });
});

describe("the settings of a scan", () => {
  it("send only what the schedule needs", () => {
    const all = settingsOf({ schedule: "off" });
    expect(toSend(all)).not.toHaveProperty("at");
    expect(toSend({ ...all, schedule: "monthly" })).not.toHaveProperty("day");
    expect(toSend({ ...all, schedule: "weekly" })).toMatchObject({ day: "mon", at: "03:30" });
  });
  it("say when it scans", () => {
    expect(whenItScans(LIVE)).toBe("Scans every Monday at 03:30");
    expect(whenItScans({ schedule: "off" })).toContain("only when you start it");
  });
});
