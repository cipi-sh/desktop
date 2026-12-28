import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
  listPackages: vi.fn(),
  changePackage: vi.fn(),
  runPackageCommand: vi.fn(),
  pollJobToEnd: vi.fn(),
  jobCancel: vi.fn(),
  openInBrowser: vi.fn(),
}));
vi.mock("@/ipc/client", () => ({ ...client, IpcError: class IpcError extends Error {} }));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));

import { usePackageJobs } from "@/composables/usePackageJobs";
import type { PackageInfo, SitePackage } from "@/ipc/types";

import SitePackagesCard from "./SitePackagesCard.vue";

const LARAPILOT: PackageInfo = {
  id: "larapilot", composer: "andreapollastri/larapilot", title: "Larapilot", summary: "Specs", docs: "https://larapilot.web.ap.it",
  kind: "laravel", php: "8.1", dev: true, page: "/larapilot", commands: [{ id: "doctor", title: "Check the setup" }],
};
const BOOGLE: PackageInfo = { id: "boogle-client", composer: "a/b", title: "Boogle Client", summary: "Errors", docs: "https://b", kind: "laravel", php: "8.2" };

const answer = (packages: SitePackage[]) => ({ type: "packages", packages: [LARAPILOT, BOOGLE], sites: packages.length ? [{ site: "blog", packages }] : [] });

async function card(packages: SitePackage[]) {
  client.listPackages.mockResolvedValue(answer(packages));
  const w = mount(SitePackagesCard, { props: { site: { name: "blog" }, url: "https://blog.test" } });
  await flushPromises();
  return w;
}

beforeEach(() => {
  for (const f of [...Object.values(client), ...Object.values(toast)]) f.mockReset();
  client.pollJobToEnd.mockResolvedValue({ state: "succeeded" });
  client.jobCancel.mockResolvedValue(undefined);
  usePackageJobs().show(null);
});

describe("SitePackagesCard", () => {
  it("shows nothing for a site no package is for", async () => {
    const w = await card([]);
    expect(w.find("[data-testid=packages-card]").exists()).toBe(false);
  });

  it("shows what the site has, what it waits for, and opens its page", async () => {
    const w = await card([
      { id: "larapilot", version: "6.2.1" },
      { id: "boogle-client", version: "1.1.0", unset: ["BOOGLE_KEY"] },
    ]);
    const row = w.get("[data-testid=package-larapilot]");
    expect(row.text()).toContain("6.2.1");
    await row.get("button").trigger("click");
    expect(client.openInBrowser).toHaveBeenCalledWith("https://blog.test/larapilot");
    expect(w.get("[data-testid=package-unset]").text()).toContain("BOOGLE_KEY");
    expect(w.find("[data-testid=package-add]").exists()).toBe(false);
  });

  it("reads the site again after a change, and says it went well", async () => {
    const w = await card([{ id: "larapilot" }]);
    expect(w.text()).toContain("None of the Cipi suites yet.");
    client.changePackage.mockResolvedValue("job-1");
    client.listPackages.mockResolvedValue(answer([{ id: "larapilot", version: "6.2.1" }]));
    await usePackageJobs().change("blog", LARAPILOT, "install");
    await flushPromises();
    expect(client.changePackage).toHaveBeenCalledWith("blog", "larapilot", "install");
    expect(w.find("[data-testid=package-larapilot]").exists()).toBe(true);
    expect(toast.success).toHaveBeenCalledWith("Larapilot is in blog");
    expect(usePackageJobs().current.value?.phase).toBe("done");
  });

  it("says why the packages could not be read", async () => {
    client.listPackages.mockRejectedValue(new Error("the service is away"));
    const w = mount(SitePackagesCard, { props: { site: { name: "blog" }, url: "https://blog.test" } });
    await flushPromises();
    expect(w.get("[role=alert]").text()).toContain("the service is away");
  });
});

describe("usePackageJobs", () => {
  it("keeps the output and the reason of a failure", async () => {
    client.runPackageCommand.mockResolvedValue("job-2");
    client.pollJobToEnd.mockImplementation(async (_: string, onLines: (l: string[]) => void) => {
      onLines(["$ php artisan larapilot:doctor --human", "skills MISSING"]);
      return { state: "failed", error: "exit status: 1" };
    });
    const { run, current, revision } = usePackageJobs();
    const before = revision.value;
    await run("blog", LARAPILOT, { id: "doctor", title: "Check the setup" });
    expect(current.value).toMatchObject({ phase: "error", error: "exit status: 1", title: "Larapilot in blog: Check the setup" });
    expect(current.value?.lines).toHaveLength(2);
    expect(toast.error).not.toHaveBeenCalled();
    expect(revision.value).toBe(before + 1);
  });

  it("takes one run at a time in a site", async () => {
    let end: (v: unknown) => void = () => undefined;
    client.changePackage.mockResolvedValue("job-3");
    client.pollJobToEnd.mockImplementation(() => new Promise((resolve) => (end = resolve)));
    const jobs = usePackageJobs();
    const first = jobs.change("shop", LARAPILOT, "update");
    await flushPromises();
    await jobs.change("shop", BOOGLE, "install");
    expect(client.changePackage).toHaveBeenCalledTimes(1);
    await jobs.cancel("shop");
    expect(client.jobCancel).toHaveBeenCalledWith("job-3");
    end({ state: "cancelled" });
    await first;
    expect(jobs.current.value?.phase).toBe("cancelled");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
