<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowUp, FileClock, Search, X } from "lucide-vue-next";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { humaniseAgo } from "@/lib/utils";

import { gitLog, type Commit, type LogQuery } from "../api";
import CommitPane from "../components/CommitPane.vue";
import CommitRefs from "../components/CommitRefs.vue";
import { problemOf } from "../lib/problem";
import { splitSearch } from "../lib/search";
import { short, splitPath } from "../lib/words";
import type { Repo } from "../useRepo";

/** The commits of a branch or of one file, and the chosen one beside them. */
const props = defineProps<{ repo: Repo }>();
const route = useRoute();
const router = useRouter();

const PAGE = 50;
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const from = computed(() => text(route.query.from));
const path = computed(() => text(route.query.path));
const chosen = computed(() => text(route.query.commit) ?? commits.value[0]?.hash ?? null);

const words = ref("");
const commits = shallowRef<Commit[]>([]);
const unpushed = shallowRef(new Set<string>());
const more = ref(false);
const loading = ref(true);
const adding = ref(false);
const error = ref<string | null>(null);

function query(skip: number, limit: number): LogQuery {
  return { from: from.value, path: path.value, ...splitSearch(words.value), skip, limit };
}

let latest = 0;
/** Reads as many commits again as are on screen. */
async function load(): Promise<void> {
  const mine = ++latest;
  try {
    const page = await gitLog(props.repo.id, query(0, Math.max(PAGE, commits.value.length)));
    if (mine !== latest) return;
    commits.value = page.commits;
    unpushed.value = new Set(page.unpushed);
    more.value = page.more;
    error.value = null;
  } catch (e) {
    if (mine === latest) error.value = problemOf(e).message;
  } finally {
    if (mine === latest) loading.value = false;
  }
}

async function loadMore(): Promise<void> {
  if (!more.value || adding.value) return;
  adding.value = true;
  const mine = latest;
  try {
    const page = await gitLog(props.repo.id, query(commits.value.length, PAGE));
    if (mine !== latest) return;
    commits.value = [...commits.value, ...page.commits];
    unpushed.value = new Set([...unpushed.value, ...page.unpushed]);
    more.value = page.more;
  } catch (e) {
    error.value = problemOf(e).message;
  } finally {
    adding.value = false;
  }
}

function begin(): void {
  commits.value = [];
  loading.value = true;
  void load();
}
watch([from, path], begin, { immediate: true });
let typing: ReturnType<typeof setTimeout> | undefined;
watch(words, () => {
  clearTimeout(typing);
  typing = setTimeout(begin, 250);
});
watch(
  () => [props.repo.snapshot.value?.status.head, props.repo.snapshot.value?.status.ahead, props.repo.snapshot.value?.status.branch],
  () => void load(),
);

function choose(hash: string): void {
  void router.replace({ query: { ...route.query, commit: hash } });
}
function without(key: "from" | "path"): void {
  void router.replace({ query: { ...route.query, [key]: undefined, commit: undefined } });
}

const list = ref<HTMLElement | null>(null);
const search = ref<HTMLInputElement | null>(null);
defineExpose({ find: () => search.value?.focus() });

function move(by: number): void {
  const at = commits.value.findIndex((c) => c.hash === chosen.value);
  const next = commits.value[Math.max(0, at + by)];
  if (!next) return;
  choose(next.hash);
  void nextTick(() => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
}

function onScroll(event: Event): void {
  const el = event.target as HTMLElement;
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 400) void loadMore();
}

const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
/** The day a commit is the first of, for a heading over it. */
function heading(index: number): string | null {
  const now = day.format(commits.value[index].date * 1000);
  const before = commits.value[index - 1];
  return before && day.format(before.date * 1000) === now ? null : now;
}
</script>

