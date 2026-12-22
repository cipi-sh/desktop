<script setup lang="ts" generic="T extends string">
import { useId } from "vue";

/** One of a few, each said in full. */
defineProps<{ modelValue: T | ""; label: string; options: readonly { value: T; label: string; hint?: string; disabled?: boolean }[] }>();
defineEmits<{ "update:modelValue": [T] }>();
const name = useId();
</script>

<template>
  <div role="radiogroup" :aria-label="label" class="border">
    <label
      v-for="option in options"
      :key="option.value"
      class="flex items-start gap-3 border-b px-3.5 py-2.5 text-[13px] last:border-b-0"
      :class="[option.disabled ? 'opacity-60' : 'cursor-pointer hover:bg-muted/50', option.value === modelValue ? 'bg-selected' : '']"
    >
      <input
        type="radio"
        class="mt-0.5 size-4 shrink-0 accent-[#84CC16]"
        :name="name"
        :value="option.value"
        :checked="option.value === modelValue"
        :disabled="option.disabled"
        @change="$emit('update:modelValue', option.value)"
      />
      <span class="min-w-0">
        <span class="font-medium">{{ option.label }}</span>
        <span v-if="option.hint" class="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{{ option.hint }}</span>
      </span>
    </label>
  </div>
</template>
