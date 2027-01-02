import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const go = vi.hoisted(() => ({ query: {} as Record<string, string>, push: vi.fn(), replace: vi.fn() }));
vi.mock("vue-router", () => ({ useRoute: () => ({ path: "/sites/crm/settings", query: go.query }), useRouter: () => go }));
vi.mock("@/composables/useDaemon", async () => {
  const { ref } = await import("vue");
  const daemon = { connected: ref(true), report: ref({ tld: "test", default_php: "8.4", php: [{ version: "8.4" }] }) };
  return { useDaemon: () => daemon };
});
const ipc = vi.hoisted(() => ({ sitesAndParked: vi.fn(), setWebRoot: vi.fn(), setSecure: vi.fn(), unlink: vi.fn(), setFrontController: vi.fn() }));
vi.mock("@/ipc/client", () => ({ ...ipc, IpcError: Error, hostPlatform: vi.fn(), homeDirectory: vi.fn(), clearPhp: vi.fn(), setPhp: vi.fn(), setWordpressAutoLogin: vi.fn(), pickDirectory: vi.fn() }));

import type { SiteEntry } from "@/ipc/types";

import SettingsView from "./SettingsView.vue";

const site = (more: Partial<SiteEntry> = {}): SiteEntry =>
  ({ name: "crm", document_root: "/Sites/crm", php: "8.4", secure: true, kind: "linked", framework: "laravel", web_subpath: "public", uses_front_controller: true, ...more }) as SiteEntry;
const show = async (s: SiteEntry, part = "") => {
  go.query = part ? { part } : {};
  const w = mount(SettingsView, {
    props: { site: s, url: "https://crm.test" },
    global: { stubs: { SiteEnvironmentCard: true, SiteDomainsCard: true, SiteHeadersCard: true, SiteProcessesCard: true, SiteLaravelAppCard: true, ServersPanel: true, WebRootDialog: true, ConfirmDialog: true } },
  });
  await flushPromises();
  return w;
};

beforeEach(() => {
  for (const f of [...Object.values(ipc), go.push, go.replace]) f.mockReset().mockResolvedValue(undefined);
  ipc.sitesAndParked.mockResolvedValue({ sites: [site()], parked: ["/Sites"], groups: { order: [], members: {} } });
});

describe("the settings of a site", () => {
  it("are one part at a time, and the address says which", async () => {
    const w = await show(site());
    expect(w.find("site-environment-card-stub").exists()).toBe(true);
    await w.get('[data-testid="site-settings-mcp"]').trigger("click");
    expect(go.replace).toHaveBeenCalledWith({ path: "/sites/crm/settings", query: { part: "mcp" } });
    const mcp = await show(site(), "mcp");
    expect(mcp.get("servers-panel-stub").attributes("site")).toBe("crm");
    expect((await show(site(), "nothing")).find("site-environment-card-stub").exists()).toBe(true);
  });

  it("removes a linked site, and says where a parked one comes from", async () => {
    const w = await show(site());
    expect(w.find('[data-testid="site-remove"]').exists()).toBe(true);
    w.getComponent({ name: "ConfirmDialog" }).vm.$emit("confirm");
    await flushPromises();
    expect(ipc.unlink).toHaveBeenCalledWith("crm");
    expect(go.push).toHaveBeenCalledWith("/sites");
    const parked = await show(site({ kind: "parked" }));
    expect(parked.find('[data-testid="site-remove"]').exists()).toBe(false);
    expect(parked.text()).toContain("/Sites is parked");
  });

  it("changes the web root", async () => {
    const w = await show(site());
    w.getComponent({ name: "WebRootDialog" }).vm.$emit("changeWebRoot", site(), "web");
    await flushPromises();
    expect(ipc.setWebRoot).toHaveBeenCalledWith("crm", "web");
  });
});
