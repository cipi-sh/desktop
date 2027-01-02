<script setup lang="ts">
import { computed, ref } from "vue";

import type { Frame } from "../api";

/** How the site got there, the last call first. What the packages did in
 *  between is folded: what matters is in the code of the site. */
const props = defineProps<{ stack: readonly Frame[] }>();
defineEmits<{ open: [frame: Frame] }>();

interface Part {
  at: number;
  ours: boolean;
  frames: Frame[];
}
const parts = computed(() => {
  const out: Part[] = [];
  props.stack.forEach((f, i) => {
    const last = out[out.length - 1];
    if (last && !f.ours && !last.ours) last.frames.push(f);
    else out.push({ at: i, ours: f.ours, frames: [f] });
  });
  return out;
});
const open = ref(new Set<number>());
const toggle = (at: number): void => {
  const next = new Set(open.value);
  if (!next.delete(at)) next.add(at);
  open.value = next;
};
const folded = (p: Part): boolean => !p.ours && p.frames.length > 1 && !open.value.has(p.at);
</script>

<template>
  <ol class="divide-y border font-mono text-[12px]">
    <template v-for="p in parts" :key="p.at">
      <li v-if="folded(p)"><button type="button" class="w-full px-3 py-1.5 text-left font-sans text-[12.5px] text-muted-foreground hover:bg-accent/50" @click="toggle(p.at)">{{ p.frames.length }} steps in the packages</button></li>
      <li v-for="(f, i) in folded(p) ? [] : p.frames" :key="i">
        <button v-if="f.ours" type="button" class="flex w-full min-w-0 flex-col gap-0.5 bg-selected/40 px-3 py-1.5 text-left hover:bg-selected" :title="`Open ${f.file} at line ${f.line}`" @click="$emit('open', f)"><span class="break-all font-medium">{{ f.file }}<span class="text-muted-foreground">:{{ f.line }}</span></span><span v-if="f.call" class="w-full truncate text-muted-foreground">{{ f.call }}</span></button>
        <div v-else class="flex min-w-0 flex-col gap-0.5 px-3 py-1.5 text-muted-foreground"><span class="break-all">{{ f.file }}:{{ f.line }}</span><span v-if="f.call" class="w-full truncate text-faint">{{ f.call }}</span></div>
      </li>
    </template>
  </ol>
</template>
