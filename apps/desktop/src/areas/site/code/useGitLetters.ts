import { computed, onUnmounted, ref, shallowRef, watch, type ComputedRef, type Ref } from "vue";

import { gitSnapshot, type Change, type Repository } from "@/areas/git/api";
import { useSiteCode } from "@/areas/git/lib/useSiteCode";

const EVERY_MS = 5000;

export interface GitLetters {
  repository: ComputedRef<Repository | null>;
  branch: Ref<string | null>;
  /** What changed since the last commit, by path in the site. */
  letters: Ref<Map<string, Change>>;
  refresh: () => Promise<void>;
}

/** What Git says of the files of a site, while the page is shown. */
export function useGitLetters(site: () => string, root: () => string | null): GitLetters {
  const { repository } = useSiteCode(site);
  const letters = shallowRef(new Map<string, Change>());
  const branch = ref<string | null>(null);
  /** The site may be a folder of the repository. */
  const prefix = computed(() => {
    const [repo, at] = [repository.value?.root, root()];
    return repo && at?.startsWith(`${repo}/`) ? `${at.slice(repo.length + 1)}/` : "";
  });

  async function refresh(): Promise<void> {
    const repo = repository.value;
    if (!repo) {
      letters.value = new Map();
      branch.value = null;
      return;
    }
    try {
      const { status } = await gitSnapshot(repo.id);
      const next = new Map<string, Change>();
      for (const file of status.files) {
        if (file.path.startsWith(prefix.value)) {
          next.set(file.path.slice(prefix.value.length).replace(/\/$/, ""), file.unstaged ?? file.staged ?? "modified");
        }
      }
      letters.value = next;
      branch.value = status.branch;
    } catch {
      // The letters are an extra.
    }
  }
  watch(repository, () => void refresh(), { immediate: true });
  const timer = setInterval(() => {
    if (!document.hidden) void refresh();
  }, EVERY_MS);
  onUnmounted(() => clearInterval(timer));
  return { repository, branch, letters, refresh };
}
