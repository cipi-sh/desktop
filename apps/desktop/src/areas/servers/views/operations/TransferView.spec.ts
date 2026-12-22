import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { answering, button, fill, openPage, page, press, server, THERE, tick, type Asked } from "../../testing";
import { resetIntroductions, useIntroductions } from "../../useIntroductions";
import TransferView from "./TransferView.vue";

const APPS = [
  { app: "shop", domain: "shop.example.com", engine: "mariadb", node: false, custom: false, framework: null },
  { app: "orders", domain: "orders.example.com", node: true, node_mode: "ssr", framework: "laravel-go" },
  { app: "docs", domain: "docs.example.com", node: true, node_mode: "static", framework: "astro" },
];
let wrapper: VueWrapper;
let world: ReturnType<typeof answering>;

async function open(replies: Record<string, unknown> = {}, others = [server({ id: THERE, name: "web-02", ip: "203.0.113.24" })]): Promise<void> {
  world = answering([server(), ...others], {
    "GET /apps": APPS,
    "GET /sync/key": { key: "ssh-ed25519 AAAA here", fingerprint: "SHA256:x" },
    "POST /sync/trust": { changed: true },
    "DELETE /sync/trust": { changed: true },
    "POST /sync/check": { ok: true, auto_passphrase: true },
    "POST /sync/push": { done: true },
    ...replies,
  });
  invoke.mockImplementation(world.invoke);
  wrapper = await openPage(TransferView);
}
const sent = (path: string): Asked | undefined => world.asked.find((a) => a.path === path);

beforeEach(() => {
  resetIntroductions();
  invoke.mockReset();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

describe("a transfer", () => {
  it("waits for the check, introduces the two servers, sends, and takes the key out again", async () => {
    await open();
    expect(button("Start transfer")?.disabled).toBe(true);
    await press("Check the connection");
    expect(sent("/sync/trust")).toMatchObject({ server: THERE, body: { key: "ssh-ed25519 AAAA here" } });
    expect(sent("/sync/check")?.body).toEqual({ host: "203.0.113.24", port: 22 });
    await press("Start transfer");
    expect(page()).toContain("Send every app to web-02?");
    expect(page()).toContain("Every app of this server (2) to web-02, with databases and uploaded files.");
    expect(sent("/sync/push")).toBeUndefined();
    await press("Start transfer");
    expect(sent("/sync/push")?.body).toEqual({ host: "203.0.113.24", port: 22, apps: [], with_db: true, with_storage: true });
    expect(world.changes()).toEqual(["there POST /sync/trust", "here POST /sync/check", "here POST /sync/push", "there DELETE /sync/trust"]);
    expect(useIntroductions(server().id).list.value).toEqual([]);
  });

  it("asks for a new check when the address changes", async () => {
    await open();
    await press("Check the connection");
    expect(button("Start transfer")?.disabled).toBe(false);
    await fill("Address", "10.0.0.9");
    expect(button("Start transfer")?.disabled).toBe(true);
    expect(page()).toContain("Check the connection first.");
  });

  it("sends the chosen apps only, never a Node one", async () => {
    await open();
    await press("Some apps");
    await tick("shop");
    await tick("docs");
    await press("Check the connection");
    await press("Start transfer");
    await press("Start transfer");
    expect(sent("/sync/push")?.body).toMatchObject({ apps: ["shop"] });
  });

  it("remembers the key it left behind when the transfer is refused, and offers to take it out", async () => {
    await open({ "POST /sync/push": { code: "http", message: "Another transfer is running.", errors: {} } });
    await press("Check the connection");
    await press("Start transfer");
    await press("Start transfer");
    expect(page()).toContain("Another transfer is running.");
    wrapper.unmount();
    document.body.innerHTML = "";
    await open();
    expect(page()).toContain("web-02 still trusts the key of this server");
    await press("Take it out");
    expect(world.changes()).toEqual(["there DELETE /sync/trust"]);
    expect(page()).not.toContain("still trusts");
  });

  it("says why before anything is asked, when the token may not transfer", async () => {
    await open({ "GET /sync/key": { code: "forbidden", message: "This token may not manage transfers.", errors: {} } });
    expect(page()).toContain("This token may not manage transfers.");
    expect(button("Check the connection")).toBeUndefined();
    expect(button("Start transfer")).toBeUndefined();
  });

  it("does not touch a key that was trusted before", async () => {
    await open({ "POST /sync/trust": { changed: false } });
    await press("Check the connection");
    await press("Start transfer");
    await press("Start transfer");
    expect(world.changes()).not.toContain("there DELETE /sync/trust");
  });

  it("shows the key to add by hand for a server that is not in the app", async () => {
    await open({ "POST /sync/check": { ok: false, reason: "not-trusted" } }, []);
    expect(page()).toContain("sudo cipi sync trust");
    await fill("Address", "target.example.com");
    await press("Check the connection");
    expect(page()).toContain("The target does not trust this server yet.");
    expect(button("Start transfer")?.disabled).toBe(true);
  });
});
