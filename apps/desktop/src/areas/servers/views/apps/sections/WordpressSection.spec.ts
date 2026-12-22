import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
const openUrl = vi.hoisted(() => vi.fn(async (_url: string) => {}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));

import { openSection, type Bench } from "./parts/testing";
import { inOrder, type Item, type Wordpress } from "./wordpress/read";
import WordpressSection from "./WordpressSection.vue";

const item = (name: string, to = "", status = "active"): Item => ({ name, status, version: "1.0", update: to ? "available" : "none", update_version: to });
const LIVE: Wordpress = { version: "6.8.2", core_update: { version: "6.8.3", type: "minor" }, updates: 4, can_update: true, managed: "files", plugins: [item("akismet"), item("woocommerce", "9.5"), item("yoast", "24.0")], themes: [item("storefront", "4.7")] };
const SNAPSHOT = { id: "20261120-031502", at: "2026-11-20T03:15:02Z", what: "plugins", version: "6.8.1", db_bytes: 1000, files_bytes: 1000, paths: ["wp-content/plugins"] };
let bench: Bench;
const open = async (live: Wordpress = LIVE, more: Record<string, unknown> = {}): Promise<void> => {
  bench = await openSection(WordpressSection, invoke, { "GET /apps/shop/wordpress": { data: live }, "GET /apps/shop/wordpress/snapshots": { data: [SNAPSHOT] }, ...more }, { app: { framework: "wordpress" } });
};
const sent = (): unknown => bench.changes()[0]?.body;
afterEach(() => {
  bench?.wrapper.unmount();
  openUrl.mockReset();
});

describe("the WordPress of an app", () => {
  it("updates one plugin", async () => {
    await open();
    await bench.click("Update woocommerce");
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/wordpress/update", body: { what: "plugins", only: ["woocommerce"] } }]);
  });

  it("updates the plugins that were chosen, together", async () => {
    await open();
    await bench.type("Choose woocommerce", "");
    await bench.type("Choose yoast", "");
    await bench.click("Update 2 chosen");
    expect(sent()).toEqual({ what: "plugins", only: ["woocommerce", "yoast"] });
  });

  it("updates everything, and without a snapshot only when that is chosen", async () => {
    await open();
    await bench.click("Update everything");
    const dialog = document.querySelector("[role=dialog]") as HTMLElement;
    expect(dialog.textContent).toContain("4 updates");
    await bench.type("Take a snapshot first", "");
    await bench.click("Update without a snapshot", dialog);
    expect(sent()).toEqual({ what: "all", no_snapshot: true });
  });

  it("goes back to a snapshot after asking", async () => {
    await open();
    await bench.click("Go back to the snapshot of");
    expect(bench.changes()).toEqual([]);
    await bench.click("Go back to it", document.querySelector("[role=alertdialog]") as HTMLElement);
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/wordpress/rollback", body: { snapshot: SNAPSHOT.id } }]);
  });

  it("changes nothing of a site that comes from a repository", async () => {
    await open({ ...LIVE, managed: "git" });
    expect(bench.text()).toContain("comes from a repository");
    expect(bench.text()).not.toContain("Update everything");
    expect(() => bench.button("Update woocommerce")).toThrow();
  });

  it("opens wp-admin in the browser, and shows the link when that fails", async () => {
    await open(LIVE, { "POST /apps/shop/wordpress/login": { data: { url: "https://shop.example.com/in?t=1", expires_in: 60 } } });
    await bench.click("Sign in to wp-admin");
    openUrl.mockRejectedValueOnce(new Error("no browser"));
    await bench.click("Open wp-admin");
    expect(openUrl).toHaveBeenCalledWith("https://shop.example.com/in?t=1");
    expect(bench.text()).toContain("https://shop.example.com/in?t=1");
  });

  it("says when there is no WordPress, or nothing to read it with", async () => {
    await open(LIVE, { "GET /apps/shop/wordpress": { refused: { code: "invalid", message: "'shop' does not run WordPress", status: 422, errors: {} } } });
    expect(bench.text()).toContain("WordPress is not here");
    bench.wrapper.unmount();
    await open({ ...LIVE, wp_cli: false } as Wordpress);
    expect(bench.text()).toContain("WP-CLI is not on this server");
  });
});

it("puts what waits for an update first, then what is in use", () => {
  expect(inOrder([item("b", "", "inactive"), item("c"), item("a"), item("z", "2")]).map((i) => i.name)).toEqual(["z", "a", "c", "b"]);
});
