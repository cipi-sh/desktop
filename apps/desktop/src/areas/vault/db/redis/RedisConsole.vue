<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";

import { cn } from "@/lib/utils";

import { redisComplete, type ConsoleLine } from "../api";
import type { Workspace } from "../workspace";
import { redisSpace, send } from "./store";

/** Redis commands and their answers, as in redis-cli. Tab completes, the
 *  arrows go through what was typed. */
const props = defineProps<{ ws: Workspace }>();

const space = computed(() => redisSpace(props.ws));
const line = ref("");
const field = ref<HTMLInputElement | null>(null);
const out = ref<HTMLElement | null>(null);
const offers = ref<string[]>([]);
let back = 0;

const toEnd = (): void => void nextTick(() => out.value?.scrollTo?.({ top: out.value.scrollHeight }));
watch(() => space.value.console.length, toEnd);
onMounted(() => {
  toEnd();
  field.value?.focus();
});

async function submit(): Promise<void> {
  const text = line.value;
  if (!text.trim()) return;
  if (text.trim().toLowerCase() === "clear") {
    space.value.console = [];
    line.value = "";
    return;
  }
  line.value = "";
  offers.value = [];
  back = 0;
  await send(props.ws, text);
  await nextTick();
  field.value?.focus();
}
watch(line, async (text) => {
  if (!text || /\s/.test(text)) {
    offers.value = [];
    return;
  }
  const found = await redisComplete(text).catch(() => []);
  if (line.value === text) offers.value = found.filter((f) => f.toLowerCase() !== text.toLowerCase()).slice(0, 8);
});
function onKey(event: KeyboardEvent): void {
  const { typed } = space.value;
  if (event.key === "Tab" && offers.value.length) line.value = `${offers.value[0]} `;
  else if (event.key === "ArrowUp" && back < typed.length) {
    back += 1;
    line.value = typed[typed.length - back] ?? "";
  } else if (event.key === "ArrowDown" && back > 0) {
    back -= 1;
    line.value = back ? (typed[typed.length - back] ?? "") : "";
  } else if (event.key === "l" && event.ctrlKey) space.value.console = [];
  else return;
  event.preventDefault();
}
const TONE: Record<ConsoleLine["kind"], string> = { nil: "opacity-55", status: "text-live", integer: "", string: "", error: "text-[#ff8a7a]", empty: "opacity-55" };
</script>

<template>
  <div class="terminal flex h-full min-h-0 flex-col font-mono text-[12.5px] leading-relaxed" data-testid="redis-console" @click="field?.focus()">
    <div ref="out" class="min-h-0 flex-1 overflow-y-auto px-4 py-3" aria-live="polite" @click.stop>
      <p v-if="!space.console.length" class="opacity-60">Commands run on {{ ws.opened?.name }}. Tab completes, the arrow up brings back the last one, clear empties the screen.</p>
      <div v-for="e in space.console" :key="e.id" class="mb-2">
        <p class="selectable break-all"><span class="select-none opacity-50">{{ e.database }}&gt; </span>{{ e.line }}</p>
        <p v-if="e.error" class="selectable whitespace-pre-wrap break-all text-[#ff8a7a]">{{ e.error }}</p>
        <p v-for="(l, i) in e.answer ?? []" :key="i" :class="cn('selectable whitespace-pre-wrap break-all', TONE[l.kind])"><span v-if="l.place" class="mr-2 select-none opacity-45">{{ l.place }}</span>{{ l.text }}</p>
      </div>
    </div>
    <form class="shrink-0 border-t border-white/15 px-4 py-2.5" @submit.prevent="submit">
      <div class="flex h-5 items-center gap-3 text-[11.5px] opacity-60" aria-hidden="true">
        <span v-for="(o, i) in offers" :key="o" :class="i === 0 && 'underline underline-offset-4'">{{ o }}</span>
      </div>
      <label class="flex items-center gap-2">
        <span class="select-none text-live">{{ space.database }}&gt;</span>
        <input ref="field" v-model="line" class="h-7 min-w-0 flex-1 bg-transparent outline-none" aria-label="Command" spellcheck="false" autocomplete="off" autocapitalize="off" :disabled="space.asking" @keydown="onKey" />
      </label>
    </form>
  </div>
</template>
