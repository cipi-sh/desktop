import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

import type { Action, Snapshot } from "../api";
import { resetRepositories } from "../store";
import { resetRepos, useRepo, type Repo } from "../useRepo";
import CommitBox from "./CommitBox.vue";

const snapshot = (more: Partial<Snapshot> = {}): Snapshot => ({
  status: {
    branch: "main",
    head: "a".repeat(40),
    upstream: null,
    upstream_gone: false,
    ahead: 0,
    behind: 0,
    stashes: 0,
    files: [],
    more: false,
  },
  operation: null,
  remotes: [],
  last: {
    hash: "a".repeat(40),
    parents: [],
    author: "Alex",
    email: "alex@example.com",
    date: 0,
    refs: [],
    subject: "Last one",
    body: "And why",
    committer: null,
  },
  pushed: false,
  default_branch: "main",
  identity: null,
  ...more,
});

let now: Snapshot;
let refuse: { code: string; message: string } | null;
const actions = (): Action[] => invoke.mock.calls.filter(([cmd]) => cmd === "git_act").map(([, args]) => args.action);

beforeEach(() => {
  resetRepos();
  resetRepositories();
  now = snapshot();
  refuse = null;
  invoke.mockReset().mockImplementation((cmd: string) => {
    if (cmd === "git_snapshot") return Promise.resolve(now);
    if (cmd !== "git_act") return Promise.resolve(null);
    return refuse ? Promise.reject(refuse) : Promise.resolve({ message: "Done", conflicts: false, link: null });
  });
});

async function show(staged: number, unstaged: number) {
  const repo: Repo = useRepo("shop");
  await repo.look();
  const box = mount(CommitBox, { props: { repo, staged, unstaged } });
  const button = () => box.get('[data-testid="commit-button"]');
  return { repo, box, button, subject: box.get<HTMLInputElement>('[data-testid="commit-subject"]') };
}

describe("CommitBox", () => {
  it("commits what is staged with Cmd+Enter, then starts clean", async () => {
    const { box, button, subject } = await show(2, 1);
    expect(button().text()).toBe("Commit 2 files");
    expect(button().attributes("disabled")).toBeDefined();
    await subject.setValue("  Add a cart ");
    await box.get("textarea").setValue("Because.\n");
    await subject.trigger("keydown", { key: "Enter", metaKey: true });
    await flushPromises();
    expect(actions()).toEqual([{ do: "commit", message: "Add a cart\n\nBecause.", amend: false }]);
    expect(subject.element.value).toBe("");
  });

  it("stages everything first when nothing is staged", async () => {
    const { box, button, subject } = await show(0, 3);
    expect(button().text()).toBe("Stage all and commit");
    await subject.setValue("Everything");
    await box.get("form").trigger("submit");
    await flushPromises();
    expect(actions().map((a) => a.do)).toEqual(["stage_all", "commit"]);
  });

  it("keeps the message when the commit is refused, and leaves the way out to the page", async () => {
    refuse = { code: "secret", message: "config/services.php holds what looks like a key." };
    const { repo, box, subject } = await show(1, 0);
    await subject.setValue("Add a key");
    await box.get("form").trigger("submit");
    await flushPromises();
    expect(subject.element.value).toBe("Add a key");
    expect(repo.failure.value?.problem.code).toBe("secret");
  });

  it("amends with the old message, and gives the unfinished one back", async () => {
    const { box, button, subject } = await show(1, 0);
    await subject.setValue("Half a message");
    await box.get('[data-testid="amend"]').trigger("change");
    expect(subject.element.value).toBe("Last one");
    expect(button().text()).toBe("Amend last commit");
    await box.get('[data-testid="amend"]').trigger("change");
    expect(subject.element.value).toBe("Half a message");
  });

  it("does not amend what others may have", async () => {
    now = snapshot({ pushed: true });
    const { box } = await show(1, 0);
    expect(box.get('[data-testid="amend"]').attributes("disabled")).toBeDefined();
  });

  it("finishes a merge with the message git prepared", async () => {
    now = snapshot({
      operation: { kind: "merge", branch: "main", other: "feature", step: null, message: "Merge branch 'feature'\n\nAll of it" },
    });
    const { box, button, subject } = await show(1, 0);
    expect(subject.element.value).toBe("Merge branch 'feature'");
    expect(button().text()).toBe("Finish the merge");
    await box.get("form").trigger("submit");
    await flushPromises();
    expect(actions()).toEqual([{ do: "continue", message: "Merge branch 'feature'\n\nAll of it" }]);
  });
});
