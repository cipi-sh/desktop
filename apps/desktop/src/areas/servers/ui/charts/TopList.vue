<script lang="ts">
export interface TopRow {
  key: string;
  label: string;
  value: number;
  /** A second number, or a word, in small beside the first. */
  aside?: string;
  /** In full, where the label is cut. */
  hint?: string;
}
</script>

<script setup lang="ts">
import { computed, ref } from "vue";

import "./charts.css";
import { INK, type Ink } from "./scale";

/** What comes most, first: paths, addresses, rules. The bar behind a row is its size next to the first. */
const props = withDefaults(
  defineProps<{ title: string; rows: readonly TopRow[]; unit?: string; empty?: string; ink?: Ink; mono?: boolean; show?: number; format?: (value: number) => string }>(),
  { unit: undefined, empty: "Nothing in this time.", ink: "green", show: 8, format: (value: number) => value.toLocaleString("en-US") },
);

const all = ref(false);
const top = computed(() => Math.max(1, ...props.rows.map((r) => r.value)));
const shown = computed(() => (all.value ? props.rows : props.rows.slice(0, props.show)));
</script>

<template>
  <section class="min-w-0">
    <header class="flex items-baseline gap-3 pb-2">
      <h4 class="min-w-0 flex-1 truncate text-[13px] font-semibold">{{ title }}</h4>
      <span v-if="unit && rows.length" class="text-xs text-muted-foreground">{{ unit }}</span>
      <slot name="action" />
    </header>
    <p v-if="!rows.length" class="border-t py-3 text-[13px] text-muted-foreground">{{ empty }}</p>
    <ol v-else class="space-y-px">
      <li v-for="row in shown" :key="row.key" class="group/row relative flex h-7 items-center gap-3 px-2 text-[13px]">
        <span class="absolute inset-y-0 left-0 opacity-[0.16]" :style="{ background: INK[ink], width: `${Math.max(0.5, (row.value / top) * 100)}%` }" aria-hidden="true" />
        <span class="selectable relative min-w-0 flex-1 truncate" :class="mono ? 'font-mono text-[12.5px]' : ''" :title="row.hint ?? row.label"><slot name="label" :row="row">{{ row.label }}</slot></span>
        <slot name="row-action" :row="row" />
        <span v-if="row.aside" class="tnum relative shrink-0 text-xs text-muted-foreground">{{ row.aside }}</span>
        <span class="tnum relative shrink-0 font-medium">{{ format(row.value) }}</span>
      </li>
    </ol>
    <button v-if="rows.length > show" type="button" class="mt-1.5 px-2 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" @click="all = !all">
      {{ all ? "Show fewer" : `Show all ${rows.length}` }}
    </button>
  </section>
</template>
