<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { Check, ChevronsUpDown, Cloud, GitBranch, Plus, Search } from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import { humaniseAgo } from "@/lib/utils";

import type { Branch } from "../api";
import { onAsk } from "../lib/requests";
import { useBranches, withoutRemote } from "../lib/useBranches";
import { short } from "../lib/words";
import type { Repo } from "../useRepo";

/** Which branch is checked out, and the way to another one: type to find it, or
 *  to name a new one. */
const props = defineProps<{ repo: Repo }>();

const open = ref(false);
const words = ref("");
const at = ref(0);
const input = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);

const { local, remote, loading } = useBranches(props.repo);
const status = computed(() => props.repo.snapshot.value?.status ?? null);

/** Enough rows to find a branch; past that one types more. */
const MOST = 60;

type Row = { kind: "branch"; key: string; branch: Branch } | { kind: "new"; key: string; name: string };

const rows = computed((): Row[] => {
  const wanted = words.value.trim().toLowerCase();
  const matches = (b: Branch): boolean => b.name.toLowerCase().includes(wanted);
  const found = [...local.value, ...remote.value].filter(matches).slice(0, MOST);
  const name = words.value.trim().replace(/\s+/g, "-");
  const known = [...local.value, ...remote.value].some((b) => b.name === name || withoutRemote(b) === name);
  return [
    ...found.map((branch): Row => ({ kind: "branch", key: branch.name, branch })),
    ...(name && !known ? [{ kind: "new", key: "new", name } as const] : []),
  ];
});
const firstRemote = computed(() => rows.value.findIndex((r) => r.kind === "branch" && r.branch.remote));

watch(words, () => (at.value = 0));
watch(open, (now) => {
  if (!now) return;
  words.value = "";
  at.value = 0;
  void nextTick(() => input.value?.focus());
});

function move(by: number): void {
  at.value = (at.value + by + rows.value.length) % Math.max(1, rows.value.length);
  void nextTick(() => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
}

async function choose(row: Row | undefined): Promise<void> {
  if (!row) return;
  open.value = false;
  if (row.kind === "new") await props.repo.act({ do: "create_branch", name: row.name, switch: true });
  else if (!row.branch.current) await props.repo.act({ do: "switch", branch: row.branch.name });
}

onBeforeUnmount(onAsk("switch", () => (open.value = true)));
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        variant="outline"
        size="sm"
        class="max-w-[190px] justify-start gap-2 px-2.5 text-[12.5px] lg:max-w-[260px]"
        :disabled="repo.busy.value !== null"
        :title="status?.branch ? `Branch ${status.branch}` : 'A commit is checked out, not a branch'"
        data-testid="branch-switcher"
      >
        <GitBranch class="text-muted-foreground" />
        <span class="min-w-0 truncate font-mono text-[12px]">{{
          status?.branch ?? (status?.head ? short(status.head) : "…")
        }}</span>
        <ChevronsUpDown class="ml-auto !size-3.5 text-faint" />
      </Button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="6"
        class="z-50 flex w-[340px] flex-col border bg-popover text-popover-foreground animate-fade-in focus:outline-none"
        aria-label="Switch branch"
      >
        <label class="flex items-center gap-2 border-b px-3">
          <Search class="size-4 shrink-0 text-muted-foreground" />
          <input
            ref="input"
            v-model="words"
            class="h-10 w-full bg-transparent text-[13px] placeholder:text-faint focus-visible:outline-none"
            placeholder="Find a branch, or name a new one"
            aria-label="Find or create a branch"
            data-testid="branch-search"
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
            @keydown.enter.prevent="choose(rows[at])"
          />
        </label>
        <ul ref="list" class="scrollbar-slim max-h-[340px] overflow-y-auto py-1" role="listbox" aria-label="Branches">
          <template v-for="(row, index) in rows" :key="row.key">
            <li v-if="index === firstRemote" class="eyebrow px-3 pb-1 pt-3" role="presentation">Only on the remote</li>
            <li
              role="option"
              :aria-selected="index === at"
              class="flex cursor-pointer items-center gap-2 px-3 py-1.5"
              :class="index === at && 'bg-accent text-accent-foreground'"
              data-testid="branch-option"
              @mousemove="at = index"
              @click="choose(row)"
            >
              <template v-if="row.kind === 'branch'">
                <component
                  :is="row.branch.remote ? Cloud : Check"
                  class="size-3.5 shrink-0"
                  :class="row.branch.current ? 'text-brand' : row.branch.remote ? 'text-faint' : 'invisible'"
                />
                <span class="min-w-0 flex-1 truncate font-mono text-[12px]" :class="row.branch.current && 'font-semibold'">{{
                  row.branch.name
                }}</span>
                <span v-if="row.branch.ahead || row.branch.behind" class="shrink-0 font-mono text-[11px] text-muted-foreground">
                  <template v-if="row.branch.ahead">↑{{ row.branch.ahead }}</template>
                  <template v-if="row.branch.behind"> ↓{{ row.branch.behind }}</template>
                </span>
                <span class="shrink-0 text-[11px] text-faint">{{ humaniseAgo(row.branch.date) }}</span>
              </template>
              <template v-else>
                <Plus class="size-3.5 shrink-0 text-brand" />
                <span class="min-w-0 flex-1 truncate text-[12.5px]">
                  Create <span class="font-mono text-[12px] font-semibold">{{ row.name }}</span>
                  <span class="text-muted-foreground"> from {{ status?.branch ?? "here" }}</span>
                </span>
              </template>
            </li>
          </template>
          <li v-if="!rows.length" class="px-3 py-6 text-center text-[12.5px] text-muted-foreground">
            {{ loading ? "Reading the branches…" : "No branches yet. Make the first commit." }}
          </li>
        </ul>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
