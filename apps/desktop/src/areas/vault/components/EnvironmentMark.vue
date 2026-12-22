<script setup lang="ts">
import type { Environment } from "../api";
import { ENVIRONMENTS } from "../kinds";

/** Which copy of a system an item is: production stands out. */
defineProps<{ environment: Environment }>();

const SQUARE: Record<Environment, string> = {
  none: "",
  production: "bg-destructive",
  staging: "bg-warning",
  development: "bg-faint/50",
};
</script>

<template>
  <span
    v-if="environment !== 'none'"
    class="inline-flex shrink-0 items-center gap-1.5 text-xs"
    :class="environment === 'production' ? 'font-medium text-foreground' : 'text-muted-foreground'"
  >
    <span class="size-2 shrink-0" :class="SQUARE[environment]" aria-hidden="true" />
    {{ ENVIRONMENTS[environment] }}
  </span>
</template>
