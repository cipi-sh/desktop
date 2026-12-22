import { beforeEach, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { resetRepositories, useGitSignal, useRepositories } from "./store";

const repo = (id: string) => ({ id, name: id, root: `/code/${id}`, sites: [], added: true, missing: false });

beforeEach(() => {
  resetRepositories();
  invoke.mockReset().mockImplementation(async (cmd: string) => {
    if (cmd === "git_repositories") return [repo("a"), repo("b")];
    if (cmd === "git_summary") return { ahead: 1, unpublished: 0 };
    return { type: "sites", sites: [], parked: [] };
  });
});

it("marks the rail once every repository was asked about, not after the first", async () => {
  const { load, summarise, summariseAll } = useRepositories();
  const signal = useGitSignal();
  await load();
  await summarise("a");
  expect(signal.value).toBeNull();
  await summariseAll();
  expect(signal.value).toMatchObject({ tone: "count", count: 2, title: "2 repositories with commits to push" });
});
