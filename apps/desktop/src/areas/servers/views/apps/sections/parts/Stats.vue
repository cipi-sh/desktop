<script lang="ts">
import type { Tone } from "../../../../ui/Status.vue";

export interface Stat {
  label: string;
  value: string;
  /** What puts the number in its place: a limit, a second number. */
  note?: string;
  tone?: Tone;
  /** Against the period before. */
  change?: { text: string; good: boolean | null } | null;
}
</script>

<script setup lang="ts">
/** The numbers one looks for first, side by side. */
defineProps<{ items: readonly Stat[]; stale?: boolean }>();
</script>

<template>
  <dl class="grid grid-cols-2 overflow-hidden border bg-card transition-opacity md:grid-cols-[repeat(auto-fit,minmax(126px,1fr))]" :class="stale ? 'opacity-50' : ''">
    <div v-for="item in items" :key="item.label" class="-mb-px -mr-px min-w-0 border-b border-r px-3.5 py-3">
      <dt class="truncate text-xs text-muted-foreground">{{ item.label }}</dt>
      <dd class="mt-1 flex items-baseline gap-2">
        <span class="truncate font-display text-xl font-semibold leading-tight" :class="{ 'text-destructive': item.tone === 'bad', 'text-warning': item.tone === 'warn' }">{{ item.value }}</span>
        <span v-if="item.change" class="tnum shrink-0 text-xs font-medium" :class="item.change.good === null ? 'text-muted-foreground' : item.change.good ? 'text-brand' : 'text-destructive'">{{ item.change.text }}</span>
      </dd>
      <dd class="mt-0.5 min-h-4 text-xs leading-snug text-muted-foreground">{{ item.note }}</dd>
    </div>
  </dl>
</template>