<template>
  <div class="flex min-h-0 flex-1">
    <div class="flex w-[280px] shrink-0 flex-col border-r bg-card lg:w-[340px] xl:w-[400px]">
      <div class="shrink-0 border-b px-3 py-2.5">
        <label class="relative block">
          <Search class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <input
            ref="search"
            v-model="words"
            type="search"
            class="h-7 w-full border bg-background pl-7 pr-2 text-[12.5px] placeholder:text-faint"
            placeholder="Search messages, or author:name"
            aria-label="Search commits"
            data-testid="history-search"
            @keydown.esc="words = ''"
            @keydown.down.prevent="list?.focus()"
          />
        </label>
        <div v-if="from || path" class="mt-2 flex flex-wrap gap-1.5">
          <button
            v-for="(value, key) in { from, path }"
            v-show="value"
            :key="key"
            type="button"
            class="inline-flex h-6 max-w-full items-center gap-1.5 border border-brand/50 bg-selected px-2 text-[12px]"
            :title="`Stop filtering by ${value}`"
            @click="without(key)"
          >
            <span class="text-muted-foreground">{{ key === "from" ? "Branch" : "File" }}</span>
            <span class="min-w-0 truncate font-mono text-[11.5px]">{{ key === "path" && value ? splitPath(value).name : value }}</span>
            <X class="size-3 shrink-0" />
          </button>
        </div>
      </div>
      <div
        ref="list"
        class="group/list scrollbar-slim min-h-0 flex-1 overflow-y-auto pb-3 focus-visible:outline-none"
        tabindex="0"
        role="listbox"
        aria-label="Commits"
        @scroll.passive="onScroll"
        @keydown.self.down.prevent="move(1)"
        @keydown.self.up.prevent="move(-1)"
      >
        <AsyncState :loading="loading" :error="error" :empty="!commits.length" @retry="begin">
          <template #empty>
            <p class="px-6 py-10 text-center text-[13px] text-muted-foreground">
              <template v-if="words">No commit matches “{{ words }}”.</template>
              <template v-else-if="path">No commit changed this file.</template>
              <template v-else>There is no commit yet.</template>
            </p>
          </template>
          <template v-for="(commit, index) in commits" :key="commit.hash">
            <p v-if="heading(index)" class="eyebrow px-4 pb-1.5 pt-4" role="presentation">{{ heading(index) }}</p>
            <button
              type="button"
              role="option"
              tabindex="-1"
              class="block w-full border-l-[3px] py-2 pl-[13px] pr-3 text-left"
              :class="
                commit.hash === chosen
                  ? 'border-live bg-selected group-focus-visible/list:outline group-focus-visible/list:outline-2 group-focus-visible/list:-outline-offset-2 group-focus-visible/list:outline-ring'
                  : 'border-transparent hover:bg-secondary'
              "
              :aria-selected="commit.hash === chosen"
              data-testid="commit-row"
              @click="choose(commit.hash)"
            >
              <span class="flex items-baseline gap-2">
                <span class="min-w-0 flex-1 truncate text-[13px] font-medium" :title="commit.subject">{{ commit.subject }}</span>
                <ArrowUp v-if="unpushed.has(commit.hash)" class="size-3 shrink-0 self-center text-warning" aria-label="Not pushed yet">
                  <title>Not pushed yet</title>
                </ArrowUp>
              </span>
              <span class="mt-0.5 flex items-baseline gap-2 text-[11.5px] text-muted-foreground">
                <span class="min-w-0 flex-1 truncate">{{ commit.author }}, {{ humaniseAgo(commit.date) }}</span>
                <span class="shrink-0 font-mono text-[11px] text-faint">{{ short(commit.hash) }}</span>
              </span>
              <CommitRefs :refs="commit.refs" class="mt-1.5" />
            </button>
          </template>
          <div v-if="more" class="flex h-14 items-center justify-center">
            <Spinner v-if="adding" class="size-4" />
            <Button v-else variant="ghost" size="sm" @click="loadMore">Show older commits</Button>
          </div>
        </AsyncState>
      </div>
    </div>
    <CommitPane v-if="chosen" :repo="repo" :hash="chosen" @go="choose" />
    <EmptyState v-else-if="!loading" page :icon="FileClock" title="Nothing to show" />
    <div v-else class="flex-1 bg-card" />
  </div>
</template>
