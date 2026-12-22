<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";

import { duration } from "../lib/format";

/** How long something has run: counted here until it ends. */
const props = defineProps<{ from: number; to: number | null }>();
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onUnmounted(() => clearInterval(timer));
const seconds = computed(() => Math.round(((props.to ?? now.value) - props.from) / 1000));
</script>

<template>
  <span class="font-mono tabular-nums">{{ duration(seconds) }}</span>
</template>
