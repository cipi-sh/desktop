<script setup lang="ts">
import { computed } from "vue";

/** A secret spelled out: digits and symbols are coloured, so `l` and `1` or
 *  `O` and `0` are told apart when it has to be typed by hand. */
const props = defineProps<{ text: string }>();

const runs = computed(() => {
  const out: { tone: string; text: string }[] = [];
  for (const char of props.text) {
    const tone = /\p{L}|\s/u.test(char) ? "" : /\p{N}/u.test(char) ? "text-info" : "text-warning";
    const last = out[out.length - 1];
    if (last?.tone === tone) last.text += char;
    else out.push({ tone, text: char });
  }
  return out;
});
</script>

<template>
  <span class="selectable whitespace-pre-wrap break-all font-mono"
    ><span v-for="(run, n) in runs" :key="n" :class="run.tone">{{ run.text }}</span></span
  >
</template>
