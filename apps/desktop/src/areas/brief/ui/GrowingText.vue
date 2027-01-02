<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

/** A text field as tall as what is in it. */
const props = defineProps<{ modelValue: string; placeholder?: string; label: string; rows?: number; oneLine?: boolean; autofocus?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [string]; enter: []; done: [] }>();

const field = ref<HTMLTextAreaElement | null>(null);
let width = 0;
function size(): void {
  const el = field.value;
  if (!el) return;
  el.style.height = "auto";
  // An empty one is as tall as its suggestion.
  const empty = !el.value && !!props.placeholder;
  if (empty) el.value = props.placeholder!;
  const tall = el.scrollHeight;
  if (empty) el.value = "";
  el.style.height = `${tall + el.offsetHeight - el.clientHeight}px`;
}
watch(() => props.modelValue, () => void nextTick(size));
const watcher = new ResizeObserver(([entry]) => {
  if (entry!.contentRect.width !== width) {
    width = entry!.contentRect.width;
    size();
  }
});
onMounted(() => {
  size();
  watcher.observe(field.value!);
  if (props.autofocus) field.value?.focus();
});
onBeforeUnmount(() => watcher.disconnect());
function onKey(event: KeyboardEvent): void {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || !props.oneLine) return;
  event.preventDefault();
  emit("enter");
}
defineExpose({ focus: () => field.value?.focus() });
</script>

<template>
  <textarea ref="field" :value="modelValue" :rows="rows ?? 1" :placeholder="placeholder" :aria-label="label" class="block w-full resize-none overflow-hidden outline-none placeholder:text-faint" @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)" @keydown="onKey" @blur="emit('done')" />
</template>
