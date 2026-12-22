<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { ArrowDown, Download, FolderPlus, GitBranch, RefreshCw, Search, TriangleAlert } from "lucide-vue-next";

import PageHeader from "@/components/PageHeader.vue";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import { useToast } from "@/composables/useToast";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { humaniseAgo } from "@/lib/utils";

import { gitAct, type Repository } from "../api";
import { addFolder } from "../lib/adding";
import { ask } from "../lib/requests";
import { problemOf } from "../lib/problem";
import { hasUnpushed, many, needsAttention, statesOf, tidyPath } from "../lib/words";
import { useRepositories } from "../store";

/** Every repository and where it stands: what waits first. */
const { repositories, problem, withoutSites, summaries, troubles, refresh, summarise } = useRepositories();
const router = useRouter();
const toast = useToast();

type Filter = "all" | "changed" | "push" | "pull";
const FILTER_KEY = "cipi.git.filter";
const kept = localStorage.getItem(FILTER_KEY) as Filter | null;
const filter = ref<Filter>(kept && ["all", "changed", "push", "pull"].includes(kept) ? kept : "all");
watch(filter, (now) => localStorage.setItem(FILTER_KEY, now));
const words = ref("");

const MATCHES: Record<Filter, (r: Repository) => boolean> = {
  all: () => true,
  changed: (r) => Boolean(summaries.get(r.id)?.changes || summaries.get(r.id)?.operation),
  push: (r) => summaries.has(r.id) && hasUnpushed(summaries.get(r.id)!),
  pull: (r) => (summaries.get(r.id)?.behind ?? 0) > 0,
};
const all = computed(() => repositories.value ?? []);
const count = (key: Filter): number => all.value.filter(MATCHES[key]).length;
const chips = computed(() => [
  { key: "all" as const, label: "All", count: count("all") },
  { key: "changed" as const, label: "With changes", count: count("changed") },
  { key: "push" as const, label: "To push", count: count("push") },
  { key: "pull" as const, label: "To pull", count: count("pull") },
]);

function weight(r: Repository): number {
  const summary = summaries.get(r.id);
  if (r.missing || troubles.has(r.id)) return 2;
  if (!summary) return 3;
  if (summary.conflicts || summary.operation) return 0;
  return needsAttention(summary) || summary.behind ? 1 : 3;
}
/** The order is made when the page opens and when the list or the filter
 *  changes, not on every poll: rows must not move under the pointer. */
const order = ref(new Map<string, number>());
const known = computed(() => all.value.length > 0 && all.value.every((r) => r.missing || summaries.has(r.id) || troubles.has(r.id)));
watch(
  [() => all.value.map((r) => r.id).join(), known, filter],
  () => {
    const sorted = [...all.value].sort((a, b) => weight(a) - weight(b) || a.name.localeCompare(b.name));
    order.value = new Map(sorted.map((r, i) => [r.id, i]));
  },
  { immediate: true },
);
const shown = computed(() => {
  const wanted = words.value.trim().toLowerCase();
  return all.value
    .filter((r) => MATCHES[filter.value](r) && `${r.name} ${r.root} ${summaries.get(r.id)?.branch ?? ""}`.toLowerCase().includes(wanted))
    .sort((a, b) => (order.value.get(a.id) ?? 0) - (order.value.get(b.id) ?? 0));
});

