import { beforeEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  availablePhp: vi.fn(),
  link: vi.fn(),
  park: vi.fn(),
  previousSetup: vi.fn(),
  setPhp: vi.fn(),
  setSecure: vi.fn(),
  sitesAndParked: vi.fn(),
}));
vi.mock("@/ipc/client", () => ipc);

const site = (name: string, over: object = {}) => ({ name, php: "8.5", secure: false, ...over });
const old = (name: string, over: object = {}) => ({
  name,
  path: `/code/${name}`,
  php: null,
  secure: true,
  parked: false,
  ...over,
});

async function fresh() {
  vi.resetModules();
  const { usePreviousSites } = await import("./usePreviousSites");
  return usePreviousSites();
}

beforeEach(() => {
  localStorage.clear();
  Object.values(ipc).forEach((f) => f.mockReset().mockResolvedValue(undefined));
  ipc.availablePhp.mockResolvedValue({ available: [], installed: ["8.4", "8.5"] });
});

describe("usePreviousSites", () => {
  it("brings folders, sites and their settings over", async () => {
    ipc.previousSetup.mockResolvedValue({
      folders: ["/code"],
      sites: [
        old("shop", { php: "8.4", parked: true }),
        old("docs", { secure: false }),
        old("legacy", { php: "8.1", parked: true }),
      ],
      databases: false,
    });
    ipc.sitesAndParked
      .mockResolvedValueOnce({ sites: [], parked: [] })
      .mockResolvedValue({ sites: [site("shop"), site("blog"), site("docs"), site("legacy")], parked: ["/code"] });

    const previous = await fresh();
    await previous.look();
    await previous.bring();

    expect(ipc.park.mock.calls).toEqual([["/code"]]);
    expect(ipc.link.mock.calls).toEqual([["docs", "/code/docs"]]);
    expect(ipc.setPhp.mock.calls).toEqual([["shop", "8.4"]]);
    expect(ipc.setSecure.mock.calls).toEqual([
      ["shop", true],
      ["blog", true],
      ["legacy", true],
    ]);
    expect(previous.brought.value).toBe(true);
    expect(previous.problems.value).toEqual(["legacy used PHP 8.1. Add it in PHP, then choose it for the site."]);
  });

  it("goes on after one that fails, and leaves the sites already here alone", async () => {
    ipc.previousSetup.mockResolvedValue({
      folders: ["/gone", "/code"],
      sites: [old("mine")],
      databases: false,
    });
    ipc.park.mockRejectedValueOnce(new Error("not a folder"));
    ipc.sitesAndParked.mockResolvedValue({ sites: [site("mine")], parked: [] });

    const previous = await fresh();
    await previous.look();
    await previous.bring();

    expect(ipc.park).toHaveBeenCalledTimes(2);
    expect(ipc.link).not.toHaveBeenCalled();
    expect(ipc.setSecure).not.toHaveBeenCalled();
    expect(previous.problems.value).toEqual(["/gone: not a folder"]);
  });

  it("offers once", async () => {
    ipc.previousSetup.mockResolvedValue({ folders: ["/code"], sites: [], databases: false });
    const previous = await fresh();
    await previous.look();
    expect(previous.offered.value).toBe(true);
    previous.dismiss();
    expect(previous.offered.value).toBe(false);

    const later = await fresh();
    await later.look();
    expect(later.offered.value).toBe(false);
  });
});
