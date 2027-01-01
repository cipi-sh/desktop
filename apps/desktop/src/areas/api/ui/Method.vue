<script setup lang="ts">
import { computed } from "vue";

/** A method, in the colour of what it does. */
const props = defineProps<{ method: string }>();
const SHORT: Record<string, string> = { DELETE: "DEL", OPTIONS: "OPT", PATCH: "PATCH" };
const tone = computed(() => ({ GET: "text-info", POST: "text-success", PUT: "text-warning", PATCH: "text-warning", DELETE: "text-destructive" })[props.method] ?? "text-muted-foreground");
</script>

<template>
  <span class="inline-block w-10 shrink-0 font-mono text-[10.5px] font-bold" :class="tone">{{ SHORT[method] ?? method }}</span>
</template>
