import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ listPackages: vi.fn(), openInBrowser: vi.fn() }));
vi.mock("@/ipc/client", () => ({ ...client, changePackage: vi.fn(), runPackageCommand: vi.fn(), pollJobToEnd: vi.fn(), jobCancel: vi.fn(), IpcError: class IpcError extends Error {} }));
const push = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({ useRouter: () => ({ push }), useRoute: () => ({ path: "/suite", query: {} }) }));

import { sitesSelectIntent } from "@/lib/shortcuts/sitesIntent";
import { SUITE_APPS } from "@/lib/suite";

import SuiteView from "./SuiteView.vue";

beforeEach(() => {
  push.mockReset();
  client.listPackages.mockReset().mockResolvedValue({
    type: "packages",
    packages: [{ id: "larapilot", composer: "a/l", title: "Larapilot", summary: "Specs", docs: "https://l", kind: "laravel", php: "8.1" }],
    sites: [{ site: "blog", packages: [{ id: "larapilot", version: "6.2.1" }] }],
  });
});

describe("SuiteView", () => {
  it("says which sites have a package, and opens one", async () => {
    const w = mount(SuiteView, { global: { stubs: { PageHeader: true } } });
    await flushPromises();
    const row = w.get("[data-testid=suite-larapilot]");
    expect(row.text()).toContain("Laravel, PHP 8.1+");
    const chip = row.findAll("button").find((b) => b.text().startsWith("blog"));
    await chip?.trigger("click");
    expect(sitesSelectIntent.value).toBe("blog");
    expect(push).toHaveBeenCalledWith("/sites");
    sitesSelectIntent.value = null;
  });

  it("shows every app, and connects those with a connector", async () => {
    const w = mount(SuiteView, { global: { stubs: { PageHeader: true } } });
    await flushPromises();
    expect(w.findAll("[data-testid^=suite-app-]")).toHaveLength(SUITE_APPS.length);
    expect(w.get("[data-testid=suite-app-checkin]").findAll("button")).toHaveLength(1);
    await w.get("[data-testid=suite-app-mario] button").trigger("click");
    expect(push).toHaveBeenCalledWith({ path: "/servers/providers/add", query: { connect: "mario" } });
  });
});
