<script setup lang="ts">
import { computed } from "vue";

import Status, { type Tone } from "../../ui/Status.vue";
import type { App } from "./app";

/** Whether an app serves, or what is being done to it right now. */
const props = defineProps<{ app: App; working?: string | null }>();
const state = computed<{ tone: Tone; word: string }>(() =>
  props.app.suspended ? { tone: "warn", word: "Suspended" } : { tone: "ok", word: "Live" },
);
</script>

<template>
  <Status :tone="state.tone" :busy="!!working">{{ working ?? state.word }}</Status>
</template>