const fetching = ref<{ done: number; of: number } | null>(null);
/** Asks every remote what is new, a few at a time. */
async function fetchAll(): Promise<void> {
  const list = all.value.filter((r) => summaries.get(r.id)?.remotes.length);
  fetching.value = { done: 0, of: list.length };
  const failed: string[] = [];
  const waiting = [...list];
  const worker = async (): Promise<void> => {
    for (let r = waiting.shift(); r; r = waiting.shift()) {
      try {
        await gitAct(r.id, { do: "fetch" });
        await summarise(r.id);
      } catch (e) {
        failed.push(`${r.name}: ${problemOf(e).message}`);
      }
      if (fetching.value) fetching.value = { ...fetching.value, done: fetching.value.done + 1 };
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  fetching.value = null;
  if (failed.length) toast.error(`${many(failed.length, "repository", "repositories")} could not be fetched`, failed.slice(0, 3).join("\n"), 12_000);
  else toast.success("Everything is fetched");
}

const TONES = { ok: "bg-live", attention: "bg-warning", bad: "bg-destructive", idle: "bg-faint/50" };
const search = ref<HTMLInputElement | null>(null);
let unregister: (() => void) | null = null;
onMounted(() => {
  unregister = registerViewActions({ find: () => search.value?.focus(), create: () => ask("clone"), refresh: () => void refresh() });
});
onBeforeUnmount(() => unregister?.());

async function add(): Promise<void> {
  const repository = await addFolder();
  if (repository) await router.push(`/git/${repository.id}`);
}
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Repositories">
      <template #actions>
        <Button variant="outline" size="sm" @click="add"><FolderPlus /> Add a folder</Button>
        <Button size="sm" data-testid="clone" @click="ask('clone')"><Download /> Clone</Button>
      </template>
    </PageHeader>
    <AsyncState :loading="!repositories && !problem" :error="repositories ? null : problem?.message" pad="flex-1" @retry="refresh">
      <EmptyState
        v-if="!all.length"
        page
        :icon="GitBranch"
        :title="withoutSites ? 'The local environment is not running' : 'No repository yet'"
        :description="
          withoutSites
            ? 'The repositories of your sites appear when it runs. You can clone one, or add a folder, all the same.'
            : 'Sites whose folder is a git repository appear here by themselves. You can also clone one, or add a folder.'
        "
      />
      <div v-else class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto max-w-[1100px] px-6 py-5">
          <div class="flex flex-wrap items-center gap-2">
            <label class="relative min-w-[150px] max-w-[280px] flex-1">
              <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
              <input
                ref="search"
                v-model="words"
                type="search"
                class="h-8 w-full border bg-card pl-8 pr-2 text-[13px] placeholder:text-faint"
                placeholder="Find a repository"
                aria-label="Find a repository"
                @keydown.esc="words = ''"
              />
            </label>
            <FilterChips v-model="filter" :chips="chips" label="Filter repositories" />
            <span class="flex-1" />
            <Button
              variant="outline"
              size="sm"
              :disabled="fetching !== null"
              title="Ask every remote what is new"
              aria-label="Fetch all"
              @click="fetchAll"
            >
              <RefreshCw :class="fetching && 'animate-spin'" />
              <span class="tabular-nums" :class="!fetching && 'hidden lg:inline'">{{ fetching ? `${fetching.done}/${fetching.of}` : "Fetch all" }}</span>
            </Button>
          </div>
          <InfoBanner v-if="withoutSites" class="mt-4">
            The local environment is not running, so the repositories of your sites are not in this list.
          </InfoBanner>
          <ul v-if="shown.length" class="mt-4 divide-y border bg-card">
            <li v-for="r in shown" :key="r.id">
              <RouterLink
                :to="`/git/${r.id}`"
                class="flex min-h-[60px] items-center gap-4 px-4 py-2.5 hover:bg-secondary focus-visible:outline-offset-[-2px]"
                data-testid="repository-row"
              >
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[13.5px] font-semibold">{{ r.name }}</p>
                  <p class="mt-0.5 truncate font-mono text-[11.5px] text-muted-foreground">{{ tidyPath(r.root) }}</p>
                </div>
                <template v-if="r.missing || troubles.has(r.id)">
                  <p class="flex min-w-0 flex-[1.6] items-center gap-2 text-[12.5px] text-muted-foreground">
                    <TriangleAlert class="size-3.5 shrink-0 text-warning" />
                    <span class="truncate">{{ r.missing ? "The folder is gone" : troubles.get(r.id)?.message }}</span>
                  </p>
                </template>
                <template v-else-if="summaries.get(r.id)">
                  <div class="hidden min-w-0 flex-1 lg:block">
                    <p class="flex items-center gap-1.5 text-muted-foreground">
                      <GitBranch class="size-3.5 shrink-0" />
                      <span class="truncate font-mono text-[12px] text-foreground">{{ summaries.get(r.id)!.branch ?? "no branch" }}</span>
                    </p>
                    <p v-if="summaries.get(r.id)!.last" class="mt-0.5 truncate text-[11.5px] text-muted-foreground" :title="summaries.get(r.id)!.last!.subject">
                      {{ humaniseAgo(summaries.get(r.id)!.last!.date) }}: {{ summaries.get(r.id)!.last!.subject }}
                    </p>
                  </div>
                  <p class="flex w-[210px] shrink-0 flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                    <span v-for="state in statesOf(summaries.get(r.id)!)" :key="state.text" class="flex items-center gap-1.5">
                      <span class="size-2 shrink-0" :class="TONES[state.tone]" aria-hidden="true" /> {{ state.text }}
                    </span>
                  </p>
                </template>
                <span v-else class="h-3 w-[210px] shrink-0 animate-pulse bg-muted" />
              </RouterLink>
            </li>
          </ul>
          <EmptyState v-else class="mt-4" :icon="ArrowDown" title="No repository matches" :description="words ? `Nothing matches “${words}” here.` : 'Every repository is up to date in this respect.'">
            <Button
              variant="outline"
              size="sm"
              @click="
                words = '';
                filter = 'all';
              "
              >Show all repositories</Button
            >
          </EmptyState>
        </div>
      </div>
    </AsyncState>
  </div>
</template>
