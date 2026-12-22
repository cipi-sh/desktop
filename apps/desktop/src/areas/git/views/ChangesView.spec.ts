import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

import type { Action, FileDiff, Snapshot, WorkFile } from "../api";
import { resetRepositories } from "../store";
import { resetRepos, useRepo } from "../useRepo";
import ChangesView from "./ChangesView.vue";

Element.prototype.scrollIntoView = () => {};

const file = (path: string, more: Partial<WorkFile> = {}): WorkFile => ({
  path,
  from: null,
  staged: null,
  unstaged: "modified",
  conflict: null,
  submodule: false,
  ...more,
});
const diff = (path: string): FileDiff => ({
  path,
  from: null,
  change: "modified",
  mode: null,
  binary: false,
  added: 1,
  removed: 0,
  hunks: [{ old_start: 1, old_lines: 0, new_start: 1, new_lines: 1, heading: "", lines: [{ kind: "added", text: "x" }] }],
  cut: false,
  digest: `digest of ${path}`,
});

let files: WorkFile[];
const actions = (): Action[] => invoke.mock.calls.filter(([cmd]) => cmd === "git_act").map(([, args]) => args.action);

beforeEach(() => {
  localStorage.clear();
  resetRepos();
  resetRepositories();
  files = [file("app/A.php"), file("app/B.php"), file("new.txt", { unstaged: "untracked" })];
  invoke.mockReset().mockImplementation((cmd: string, args: { options: { paths: string[] }; action: Action }) => {
    if (cmd === "git_snapshot") {
      const status = { branch: "main", head: "a", upstream: null, upstream_gone: false, ahead: 0, behind: 0, stashes: 0, files, more: false };
      const now: Snapshot = { status, operation: null, remotes: [], last: null, pushed: false, default_branch: "main", identity: null };
      return Promise.resolve(structuredClone(now));
    }
    if (cmd === "git_diff") return Promise.resolve([diff(args.options.paths[0])]);
    if (cmd !== "git_act") return Promise.resolve(null);
    const { action } = args;
    if (action.do === "stage") {
      files = files.map((f) => (action.paths.includes(f.path) ? { ...f, staged: f.unstaged, unstaged: null } : f));
    }
    return Promise.resolve({ message: "Done", conflicts: false, link: null });
  });
});

async function show() {
  const repo = useRepo("shop");
  await repo.look();
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:any(.*)*", component: { template: "<i />" } }] });
  const repository = { id: "shop", name: "shop", root: "/Users/dev/Sites/shop", sites: [], added: true, missing: false };
  const view = mount(ChangesView, { props: { repo, repository }, global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
  const list = view.get('[data-testid="file-list"]');
  const chosen = () => view.findAll('[role="option"][aria-selected="true"]').map((o) => o.attributes("data-key"));
  return { view, list, chosen };
}

describe("ChangesView", () => {
  it("goes through the files with the keys, staging one after the other", async () => {
    const { view, list, chosen } = await show();
    expect(chosen()).toEqual(["unstaged:app/A.php"]);
    await list.trigger("keydown", { key: " " });
    await flushPromises();
    expect(actions()).toEqual([{ do: "stage", paths: ["app/A.php"] }]);
    expect(chosen()).toEqual(["unstaged:app/B.php"]);
    await list.trigger("keydown", { key: "ArrowDown", shiftKey: true });
    await list.trigger("keydown", { key: " " });
    await flushPromises();
    expect(actions()[1]).toEqual({ do: "stage", paths: ["app/B.php", "new.txt"] });
    expect(view.text()).toContain("Everything is staged.");
    view.unmount();
  });

  it("discards only after a yes, and names what is lost", async () => {
    const { view, list } = await show();
    await list.trigger("keydown", { key: "Backspace" });
    const dialog = () => document.querySelector('[role="alertdialog"]');
    expect(dialog()?.textContent).toContain("Discard the changes of A.php?");
    expect(actions()).toEqual([]);
    [...dialog()!.querySelectorAll("button")].find((b) => b.textContent?.includes("Discard"))!.click();
    await flushPromises();
    expect(actions()).toEqual([{ do: "discard", paths: ["app/A.php"] }]);
    view.unmount();
  });

  it("stages a hunk of the very diff on screen", async () => {
    const { view } = await show();
    await view.get('[data-testid="stage-hunk"]').trigger("click");
    await flushPromises();
    expect(actions()).toEqual([
      { do: "pick", paths: ["app/A.php"], pick: "stage", digest: "digest of app/A.php", context: 3, parts: [{ hunk: 0 }] },
    ]);
    view.unmount();
  });

  it("stages only what the filter shows", async () => {
    const { view } = await show();
    await view.get('input[type="search"]').setValue("app");
    await view.get('[data-testid="unstaged-all"]').trigger("click");
    await flushPromises();
    expect(actions()).toEqual([{ do: "stage", paths: ["app/A.php", "app/B.php"] }]);
    view.unmount();
  });
});
