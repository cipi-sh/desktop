import { computed, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from "vue";

import { gitBranches, type Branch } from "../api";
import type { Repo } from "../useRepo";
import { problemOf } from "./problem";

export interface UseBranches {
  branches: ShallowRef<Branch[]>;
  /** The ones here, the ones used last first. */
  local: ComputedRef<Branch[]>;
  /** The ones of a remote that have none here. */
  remote: ComputedRef<Branch[]>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
  load: () => Promise<void>;
}

/** The branches of a repository, read again when anything about it changed. */
export function useBranches(repo: Repo): UseBranches {
  const branches = shallowRef<Branch[]>([]);
  const loading = ref(true);
  const error = ref<string | null>(null);
  let latest = 0;

  async function load(): Promise<void> {
    const mine = ++latest;
    try {
      const found = await gitBranches(repo.id);
      if (mine !== latest) return;
      branches.value = found;
      error.value = null;
    } catch (e) {
      if (mine === latest) error.value = problemOf(e).message;
    } finally {
      if (mine === latest) loading.value = false;
    }
  }
  watch(repo.snapshot, () => void load(), { immediate: true });

  const local = computed(() => branches.value.filter((b) => !b.remote));
  const remote = computed(() => {
    const followed = new Set(local.value.flatMap((b) => [b.upstream, b.name]));
    return branches.value.filter((b) => b.remote && !followed.has(b.name) && !followed.has(withoutRemote(b)));
  });
  return { branches, local, remote, loading, error, load };
}

/** `origin/feature/x` as `feature/x`. */
export const withoutRemote = (branch: Branch): string =>
  branch.remote ? branch.name.slice(branch.remote.length + 1) : branch.name;
