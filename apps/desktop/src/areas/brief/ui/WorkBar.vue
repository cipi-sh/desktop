<script setup lang="ts">
import { computed } from "vue";

import { COLUMNS, countOf, saidCounts, type Status } from "@/areas/tasks/lib/task";

/** How far the work is, at a glance. */
const props = defineProps<{ work: readonly { status: Status }[] }>();
const counts = computed(() => countOf(props.work));
const FILL: Record<Status, string> = { done: "bg-live", review: "bg-warning/80", doing: "bg-info/80", backlog: "bg-secondary" };
const shown = computed(() => [...COLUMNS].reverse().filter((c) => counts.value[c.status]));
</script>

<template>
  <div class="flex h-2 w-full gap-px overflow-hidden" role="img" :aria-label="saidCounts(counts)" :title="saidCounts(counts)">
    <span v-for="c in shown" :key="c.status" :class="FILL[c.status]" :style="{ flexGrow: counts[c.status], flexBasis: 0 }" />
    <span v-if="!shown.length" class="flex-1 bg-secondary" />
  </div>
</template>
