<script setup lang="ts">
import type { Change } from "../api";
import { CHANGES } from "../lib/words";

/** The letter Git clients write for a change, with its word for who cannot see
 *  the colour. */
defineProps<{ change: Change }>();
</script>

<template>
  <span
    class="w-3.5 shrink-0 text-center font-mono text-[11px] font-semibold"
    :class="CHANGES[change].tone"
    :title="CHANGES[change].word"
  >
    <span aria-hidden="true">{{ CHANGES[change].letter }}</span>
    <span class="sr-only">{{ CHANGES[change].word }}</span>
  </span>
</template>
