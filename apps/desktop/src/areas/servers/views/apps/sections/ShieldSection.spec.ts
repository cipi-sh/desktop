import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { openSection, type Bench } from "./parts/testing";
import { addressProblem, changedParts, rateProblems, rulesOf, rulesProblem, toSend, type Shield } from "./shield/rules";
import ShieldSection from "./ShieldSection.vue";

const SHIELD: Shield = {
  active: true,
  rate: [{ path: "/login", rate: "10r/m", method: "POST", burst: 5 }],
  ip: [{ type: "allow", path: "/admin/*", ips: ["203.0.113.0/24"], except: [] }],
  block: ["/.env"],
  bots: { lists: ["ai"], custom: [] },
  bot_lists: ["ai", "seo"],
  limits: { rate: 2 },
  waf: { installed: true, running: true, mode: "detect", paranoia: 1, threshold: 5, preset: "", exclusions: [], skip: [], last_24h: { blocked: 0, would_block: 3, flagged: 1 } },
};
const EVENTS = { events: [{ time: "2026-11-27T10:00:00Z", action: "would-block", ip: "192.0.2.9", method: "POST", uri: "/pages?x=1", score: 5, rules: [{ id: 949110, msg: "Too high" }, { id: 942100, msg: "SQL injection" }] }] };
let bench: Bench;
const open = async (at = "", shield: Shield = SHIELD): Promise<void> => {
  const answers = { "GET /apps/shop/shield": { data: shield }, "GET /apps/shop/waf/events": { data: EVENTS }, "GET /apps/shop/waf/top": { data: { total: 0 } }, "PUT /apps/shop/shield": { data: {} }, "POST /apps/shop/shield/harden": {} };
  bench = await openSection(ShieldSection, invoke, answers, { at: `/servers/aaaaaaaaaa/apps/shop/shield${at}` });
};
afterEach(() => bench?.wrapper.unmount());

describe("Shield", () => {
  it("adds a rate limit to the draft and sends only the part that changed", async () => {
    await open();
    expect(bench.text()).not.toContain("Not applied yet");
    await bench.click("Add limit");
    expect(bench.text()).toContain("A rate limit is not complete");
    expect(bench.button("Apply").disabled).toBe(true);
    expect(bench.button("Add limit").disabled).toBe(true);
    await bench.type("Path", "/checkout", 1);
    await bench.type("Requests", "20", 1);
    await bench.click("Apply");
    expect(bench.changes()).toEqual([
      { method: "PUT", path: "/apps/shop/shield", body: { rules: { rate: [SHIELD.rate?.[0], { path: "/checkout", rate: "20r/m", method: "POST", burst: 5 }] } } },
    ]);
  });

  it("discards a draft", async () => {
    await open();
    await bench.type("SEO crawlers", "");
    expect(bench.text()).toContain("Not applied yet: bots");
    await bench.click("Discard");
    expect(bench.field("SEO crawlers").checked).toBe(false);
    expect(bench.changes()).toEqual([]);
  });

  it("takes an address sent from the traffic into the draft, once", async () => {
    await open("?deny=192.0.2.9");
    expect(bench.text()).toContain("Not applied yet: addresses");
    expect(bench.router.currentRoute.value.query.deny).toBeUndefined();
    await bench.click("Apply");
    expect(bench.changes()[0].body).toEqual({ rules: { ip: [...(SHIELD.ip ?? []), { type: "deny", path: "/*", ips: ["192.0.2.9"] }] } });
  });

  it("turns the rule that caused an event off for its path", async () => {
    await open("?tab=events");
    await bench.click("Not an attack");
    expect(bench.text()).toContain("Rule off here");
    await bench.click("Apply");
    expect(bench.changes()[0].body).toMatchObject({ rules: { waf: { mode: "detect", exclusions: [{ rule: 942100, path: "/pages" }] } } });
  });

  it("offers a start to an app with nothing", async () => {
    await open("", { active: false, waf: { installed: false, mode: "off" } });
    await bench.click("Protect this app");
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/shield/harden", body: null }]);
  });
});

describe("the rules", () => {
  it("tell addresses and networks from anything else", () => {
    for (const good of ["203.0.113.7", "10.0.0.0/8", "2a0b:f4c2::17", "2a0b::/32"]) expect(addressProblem(good)).toBeNull();
    for (const bad of ["300.1.1.1", "10.0.0.0/33", "example.com", "10.0.0.0/8/8", ""]) expect(addressProblem(bad)).not.toBeNull();
  });
  it("refuse a second limit for a path, and numbers out of reach", () => {
    const one = { path: "/a", rate: "0r/m", method: "GET", burst: -1 };
    expect(rateProblems(one, [one, { ...one }])).toEqual({ path: expect.any(String), count: expect.any(String), burst: expect.any(String) });
    expect(rateProblems({ ...one, rate: "5r/s", burst: 0 }, [])).toEqual({});
  });
  it("name what differs and clean what is sent", () => {
    const before = rulesOf(SHIELD);
    const after = rulesOf({ ...SHIELD, waf: { ...SHIELD.waf, exclusions: [{ rule: "942100", path: "", param: "q" }] } });
    expect(changedParts(before, after)).toEqual(["waf"]);
    expect(rulesProblem(after)).toBeNull();
    expect(toSend(after, ["waf"]).waf?.exclusions).toEqual([{ rule: 942100, param: "q" }]);
    expect(rulesProblem(rulesOf({ ip: [{ type: "deny", path: "/*", ips: [] }] }))).toContain("no address");
  });
});
