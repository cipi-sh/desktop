<script setup lang="ts">
import { computed, nextTick, ref } from "vue";

import { isMade, MADE_NAMES, type Scope } from "../lib/variables";

/** An input where `{{variables}}` show what they are: known, or not. Typing
 *  `{{` proposes them. */
const props = withDefaults(defineProps<{ modelValue: string; scope: Scope; label: string; placeholder?: string; bare?: boolean; secret?: boolean }>(), { placeholder: "", bare: false, secret: false });
const emit = defineEmits<{ "update:modelValue": [string]; enter: []; paste: [ClipboardEvent] }>();

const input = ref<HTMLInputElement | null>(null);
const mirror = ref<HTMLElement | null>(null);
const parts = computed(() =>
  props.modelValue.split(/(\{\{[^{}]*\}\})/).filter(Boolean).map((text) => {
    const name = /^\{\{\s*([^{}]*?)\s*\}\}$/.exec(text)?.[1];
    const known = name === undefined ? null : props.scope.known.get(name);
    return { text, tone: name === undefined ? "" : isMade(name) || known?.value ? "known" : "lacks", hint: known ? `${known.secret ? "Secret" : known.value || "No value yet"}, in ${known.from}` : "" };
  }),
);
const used = computed(() => props.modelValue.includes("{{"));
const hint = computed(() => parts.value.filter((p) => p.hint).map((p) => `${p.text}: ${p.hint}`).join("\n"));

const asked = ref<{ from: number; words: string } | null>(null);
const at = ref(0);
const offers = computed(() => {
  if (!asked.value) return [];
  const words = asked.value.words.toLowerCase();
  const own = [...props.scope.known.values()].map((k) => ({ name: k.name, hint: k.secret ? `Secret, in ${k.from}` : k.value || "No value yet" }));
  return [...own, ...MADE_NAMES].filter((o) => o.name.toLowerCase().includes(words)).slice(0, 8);
});

function look(): void {
  const el = input.value;
  const before = el?.value.slice(0, el.selectionStart ?? 0) ?? "";
  const open = /\{\{\s*([^{}]*)$/.exec(before);
  asked.value = open ? { from: open.index, words: open[1] ?? "" } : null;
  at.value = 0;
  scroll();
}
function scroll(): void {
  if (mirror.value && input.value) mirror.value.scrollLeft = input.value.scrollLeft;
}
async function choose(name: string): Promise<void> {
  const el = input.value;
  if (!asked.value || !el) return;
  const end = el.selectionStart ?? 0;
  const after = props.modelValue.slice(end).replace(/^\s*\}\}/, "");
  const before = `${props.modelValue.slice(0, asked.value.from)}{{${name}}}`;
  asked.value = null;
  emit("update:modelValue", before + after);
  await nextTick();
  el.focus();
  el.setSelectionRange(before.length, before.length);
}
function onKey(event: KeyboardEvent): void {
  const count = offers.value.length;
  if (count && ["ArrowDown", "ArrowUp"].includes(event.key)) {
    event.preventDefault();
    at.value = (at.value + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
  } else if (count && (event.key === "Enter" || event.key === "Tab")) {
    event.preventDefault();
    void choose(offers.value[at.value]?.name ?? "");
  } else if (event.key === "Escape" && asked.value) {
    event.stopPropagation();
    asked.value = null;
  } else if (event.key === "Enter") emit("enter");
}
defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="relative min-w-0" :title="hint || undefined">
    <div v-if="used && !secret" ref="mirror" aria-hidden="true" class="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre px-2.5 font-mono text-[12.5px]"><span v-for="(p, i) in parts" :key="i" :class="p.tone === 'known' ? 'bg-selected text-brand' : p.tone === 'lacks' ? 'bg-destructive/15 text-destructive' : ''">{{ p.text }}</span></div>
    <input
      ref="input"
      :value="modelValue"
      :type="secret && !used ? 'password' : 'text'"
      :placeholder="placeholder"
      :aria-label="label"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      class="h-full min-h-8 w-full min-w-0 bg-transparent px-2.5 font-mono text-[12.5px] placeholder:text-faint focus-visible:outline-none"
      :class="[used && !secret ? 'text-transparent caret-foreground selection:text-transparent' : '', bare ? '' : 'border border-input bg-card focus-visible:ring-1 focus-visible:ring-ring']"
      @input="(emit('update:modelValue', ($event.target as HTMLInputElement).value), look())"
      @click="look"
      @scroll="scroll"
      @keydown="onKey"
      @keyup.left="look"
      @keyup.right="look"
      @paste="emit('paste', $event)"
      @blur="asked = null"
    />
    <ul v-if="asked && offers.length" role="listbox" class="absolute left-0 top-full z-30 mt-1 w-80 border bg-popover py-1 shadow-lg">
      <li v-for="(o, i) in offers" :key="o.name" role="option" :aria-selected="i === at" class="flex cursor-pointer items-baseline gap-3 px-2.5 py-1 text-[12.5px]" :class="i === at && 'bg-accent'" @mousedown.prevent="choose(o.name)"><span class="shrink-0 font-mono">{{ o.name }}</span><span class="min-w-0 flex-1 truncate text-right text-[12px] text-faint">{{ o.hint }}</span></li>
    </ul>
  </div>
</template>
