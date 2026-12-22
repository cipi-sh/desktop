<script setup lang="ts">
import { computed } from "vue";

import "./charts.css";
import { INK, type Ink } from "./scale";

/** One whole in its parts: the answers of an app by status, the reasons of a refusal. Every part is named with its share. */
const props = withDefaults(defineProps<{ parts: readonly { key: string; label: string; value: number; ink: Ink }[]; label: string; format?: (value: number) => string }>(), {
  format: (value: number) => value.toLocaleString("en-US"),
});

const total = computed(() => props.parts.reduce((sum, p) => sum + p.value, 0));
const shown = computed(() =>
  props.parts.map((p) => {
    const share = total.value ? (p.value / total.value) * 100 : 0;
    const digits = share >= 10 || share === 0 ? 0 : share >= 0.1 ? 1 : 2;
    return { ...p, share, text: share > 0 && share < 0.01 ? "<0.01%" : `${share.toFixed(digits)}%` };
  }),
);
</script>

<template>
  <div role="group" :aria-label="label">
    <div class="flex h-2 gap-[2px] bg-secondary" aria-hidden="true">
      <span v-for="p in shown.filter((s) => s.value > 0)" :key="p.key" :style="{ background: INK[p.ink], flexGrow: p.value, flexBasis: '2px' }" />
    </div>
    <ul class="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
      <li v-for="p in shown" :key="p.key" class="flex items-center gap-2" :class="p.value ? '' : 'text-faint'">
        <span class="size-2 shrink-0" :style="{ background: p.value ? INK[p.ink] : 'hsl(var(--secondary))' }" aria-hidden="true" />
        <span>{{ p.label }}</span>
        <span class="tnum font-semibold">{{ format(p.value) }}</span>
        <span class="tnum text-xs text-muted-foreground">{{ p.text }}</span>
      </li>
    </ul>
  </div>
</template>
