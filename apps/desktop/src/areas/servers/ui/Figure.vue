<script setup lang="ts">
import type { Tone } from "./Status.vue";

/** One figure worth a glance, with what it counts. A row of them opens a page: see `Figures`. */
defineProps<{ label: string; value: string | number | null; of?: string | number; note?: string; tone?: Tone }>();
</script>

<template>
  <div class="min-w-0 border-b border-r bg-card px-5 py-4">
    <p class="truncate text-xs text-muted-foreground">{{ label }}</p>
    <p class="mt-1 font-display text-[22px] font-semibold leading-tight tabular-nums" :class="{ 'text-destructive': tone === 'bad', 'text-warning': tone === 'warn' }">
      <slot>{{ value ?? "-" }}</slot><span v-if="of !== undefined" class="text-sm font-normal text-faint"> / {{ of }}</span>
    </p>
    <p v-if="note || $slots.note" class="mt-1 truncate text-xs text-muted-foreground" :title="note"><slot name="note">{{ note }}</slot></p>
  </div>
</template>
