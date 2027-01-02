import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from "vue";

import { gitBranches, type Branch, type Repository, type Summary } from "../api";
import { useRepositories } from "../store";
import { findTargets, type Targets } from "./targets";

/**
 * The code of a local site, for the page of the site: its repository, and the
 * apps on the user's servers that are built from it. Everything here is an
 * extra, so what cannot be read is left out without a word.
 */
export interface SiteCode {
  repository: ComputedRef<Repository | null>;
  summary: ComputedRef<Summary | null>;
  /** Null until the servers answered, or when there is nothing to ask them. */
  targets: Ref<Targets | null>;
  branches: Ref<Branch[]>;
  /** True until all of the above is known. */
  reading: Ref<boolean>;
  refresh: () => Promise<void>;
}

/** Going through the sites must not ask the servers the same thing each time. */
const FRESH_MS = 60_000;
/** A site may be new since the list was read; a site without git always is. */
const LOOK_AGAIN_MS = 10_000;

interface Answer {
  at: number;
  remotes: string;
  targets: Targets;
  branches: Branch[];
}
const answers = new Map<string, Answer>();
let looked = 0;
let looking: Promise<void> | null = null;

export function useSiteCode(site: () => string | null): SiteCode {
  const { repositories, summaries, load, summarise } = useRepositories();
  const repository = computed(() => {
    const name = site();
    return (name && repositories.value?.find((r) => !r.missing && r.sites.includes(name))) || null;
  });
  const summary = computed(() => (repository.value && summaries.get(repository.value.id)) || null);
  const targets = shallowRef<Targets | null>(null);
  const branches = shallowRef<Branch[]>([]);
  const turn = ref(0);
  const reading = ref(true);

  async function read(again: boolean): Promise<void> {
    const mine = ++turn.value;
    reading.value = true;
    try {
      await readAs(mine, again);
    } finally {
      if (mine === turn.value) reading.value = false;
    }
  }

  async function readAs(mine: number, again: boolean): Promise<void> {
    targets.value = null;
    branches.value = [];
    if (!site()) return;
    if (!repository.value && Date.now() - looked > LOOK_AGAIN_MS) {
      looked = Date.now();
      looking = load().finally(() => (looking = null));
    }
    // Another reader may have asked already: without a wait there is nothing yet.
    if (!repository.value && looking) await looking;
    const repo = repository.value;
    if (!repo || mine !== turn.value) return;
    await summarise(repo.id);
    const remotes = summaries.get(repo.id)?.remotes ?? [];
    if (!remotes.length || mine !== turn.value) return;

    const asked = remotes.map((r) => r.normalized).join(" ");
    const known = answers.get(repo.id);
    if (!again && known?.remotes === asked && Date.now() - known.at < FRESH_MS) {
      targets.value = known.targets;
      branches.value = known.branches;
      return;
    }
    const answer = await Promise.all([findTargets(remotes), gitBranches(repo.id)]).catch(() => null);
    if (!answer) return;
    answers.set(repo.id, { at: Date.now(), remotes: asked, targets: answer[0], branches: answer[1] });
    if (mine !== turn.value) return;
    [targets.value, branches.value] = answer;
  }

  watch(site, () => void read(false), { immediate: true });
  return { repository, summary, targets, branches, reading, refresh: () => read(true) };
}

/** Test-only: forgets every answer. */
export function resetSiteCode(): void {
  answers.clear();
  looked = 0;
  looking = null;
}
