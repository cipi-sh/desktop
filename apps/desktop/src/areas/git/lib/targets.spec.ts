import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { createPreview, findTargets, normalizeRemote, type Target } from "./targets";

beforeEach(() => invoke.mockReset());

describe("normalizeRemote", () => {
  it.each([
    ["git@github.com:Acme/Shop.git", "github.com/acme/shop"],
    ["https://github.com/acme/shop", "github.com/acme/shop"],
    ["https://user:token@github.com/acme/shop.git/", "github.com/acme/shop"],
    ["ssh://git@git.example.com:2222/team/app.git", "git.example.com/team/app"],
    ["github.com/acme/shop", "github.com/acme/shop"],
    ["", ""],
  ])("%s", (url, expected) => {
    expect(normalizeRemote(url)).toBe(expected);
  });
});

const remote = { name: "origin", url: "", normalized: "github.com/acme/shop" };

describe("findTargets", () => {
  it("finds the apps of a repository with the last commit that went live", async () => {
    invoke.mockImplementation((cmd: string, args?: { server: string; path: string }) => {
      if (!args && cmd !== "servers_list") return Promise.resolve(null);
      if (cmd === "servers_list") {
        return Promise.resolve([
          { id: "a", name: "web-1", production: true, paused: false },
          { id: "b", name: "web-2", production: false, paused: false },
          { id: "c", name: "old", production: false, paused: true },
        ]);
      }
      if (args?.server === "b") return Promise.reject({ code: "unreachable", message: "No answer" });
      if (args?.path === "/apps") {
        return Promise.resolve({
          data: [
            { app: "shop", repository: "git@github.com:acme/shop.git", branch: "main", env: "", domain: "shop.example.com" },
            { app: "blog", repository: "git@github.com:acme/blog.git", branch: "main" },
          ],
        });
      }
      return Promise.resolve({
        data: {
          records: [
            { commit: "aaa", subject: "First", ts: "2026-11-01T10:00:00Z", event: "published" },
            { commit: "bbb", subject: "Second", ts: "2026-11-02T10:00:00Z", event: "published" },
            { commit: "ccc", subject: "Broken", ts: "2026-11-03T10:00:00Z", event: "failed" },
          ],
        },
      });
    });
    const found = await findTargets([remote]);
    expect(found.servers).toBe(2);
    expect(found.silent).toEqual(["web-2"]);
    expect(found.targets).toHaveLength(1);
    expect(found.targets[0]).toMatchObject({ app: "shop", env: "production", live: { commit: "bbb" }, problem: null });
  });
});

describe("createPreview", () => {
  it("follows the job and says why it failed", async () => {
    vi.useFakeTimers();
    invoke
      .mockResolvedValueOnce({ job_id: "7" })
      .mockResolvedValueOnce({ status: "running" })
      .mockResolvedValueOnce({ status: "failed", output: "Cloning\n\u001b[31mNo space left\u001b[0m\n" });
    const target = { server: { id: "a" }, app: "shop" } as Target;
    const done = expect(createPreview(target, "feature/x")).rejects.toThrow("No space left");
    await vi.runAllTimersAsync();
    await done;
    expect(invoke.mock.calls[0][1]).toMatchObject({ method: "POST", path: "/apps/shop/previews", body: { branch: "feature/x" } });
    vi.useRealTimers();
  });
});
