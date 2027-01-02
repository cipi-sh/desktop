<script setup lang="ts">
import { onMounted, ref, useId } from "vue";

/**
 * The side of a tool where one writes. Next to an `Output` in `Panes` it is as
 * tall as that one; on its own, or in a narrow window, it can be pulled taller.
 */
const props = defineProps<{ modelValue: string; label: string; placeholder?: string; autofocus?: boolean; invalid?: boolean }>();
defineEmits<{ "update:modelValue": [string] }>();

const id = useId();
const el = ref<HTMLTextAreaElement | null>(null);
onMounted(() => {
  if (props.autofocus) el.value?.focus();
});
defineExpose({ focus: () => el.value?.focus() });
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-col">
    <div class="mb-1.5 flex h-6 items-center gap-2">
      <label :for="id" class="min-w-0 flex-1 truncate text-[13px] font-medium">{{ label }}</label>
      <slot name="actions" />
    </div>
    <textarea
      :id="id"
      ref="el"
      :value="modelValue"
      :placeholder="placeholder"
      :autofocus="autofocus || undefined"
      :aria-invalid="invalid || undefined"
      spellcheck="false"
      autocapitalize="off"
      class="block h-44 w-full min-w-0 flex-auto resize-y border border-input bg-card px-3 py-2 font-mono text-[12.5px] leading-relaxed [font-feature-settings:'calt'_0] placeholder:text-faint focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring lg:min-h-0 lg:resize-none"
      @input="$emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
    />
  </div>
</template>
