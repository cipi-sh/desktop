<script setup lang="ts">
import type { Environment } from "../api";
import { ENVIRONMENT_TONE, environmentLabel } from "./engines";

/** Which copy a connection is: a square and a word. Production is a filled
 *  label, so it is not taken for the others. */
defineProps<{ environment: Environment }>();
</script>

<template>
  <span
    v-if="environment === 'production'"
    class="inline-flex h-5 shrink-0 items-center bg-destructive px-1.5 text-[11px] font-semibold text-destructive-foreground"
    >Production</span
  >
  <span v-else-if="environment !== 'none'" class="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
    <span :class="['size-2', ENVIRONMENT_TONE[environment]]" aria-hidden="true" />{{ environmentLabel(environment) }}
  </span>
</template>
