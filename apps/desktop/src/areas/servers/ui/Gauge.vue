<script setup lang="ts">
import Meter from "./Meter.vue";

/** How much of something is in use: the word, the figure, the bar, and what it is out of. */
defineProps<{ label: string; percent: number | null; detail?: string; warn?: number; bad?: number }>();
</script>

<template>
  <div class="min-w-0">
    <div class="mb-1.5 flex items-baseline justify-between gap-2">
      <span class="truncate text-xs text-muted-foreground">{{ label }}</span>
      <span class="font-mono text-[12.5px] font-medium tabular-nums">{{ percent === null ? "-" : `${Math.round(percent)}%` }}</span>
    </div>
    <Meter :percent="percent" :label="label" :warn="warn" :bad="bad" />
    <p v-if="detail !== undefined" class="mt-1 truncate font-mono text-[11px] text-faint">{{ detail || "\u00a0" }}</p>
  </div>
</template>
