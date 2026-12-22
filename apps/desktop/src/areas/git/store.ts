import { computed, reactive, readonly, ref, shallowRef, type ComputedRef } from "vue";

import type { AreaSignal } from "@/areas/types";
import { sitesAndParked } from "@/ipc/client";

import { gitRepositories, gitSummary, type Repository, type Summary } from "./api";
import { problemOf, type Problem } from "./lib/problem";
import { hasUnpushed, many } from "./lib/words";

/**
 * The repositories as every screen sees them: one list for the whole window,
 * and what is known about each. The list itself is cheap; asking git about
 * each one is not, so that is done a few at a time and only while somebody
 * looks (see `useWatching`).
 */
const LAST_KEY = "cipi.git.last";
/** How many repositories are asked about at once. */
const AT_ONCE = 3;

const repositories = shallowRef<Repository[] | null>(null);
const problem = shallowRef<Problem | null>(null);
/** The daemon did not answer, so the sites' repositories are not in the list. */
const withoutSites = ref(false);
const summaries = reactive(new Map<string, Summary>());
const troubles = reactive(new Map<string, Problem>());
/** The repository on screen, or the last one that was. */
const current = ref<string | null>(localStorage.getItem(LAST_KEY));

let latest = 0;

/** Reads the list. When the daemon is down it has the added folders only. */
async function load(): Promise<void> {
  const mine = ++latest;
  let sites: { name: string; path: string }[] = [];
  let down = false;
  try {
    sites = (await sitesAndParked()).sites.map((s) => ({ name: s.name, path: s.document_root }));
  } catch {
    down = true;
  }
  try {
    const list = await gitRepositories(sites);
    if (mine !== latest) return;
    repositories.value = list;
    withoutSites.value = down;
    problem.value = null;
  } catch (e) {
    if (mine === latest) problem.value = problemOf(e);
  }
}

/** Asks git about one repository. */
async function summarise(id: string): Promise<void> {
  try {
    summaries.set(id, await gitSummary(id));
    troubles.delete(id);
  } catch (e) {
    summaries.delete(id);
    troubles.set(id, problemOf(e));
  }
}

let round: Promise<void> | null = null;
/** Every repository was asked about, so their sum means something. */
const counted = ref(false);

/** Asks git about every repository, a few at a time. Overlapping calls share
 *  one round. */
function summariseAll(): Promise<void> {
  round ??= (async () => {
    const waiting = (repositories.value ?? []).filter((r) => !r.missing).map((r) => r.id);
    const worker = async (): Promise<void> => {
      for (let id = waiting.shift(); id; id = waiting.shift()) await summarise(id);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    counted.value = true;
  })().finally(() => {
    round = null;
  });
  return round;
}

/** Reads the list and everything about it again. */
async function refresh(): Promise<void> {
  await load();
  await summariseAll();
}

/** Puts a repository in the list at once, and asks about it. */
function include(repository: Repository): void {
  const others = (repositories.value ?? []).filter((r) => r.id !== repository.id);
  const known = repositories.value?.find((r) => r.id === repository.id);
  repositories.value = [...others, { ...repository, sites: known?.sites ?? repository.sites }].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  void summarise(repository.id);
}

function remember(id: string): void {
  current.value = id;
  localStorage.setItem(LAST_KEY, id);
}

const fromSites = computed(() => (repositories.value ?? []).filter((r) => r.sites.length > 0));
const added = computed(() => (repositories.value ?? []).filter((r) => r.sites.length === 0));
const unpushed = computed(
  () => (repositories.value ?? []).filter((r) => summaries.has(r.id) && hasUnpushed(summaries.get(r.id)!)).length,
);

export function useRepositories() {
  return {
    repositories: readonly(repositories) as typeof repositories,
    problem: readonly(problem) as typeof problem,
    withoutSites: readonly(withoutSites),
    summaries,
    troubles,
    fromSites,
    added,
    current,
    find: (id: string): Repository | undefined => repositories.value?.find((r) => r.id === id),
    load,
    refresh,
    summarise,
    summariseAll,
    include,
    remember,
  };
}

/** The rail's mark. It costs nothing: it counts what the area already knows,
 *  so it stays empty until the area was opened. */
export function useGitSignal(): ComputedRef<AreaSignal | null> {
  return computed(() =>
    counted.value && unpushed.value
      ? {
          tone: "count",
          count: unpushed.value,
          title: `${many(unpushed.value, "repository", "repositories")} with commits to push`,
        }
      : null,
  );
}

/** Test-only: forgets everything. */
export function resetRepositories(): void {
  latest += 1;
  round = null;
  repositories.value = null;
  problem.value = null;
  withoutSites.value = false;
  counted.value = false;
  summaries.clear();
  troubles.clear();
  current.value = null;
}
