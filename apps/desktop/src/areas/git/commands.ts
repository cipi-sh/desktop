import { Archive, ArrowDown, ArrowUp, Download, FolderPlus, GitBranch, GitCommitHorizontal, RefreshCw } from "lucide-vue-next";
import type { Component } from "vue";

import type { Command } from "@/lib/shortcuts/registry";

import { ask, type Request } from "./lib/requests";
import { tidyPath } from "./lib/words";
import { useRepositories } from "./store";
import { useRepo } from "./useRepo";

const GROUP = "Git";

/** What the palette can do here: open any repository, and act on the one that
 *  was open last. */
export function commands(): Command[] {
  const { repositories, find, current, load } = useRepositories();
  // The palette may open before the area did; the next time they are there.
  if (!repositories.value) void load();

  const open = (repositories.value ?? []).map((r): Command => ({
    id: `git.open.${r.id}`,
    title: r.name,
    detail: tidyPath(r.root),
    keywords: `repository git ${r.sites.join(" ")}`,
    group: GROUP,
    icon: GitBranch,
    scopes: ["main"],
    inPalette: true,
    onSearch: true,
    run: (ctx) => ctx.push(`/git/${r.id}`),
  }));

  const request = (id: string, title: string, icon: Component, what: Request, path: string, detail?: string): Command => ({
    id: `git.${id}`,
    title,
    detail,
    group: GROUP,
    icon,
    scopes: ["main"],
    inPalette: true,
    run: (ctx) => {
      ctx.push(path);
      ask(what);
    },
  });
  const add = [
    request("clone", "Clone a repository", Download, "clone", "/git"),
    request("add", "Add a repository folder", FolderPlus, "add", "/git"),
  ];

  const repository = current.value ? find(current.value) : undefined;
  if (!repository || repository.missing) return [...open, ...add];
  const home = `/git/${repository.id}`;
  const act = (what: "fetch" | "pull" | "push", title: string, icon: Component): Command => ({
    id: `git.${what}`,
    title,
    detail: repository.name,
    group: GROUP,
    icon,
    scopes: ["main"],
    inPalette: true,
    run: (ctx) => {
      ctx.push(home);
      void useRepo(repository.id).act({ do: what });
    },
  });
  return [
    request("commit", "Commit changes", GitCommitHorizontal, "commit", home, repository.name),
    act("pull", "Pull", ArrowDown),
    act("push", "Push", ArrowUp),
    act("fetch", "Fetch", RefreshCw),
    request("switch", "Switch branch", GitBranch, "switch", home, repository.name),
    { ...request("stash", "Stashes", Archive, "commit", home, repository.name), run: (ctx) => ctx.push(`${home}/stashes`) },
    ...add,
    ...open,
  ];
}
