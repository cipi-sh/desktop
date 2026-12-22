<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";

import type { Repository } from "../api";
import { statesOf, tidyPath } from "../lib/words";
import { useRepositories } from "../store";

/** A repository in the sidebar: its name, a square for work in it, and what
 *  waits to go up or come down. */
const props = defineProps<{ repository: Repository }>();
const route = useRoute();
const { summaries, troubles } = useRepositories();

const active = computed(() => route.params.repo === props.repository.id);
const summary = computed(() => summaries.get(props.repository.id));
const trouble = computed(() => troubles.get(props.repository.id));

const square = computed(() => {
  if (props.repository.missing || trouble.value) return "bg-faint/50";
  if (!summary.value) return "";
  if (summary.value.conflicts) return "bg-destructive";
  return summary.value.changes || summary.value.operation ? "bg-warning" : "";
});
const title = computed(() => {
  const lines = [tidyPath(props.repository.root)];
  if (props.repository.missing) lines.push("The folder is gone");
  else if (trouble.value) lines.push(trouble.value.message);
  else if (summary.value) {
    lines.push([summary.value.branch ?? "No branch", ...statesOf(summary.value).map((s) => s.text)].join(", "));
  }
  return lines.join("\n");
});
const up = computed(() => (summary.value ? summary.value.ahead || summary.value.unpublished : 0));
</script>

<template>
  <RouterLink
    :to="`/git/${repository.id}`"
    class="flex h-[34px] items-center gap-2 border-l-[3px] pl-[17px] pr-4 text-[13.5px] transition-colors focus-visible:outline-offset-[-2px]"
    :class="
      active
        ? 'border-live bg-selected font-semibold text-foreground'
        : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground'
    "
    :title="title"
    :aria-current="active ? 'page' : undefined"
    data-testid="repo-link"
  >
    <span class="min-w-0 flex-1 truncate" :class="repository.missing && 'line-through'">{{ repository.name }}</span>
    <span v-if="up || summary?.behind" class="shrink-0 font-mono text-[11px] font-normal tabular-nums">
      <span v-if="up">↑{{ up }}</span>
      <span v-if="summary?.behind" class="ml-1">↓{{ summary.behind }}</span>
    </span>
    <span class="size-2 shrink-0" :class="square" aria-hidden="true" />
  </RouterLink>
</template>
