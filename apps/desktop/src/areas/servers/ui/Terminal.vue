<script setup lang="ts">
import { ArrowDown, Copy, Download } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";

import { copyWithToast, toastOnError } from "@/lib/toastActions";

import { saveText } from "../api";
import { LINE_CLASS, lineTone } from "../lib/lines";

/**
 * What a command printed, or a log. With `follow` it stays on the last line
 * while more come, until the reader scrolls up; then a button brings it back.
 * `file` is the name offered when saving it.
 */
const props = withDefaults(
  defineProps<{
    lines: string | readonly string[];
    title?: string;
    subtitle?: string;
    follow?: boolean;
    /** Any CSS length; `fill` takes the height of the parent. */
    height?: string;
    empty?: string;
    file?: string;
  }>(),
  { height: "20rem", empty: "Nothing here yet.", title: undefined, subtitle: undefined, file: undefined },
);

const box = ref<HTMLElement | null>(null);
const pinned = ref(true);
const list = computed(() => (typeof props.lines === "string" ? (props.lines === "" ? [] : props.lines.split("\n")) : props.lines));
const text = computed(() => list.value.join("\n"));

function toEnd(): void {
  pinned.value = true;
  if (box.value) box.value.scrollTop = box.value.scrollHeight;
}

function onScroll(): void {
  const el = box.value;
  if (el) pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
}

async function stay(): Promise<void> {
  if (!props.follow || !pinned.value) return;
  await nextTick();
  toEnd();
}
watch(text, stay);
onMounted(stay);

const copy = (): Promise<boolean> => copyWithToast(text.value, { title: "Copied", detail: `${list.value.length} lines` });
const save = (): Promise<boolean> => toastOnError("Could not save the file", () => saveText(props.file ?? "output.log", text.value));
const TOOL = "grid size-7 place-items-center text-[#9AA69E] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#A3E635] disabled:opacity-40";
</script>

<template>
  <div class="terminal relative flex min-h-0 flex-col border border-[#232d27]" :class="height === 'fill' ? 'h-full' : ''">
    <div class="flex h-9 shrink-0 items-center gap-2 border-b border-[#232d27] pl-3 pr-1 text-xs text-[#9AA69E]">
      <span class="min-w-0 truncate" :title="title">{{ title ?? "output" }}</span>
      <span class="ml-auto shrink-0">{{ subtitle }}</span>
      <slot name="tools" />
      <button v-if="file" type="button" :class="TOOL" :disabled="!text" aria-label="Save as a file" title="Save as a file" @click="save"><Download class="size-3.5" /></button>
      <button type="button" :class="TOOL" :disabled="!text" aria-label="Copy all of it" title="Copy all of it" @click="copy"><Copy class="size-3.5" /></button>
    </div>
    <pre
      ref="box"
      tabindex="0"
      class="scrollbar-slim selectable min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-3 py-2.5 font-mono [font-variant-ligatures:none] focus-visible:outline-none"
      :style="height === 'fill' ? undefined : { maxHeight: height }"
      @scroll.passive="onScroll"
    ><span v-if="list.length === 0" class="text-[#9AA69E]">{{ empty }}</span><span v-for="(line, i) in list" :key="i" class="block" :class="LINE_CLASS[lineTone(line)]">{{ line || " " }}</span></pre>
    <button
      v-if="follow && !pinned && list.length > 0"
      type="button"
      class="absolute bottom-3 right-4 inline-flex h-7 items-center gap-1.5 bg-[#A3E635] px-2.5 font-sans text-xs font-semibold text-[#141F19]"
      @click="toEnd"
    >
      <ArrowDown class="size-3.5" /> Latest
    </button>
  </div>
</template>
