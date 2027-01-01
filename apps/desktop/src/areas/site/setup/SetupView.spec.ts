import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

import type { SiteEntry } from "@/ipc/types";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
  Channel: class {
    onmessage: (v: unknown) => void = () => undefined;
  },
}));
vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ report: ref({ tld: "test", http: { bound: 80 }, https: { bound: 443 }, mail: { enabled: true, port: 2525 } }), refresh: vi.fn() }) }));

import SetupView from "./SetupView.vue";

const EMPTY: Record<string, unknown> = {
  list_services: { type: "services", services: [{ service: "mysql", type_id: "mysql", display_name: "MySQL", installed_versions: ["8.4.7"], selected_version: "8.4.7", state: "running", port: 3306, supports_databases: true }] },
  addable_service_types: { type: "addable_services", types: [] },
  list_site_processes: { type: "site_processes", sites: [] },
  list_databases: { type: "databases", databases: [] },
};
let run = (_: string[]): number => 0;
beforeEach(() => {
  run = () => 0;
  invoke.mockReset().mockImplementation(async (command: string, args: Record<string, unknown>) => {
    if (command === "site_files_look") return { folders: { "": [{ name: "composer.json", kind: "file" }], vendor: null }, files: {} };
    if (command === "site_file_read") {
      if (args.path === "composer.json") return { text: '{"require":{"laravel/framework":"^12"}}', stamp: "1" };
      throw { code: "not_found", message: "no" };
    }
    if (command === "site_run") return run(args.command as string[]);
    return EMPTY[command] ?? { type: "ok" };
  });
});
const site = (name: string): SiteEntry => ({ name, document_root: `/srv/${name}`, php: "8.4", secure: true, kind: "linked", framework: "laravel" });
const show = async (name: string) => {
  const w = mount(SetupView, { props: { site: site(name), url: `https://${name}.test` } });
  await vi.waitFor(() => w.get('[data-testid="setup-steps"]'));
  return w;
};
const sent = (command: string): unknown[] => invoke.mock.calls.filter((c) => c[0] === command).map((c) => c[1]);

describe("the setup of a site", () => {
  it("keeps what is right apart, and does what is ticked", async () => {
    const w = await show("one");
    expect(w.get('[data-testid="setup-fine"]').text()).toContain("HTTPS");
    await w.get('[data-testid="setup-database-name"]').setValue("shop");
    await w.get("#setup-mail").setValue(false);
    await w.get('[data-testid="setup-start"]').trigger("click");
    await vi.waitFor(() => expect(w.text()).toContain("one is ready"));
    expect(sent("create_database")).toEqual([{ service: "mysql", name: "shop" }]);
    expect(sent("site_run").map((a) => (a as { command: string[] }).command[0])).toContain("composer");
    expect(w.get('[data-testid="setup-mail"]').attributes("data-state")).toBe("todo");
  });

  it("does not start with a name no database can have", async () => {
    const w = await show("two");
    await w.get('[data-testid="setup-database-name"]').setValue("my-shop");
    expect(w.get('[data-testid="setup-start"]').attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("takes letters, digits and _");
  });

  it("tries again only what is left, as it was chosen", async () => {
    run = (command) => (command[0] === "composer" ? 2 : 0);
    const w = await show("three");
    await w.get('[data-testid="setup-database-name"]').setValue("shop");
    await w.get('[data-testid="setup-start"]').trigger("click");
    await vi.waitFor(() => w.get('[data-testid="setup-again"]'));
    expect(w.get('[data-testid="setup-packages"]').attributes("data-state")).toBe("failed");
    expect(w.get('[data-testid="setup-tables"]').attributes("data-state")).toBe("skipped");
    run = () => 0;
    invoke.mockClear();
    await w.get('[data-testid="setup-again"]').trigger("click");
    await vi.waitFor(() => expect(w.text()).toContain("three is ready"));
    expect(sent("site_run").map((a) => (a as { command: string[] }).command.slice(0, 3).join(" "))).toEqual(["composer install --no-interaction", "php artisan migrate"]);
  });
});
