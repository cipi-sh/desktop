<script setup lang="ts">
import { computed } from "vue";

import type { Spot } from "./engineApi";

/** A line of a file, with what is looked for in it. */
const props = defineProps<{ spot: Spot; maybe?: boolean; number?: boolean }>();
const parts = computed(() => {
  const { text, column, length } = props.spot;
  const space = text.length - text.trimStart().length;
  const from = Math.max(space, column - 1);
  // What is before is cut when the name would be out of sight.
  const start = from - space > 18 ? from - 12 : space;
  return { before: (start > space ? "…" : "") + text.slice(start, from), now: text.slice(from, from + length), after: text.slice(from + length, from + length + 160) };
});
</script>

<template>
  <span v-if="number" class="w-8 shrink-0 text-right font-mono text-[11px] text-faint">{{ spot.line }}</span>
  <span class="min-w-0 truncate font-mono text-[12px]" :class="maybe && 'opacity-60'">{{ parts.before }}<mark class="bg-live/30 text-foreground">{{ parts.now }}</mark>{{ parts.after }}</span>
</template>
