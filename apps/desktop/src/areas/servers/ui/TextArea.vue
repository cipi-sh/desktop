<script setup lang="ts">
import { onMounted, ref } from "vue";

/** Several lines of text; mono for anything a machine reads. */
const props = defineProps<{ modelValue: string; rows?: number; placeholder?: string; disabled?: boolean; mono?: boolean; autofocus?: boolean }>();
defineEmits<{ "update:modelValue": [string] }>();

const el = ref<HTMLTextAreaElement | null>(null);
onMounted(() => {
  if (props.autofocus) el.value?.focus();
});
</script>

<template>
  <textarea
    ref="el"
    :autofocus="autofocus || undefined"
    :value="modelValue"
    :rows="rows ?? 4"
    :placeholder="placeholder"
    :disabled="disabled"
    :spellcheck="mono ? false : undefined"
    class="block w-full resize-y border border-input bg-transparent px-3 py-2 text-sm leading-relaxed placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
    :class="mono ? 'font-mono text-[12.5px]' : ''"
    @input="$emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
  />
</template>
