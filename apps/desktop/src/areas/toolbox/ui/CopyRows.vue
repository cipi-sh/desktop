<script setup lang="ts">
import { Check, Copy } from "lucide-vue-next";
import { onUnmounted, ref } from "vue";

import { copyText } from "../lib/copy";

/**
 * Values to take one at a time. The whole row copies, so there is no small
 * target to hit, and each says so before it is pointed at.
 */
defineProps<{ rows: readonly { label: string; hint?: string; value: string }[]; label: string }>();

const copied = ref<number | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(timer));

async function copy(value: string, at: number): Promise<void> {
  if (!(await copyText(value))) return;
  copied.value = at;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = null), 1600);
}
</script>

<template>
  <ul class="divide-y border bg-card" :aria-label="label">
    <li v-for="(row, i) in rows" :key="`${i} ${row.label}`">
      <button
        type="button"
        class="group/row flex min-h-10 w-full items-center gap-4 px-4 py-1.5 text-left transition-colors hover:bg-muted focus-visible:outline-offset-[-2px]"
        :title="`Copy ${row.label}`"
        @click="copy(row.value, i)"
      >
        <span class="w-32 shrink-0 text-[13px] text-muted-foreground xl:w-40">
          {{ row.label }}
          <span v-if="row.hint" class="block text-[11px] leading-snug text-faint">{{ row.hint }}</span>
        </span>
        <span class="min-w-0 flex-1 font-mono text-[12.5px] leading-relaxed [font-feature-settings:'calt'_0] [overflow-wrap:anywhere]"><slot :row="row">{{ row.value }}</slot></span>
        <span class="flex w-[70px] shrink-0 items-center justify-end gap-1.5 text-xs transition-colors" :class="copied === i ? 'text-brand' : 'text-faint group-hover/row:text-foreground'">
          <component :is="copied === i ? Check : Copy" class="size-3.5" aria-hidden="true" />
          <span aria-live="polite">{{ copied === i ? "Copied" : "Copy" }}</span>
        </span>
      </button>
    </li>
  </ul>
</template>
