<script setup lang="ts">
import { computed, ref } from "vue";

import "./charts.css";
import { INK, type Ink } from "./scale";
import { useWidth } from "./useWidth";

/** The shape of the last hours beside a number. It has no axis: the number says how much, this says which way. */
const props = withDefaults(defineProps<{ values: readonly (number | null)[]; ink?: Ink; height?: number; label?: string }>(), { ink: "green", height: 28, label: undefined });

const box = ref<HTMLElement | null>(null);
const width = useWidth(box, 120);
const path = computed(() => {
  const top = Math.max(...props.values.map((v) => v ?? 0), 0) || 1;
  const gap = width.value / Math.max(1, props.values.length - 1);
  let pen = "M";
  return props.values
    .map((value, i) => {
      if (value === null) {
        pen = "M";
        return "";
      }
      const step = `${pen}${(i * gap).toFixed(1)} ${(props.height - 1.5 - (value / top) * (props.height - 3)).toFixed(1)}`;
      pen = "L";
      return step;
    })
    .join("");
});
</script>

<template>
  <div ref="box" class="relative w-full overflow-hidden" :style="{ height: `${height}px` }" :role="label ? 'img' : undefined" :aria-label="label" :aria-hidden="label ? undefined : true">
    <svg :width="width" :height="height" class="absolute left-0 top-0" aria-hidden="true">
      <path v-if="path" :d="path" fill="none" :stroke="INK[ink]" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  </div>
</template>
