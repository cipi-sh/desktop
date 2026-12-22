<script setup lang="ts">
import type { Environment } from "@/areas/vault/api";
import { cn } from "@/lib/utils";

/** Which environment a server is, as a square and a word. Nothing for none. */
defineProps<{ environment: Environment; /** Only the square, with the word as its title. */ square?: boolean }>();

const MARKS = {
  production: { label: "Production", square: "bg-destructive", text: "text-destructive" },
  staging: { label: "Staging", square: "bg-warning", text: "text-warning" },
  development: { label: "Development", square: "bg-faint/50", text: "text-muted-foreground" },
} as const;
</script>

<template>
  <span
    v-if="environment !== 'none'"
    :class="cn('inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold', MARKS[environment].text)"
    :title="square ? MARKS[environment].label : undefined"
  >
    <span :class="cn('size-2', MARKS[environment].square)" aria-hidden="true" />
    <span :class="square ? 'sr-only' : ''">{{ MARKS[environment].label }}</span>
  </span>
</template>
