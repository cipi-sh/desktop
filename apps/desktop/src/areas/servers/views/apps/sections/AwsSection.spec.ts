import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { cacheBody, cacheForm, databaseBody, databaseForm, databaseProblems, domainProblem, folderProblem, prefixProblem, queueProblem, stateOf, type AppAws } from "./aws/read";
import AwsSection from "./AwsSection.vue";
import { openSection, type Bench } from "./parts/testing";

const OFF: AppAws = { target: "laravel", region: "eu-south-1", user: null, key_id: null, mail: null, storage: null, database: null, cache: null, queues: null };
let bench: Bench;
const open = async (aws: AppAws): Promise<void> => {
  bench = await openSection(AwsSection, invoke, { "GET /apps/shop/aws": { data: aws } });
};
const alert = (): HTMLElement => document.querySelector("[role=alertdialog]") as HTMLElement;
afterEach(() => bench?.wrapper.unmount());

describe("the AWS services of an app", () => {
  it("sends its mail through SES from the domain it has", async () => {
    await open(OFF);
    await bench.click("Mail");
    await bench.type("The domain it sends from", "shop");
    await bench.click("Send its mail through SES");
    expect(bench.changes()).toEqual([]);
    await bench.type("The domain it sends from", "Shop.example.com");
    await bench.click("Send its mail through SES");
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/aws/mail", body: { domain: "shop.example.com" } }]);
  });

  it("says that an instance costs money before it moves the database", async () => {
    await open(OFF);
    await bench.click("Database");
    await bench.click("Move it to RDS");
    expect(alert().textContent).toContain("bills it by the hour");
    expect(bench.changes()).toEqual([]);
    await bench.click("Move it", alert());
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/aws/database", body: { dedicated: false, class: "db.t4g.micro", storage: 20, copy: true } }]);
  });

  it("goes back to the server's database with a yes in the body", async () => {
    await open({ ...OFF, database: { instance: "shared", attached: true, shared: true, name: "shop", user: "shop" } });
    await bench.click("Database");
    await bench.click("Go back to the server's database");
    await bench.click("Go back to the server", alert());
    expect(bench.changes()).toEqual([{ method: "DELETE", path: "/apps/shop/aws/database", body: { yes: true } }]);
  });

  it("opens by itself what waits for someone", async () => {
    await open({ ...OFF, mail: { domain: "shop.example.com", attached: true, verified: false, records: [{ type: "CNAME", name: "k1._domainkey", value: "k1.dkim" }] } });
    expect(bench.text()).toContain("Domain not verified");
    expect(bench.text()).toContain("k1._domainkey");
  });

  it("offers a WordPress app no cache and no queues, and an older server only mail and files", async () => {
    await open({ ...OFF, target: "wp-config" });
    expect(bench.text()).toContain("Amazon RDS");
    expect(bench.text()).not.toContain("Amazon SQS");
    bench.wrapper.unmount();
    await open({ target: "laravel", mail: null, storage: null });
    expect(bench.text()).toContain("Amazon S3");
    expect(bench.text()).not.toContain("Amazon RDS");
    expect(bench.text()).toContain("newer Cipi");
  });

  it("points at the server when AWS is not set up there", async () => {
    bench = await openSection(AwsSection, invoke, { "GET /apps/shop/aws": { refused: { code: "conflict", message: "AWS is not set up on this server", status: 409, errors: {} } } });
    expect(document.querySelector("a[href='/servers/aaaaaaaaaa/cloud']")).not.toBeNull();
  });
});

describe("what is sent to AWS", () => {
  it("asks for the kind of instance only the first time", () => {
    const form = { ...databaseForm(), class: "t4g", storage: "10" };
    expect(Object.keys(databaseProblems(form, false))).toEqual(["class", "storage"]);
    expect(databaseProblems(form, true)).toEqual({});
    expect(databaseBody({ ...form, copy: "replace" }, true, "laravel")).toEqual({ copy: true, replace: true });
    expect(databaseBody({ ...form, copy: "none", force: true }, true, "symfony")).toEqual({ copy: false });
    expect(databaseBody({ ...form, force: true }, true, "symfony")).toEqual({ copy: true, force: true });
    expect(databaseBody({ ...form, force: true }, true, "laravel")).toEqual({ copy: true });
    expect(cacheBody({ ...cacheForm(null), sessions: true }, true, "symfony")).toEqual({});
    expect(cacheBody(cacheForm({ sessions: true }), false, "laravel")).toEqual({ dedicated: false, class: "cache.t4g.micro", sessions: true });
  });

  it("refuses what the server would", () => {
    expect(domainProblem("example.com")).toBeNull();
    expect(domainProblem("https://example.com")).not.toBeNull();
    expect(prefixProblem("media/public/")).toBeNull();
    for (const wrong of ["media", "/media/", "Media/", "a/../b/", "a//b/"]) expect(prefixProblem(wrong)).not.toBeNull();
    expect(queueProblem("pdf_low")).toBeNull();
    expect(queueProblem("PDF")).not.toBeNull();
    expect(folderProblem("storage/app/public", "laravel")).toBeNull();
    expect(folderProblem("../etc", "laravel")).not.toBeNull();
    expect(folderProblem("", "laravel")).not.toBeNull();
    expect(folderProblem("", "wp-config")).toBeNull();
  });

  it("tells off from kept and from waiting", () => {
    expect([null, { attached: true }, { attached: false, pending: true }, { attached: false }].map(stateOf)).toEqual(["off", "on", "pending", "kept"]);
  });
});
