<script setup lang="ts">
import { computed } from "vue";

/** How full something is. It turns amber, then red, where one should act. */
const props = withDefaults(defineProps<{ percent: number | null; warn?: number; bad?: number; label: string }>(), { warn: 75, bad: 90 });

const width = computed(() => Math.min(100, Math.max(0, props.percent ?? 0)));
const tone = computed(() => {
  if (props.percent === null) return "bg-faint/50";
  if (props.percent >= props.bad) return "bg-destructive";
  return props.percent >= props.warn ? "bg-warning" : "bg-brand";
});
</script>

<template>
  <div
    role="meter"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="percent === null ? undefined : Math.round(percent)"
    class="h-1.5 w-full bg-secondary"
  >
    <div class="h-full transition-[width] duration-500" :class="tone" :style="{ width: `${width}%` }" />
  </div>
</template>
