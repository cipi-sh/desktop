import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { assetProblem, bodyOf, formOf, keptProblem, problemsOf, routeProblem, stepOf, withMode, type Lambda } from "./lambda/read";
import LambdaSection from "./LambdaSection.vue";
import { openSection, type Bench } from "./parts/testing";

const LIVE: Lambda = { enabled: true, mode: "offload", memory: 1024, timeout: 60, concurrency: 10, routes: ["/reports/"], release: "128", release_on_ec2: "129", in_sync: false, functions: { web: "cipi-shop-web" } };
const PRIMARY: Lambda = { ...LIVE, mode: "primary", timeout: 28, in_sync: true, routes: [], primary: { domains: ["shop.example.com"], routes_vps: ["/ws/"], cert_status: "ISSUED" } };
let bench: Bench;
const open = async (live: Lambda, at = ""): Promise<void> => {
  bench = await openSection(LambdaSection, invoke, { "GET /apps/shop/serverless": { data: live } }, { at: `/servers/aaaaaaaaaa/apps/shop/serverless${at}` });
};
const alert = (): HTMLElement => document.querySelector("[role=alertdialog]") as HTMLElement;
afterEach(() => bench?.wrapper.unmount());

describe("an app on Lambda", () => {
  it("is turned on with the addresses it answers", async () => {
    await open({ enabled: false });
    await bench.click("Turn Lambda on");
    expect(bench.text()).toContain("At least one, such as /reports/.");
    expect(bench.changes()).toEqual([]);
    await bench.type("Addresses that start with", "/reports/");
    await bench.press("Addresses that start with", "Enter");
    await bench.click("Turn Lambda on");
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/serverless", body: { mode: "offload", memory: 1024, timeout: 30, concurrency: 10, routes: ["/reports/"] } }]);
  });

  it("says when the last deploy did not reach Lambda, and deploys there", async () => {
    await open(LIVE);
    expect(bench.text()).toContain("Lambda runs release 128 and this server 129");
    await bench.click("Deploy on Lambda");
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/serverless/deploy", body: {} }]);
  });

  it("makes the distribution once the certificate is there, with the settings as they are", async () => {
    await open(PRIMARY);
    await bench.click("Make the distribution");
    expect(bench.changes()[0]).toEqual({ method: "POST", path: "/apps/shop/serverless", body: { mode: "primary", memory: 1024, timeout: 28, concurrency: 10, routes_vps: ["/ws/"] } });
  });

  it("moves the visitors after asking", async () => {
    await open({ ...PRIMARY, primary: { ...PRIMARY.primary, distribution_domain: "d1.cloudfront.net" } });
    await bench.click("Move it to Lambda");
    expect(bench.changes()).toEqual([]);
    await bench.click("Check and show the records", alert());
    expect(bench.changes()[0].path).toBe("/apps/shop/serverless/cutover");
  });

  it("saves changed settings", async () => {
    await open(LIVE, "?tab=settings");
    expect(bench.button("Save and deploy").disabled).toBe(true);
    await bench.type("Memory in MB", "64");
    await bench.click("Save and deploy");
    expect(bench.text()).toContain("From 128 to 10240 MB.");
    await bench.type("Memory in MB", "2048");
    await bench.click("Save and deploy");
    expect(bench.changes()[0].body).toMatchObject({ memory: 2048, routes: ["/reports/"] });
  });
});

describe("the settings of Lambda", () => {
  it("take no longer than API Gateway waits when the whole app is there", () => {
    const form = withMode(formOf(LIVE), "primary");
    expect(form.timeout).toBe("28");
    expect(problemsOf({ ...form, timeout: "29" })).toHaveProperty("timeout");
    expect(problemsOf({ ...formOf(LIVE), timeout: "900" })).toEqual({});
  });
  it("send only what belongs to the way chosen", () => {
    expect(bodyOf({ ...formOf(LIVE), origin: "x.example.com" })).not.toHaveProperty("origin");
    expect(bodyOf({ ...formOf(PRIMARY), routesVps: [], origin: " Origin.example.com " })).toEqual({ mode: "primary", memory: 1024, timeout: 28, concurrency: 10, routes_vps: [], origin: "origin.example.com" });
  });
  it("refuse what the server would", () => {
    expect(routeProblem("/api/reports/")).toBeNull();
    for (const wrong of ["/", "/pdf", "pdf/", "/a//b/", "/a/../b/", "/a%20/"]) expect(routeProblem(wrong)).not.toBeNull();
    expect(keptProblem("/.well-known/acme/")).not.toBeNull();
    expect(assetProblem("css/filament")).toBeNull();
    expect(assetProblem("/build/")).not.toBeNull();
  });
  it("know the step the move waits at", () => {
    expect([{}, { cert_status: "ISSUED" }, { cert_status: "ISSUED", distribution_domain: "d" }, { live: true, distribution_domain: "d" }].map(stepOf)).toEqual(["certificate", "distribution", "move", "live"]);
  });
});
