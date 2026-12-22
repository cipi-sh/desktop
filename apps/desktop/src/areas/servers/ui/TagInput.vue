<script setup lang="ts">
import { X } from "lucide-vue-next";
import { ref } from "vue";

import { items } from "../lib/format";

/**
 * A few short values in one field: paths, addresses, words. Enter, a comma or
 * leaving the field adds what was typed, a pasted list comes apart, Backspace
 * takes the last one back. `check` says why a value is refused.
 */
const props = withDefaults(
  defineProps<{
    modelValue: readonly string[];
    label: string;
    id?: string;
    placeholder?: string;
    check?: (value: string) => string | null;
    /** The server takes no more than this. */
    max?: number;
    /** A value may hold spaces: a word of a user agent, a piece of text. */
    spaces?: boolean;
    disabled?: boolean;
  }>(),
  { id: undefined, placeholder: undefined, check: undefined, max: undefined },
);
const emit = defineEmits<{ "update:modelValue": [string[]] }>();

const text = ref("");
const problem = ref<string | null>(null);
const field = ref<HTMLInputElement | null>(null);

function add(): void {
  const typed = props.spaces
    ? text.value
        .split(/[\n,]+/)
        .map((v) => v.trim())
        .filter(Boolean)
    : items(text.value);
  const next = [...new Set([...props.modelValue, ...typed])];
  const refused = typed.map((value) => props.check?.(value) ?? null).find((why) => why !== null);
  problem.value = refused ?? (props.max !== undefined && next.length > props.max ? `${props.max} at most.` : null);
  if (problem.value) return;
  text.value = "";
  if (next.length !== props.modelValue.length) emit("update:modelValue", next);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if ((event.key === "Enter" && text.value.trim() !== "") || event.key === ",") {
    event.preventDefault();
    add();
  } else if (event.key === "Backspace" && text.value === "" && props.modelValue.length) {
    event.preventDefault();
    remove(props.modelValue[props.modelValue.length - 1]);
  }
}

function onPaste(event: ClipboardEvent): void {
  const pasted = event.clipboardData?.getData("text") ?? "";
  if (!/[\n,]/.test(pasted)) return;
  event.preventDefault();
  text.value += pasted;
  add();
}

function remove(value: string): void {
  emit(
    "update:modelValue",
    props.modelValue.filter((v) => v !== value),
  );
  field.value?.focus();
}
</script>

<template>
  <div class="min-w-0">
    <div
      class="flex min-h-9 w-full cursor-text flex-wrap items-center gap-1 border bg-card px-1.5 py-1 focus-within:ring-1 focus-within:ring-ring"
      :class="[problem ? 'border-destructive' : 'border-input', disabled ? 'opacity-50' : '']"
      @click.self="field?.focus()"
    >
      <span v-for="value in modelValue" :key="value" class="inline-flex min-w-0 max-w-full items-center gap-0.5 border bg-muted py-0.5 pl-1.5 pr-0.5 font-mono text-[12px]">
        <span class="truncate" :title="value">{{ value }}</span>
        <button type="button" class="grid size-4 shrink-0 place-items-center text-faint hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" :disabled="disabled" :aria-label="`Remove ${value}`" @click="remove(value)">
          <X class="size-3" />
        </button>
      </span>
      <input
        :id="id"
        ref="field"
        v-model="text"
        type="text"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        class="h-6 min-w-20 flex-1 bg-transparent px-1.5 font-mono text-[12.5px] placeholder:text-faint focus:outline-none"
        :placeholder="modelValue.length ? 'Add another' : placeholder"
        :aria-label="label"
        :aria-invalid="!!problem"
        :disabled="disabled"
        @keydown="onKeydown"
        @paste="onPaste"
        @blur="add"
        @input="problem = null"
      />
    </div>
    <p v-if="problem" class="mt-1.5 text-xs leading-relaxed text-destructive" role="alert">{{ problem }}</p>
  </div>
</template>
