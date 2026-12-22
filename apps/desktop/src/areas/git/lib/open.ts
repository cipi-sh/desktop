import { useToast } from "@/composables/useToast";
import { loadIdes, useIdes } from "@/composables/useIdes";
import { getPreferredIde, openInEditor, openInTerminal, openPath } from "@/ipc/client";
import { resolveIde } from "@/lib/ideChoice";

import { gitOpenInIde, type Repository } from "../api";
import { problemOf } from "./problem";

const { installedIdes } = useIdes();

async function attempt(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (e) {
    useToast().error(problemOf(e).message);
  }
}

const inside = (repo: Repository, path?: string): string => (path ? `${repo.root}/${path}` : repo.root);

/** Opens the repository, or a file of it, in the editor chosen in Settings. */
export function openEditor(repo: Repository, path?: string): Promise<void> {
  return attempt(async () => {
    await loadIdes();
    const choice = resolveIde(null, await getPreferredIde(), installedIdes.value);
    if (choice.kind === "ide") await gitOpenInIde(repo.id, path ?? null, choice.id);
    else await openInEditor(inside(repo, path));
  });
}

export const openTerminal = (repo: Repository): Promise<void> => attempt(() => openInTerminal(repo.root));
export const reveal = (repo: Repository, path?: string): Promise<void> => attempt(() => openPath(inside(repo, path)));

export function copyText(text: string, what: string): Promise<void> {
  return attempt(async () => {
    await navigator.clipboard.writeText(text);
    useToast().success(`${what} copied`);
  });
}
