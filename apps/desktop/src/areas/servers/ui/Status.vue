<script lang="ts">
/** What a square means: fine, wants a look, broken, or nothing to say. */
export type Tone = "ok" | "warn" | "bad" | "idle";
export const SQUARE: Record<Tone, string> = { ok: "bg-live", warn: "bg-warning", bad: "bg-destructive", idle: "bg-faint/50" };
</script>

<script setup lang="ts">
/** A state: a small square and the word for it, never the colour alone. */
defineProps<{ tone: Tone; busy?: boolean }>();
</script>

<template>
  <span class="inline-flex min-w-0 items-center gap-2 text-[13px]">
    <span class="size-2 shrink-0" :class="[SQUARE[tone], busy ? 'animate-pulse' : '']" aria-hidden="true" />
    <span class="min-w-0 truncate" :class="{ 'text-destructive': tone === 'bad', 'text-warning': tone === 'warn', 'text-muted-foreground': tone === 'idle' }"><slot /></span>
  </span>
</template>
