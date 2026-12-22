<script setup lang="ts">
/** A yes or no inside a form, with what it means beside it. */
defineProps<{ modelValue: boolean; label: string; hint?: string; disabled?: boolean }>();
defineEmits<{ "update:modelValue": [boolean] }>();
</script>

<template>
  <label class="flex items-start gap-2.5 text-[13px]" :class="disabled ? 'opacity-60' : 'cursor-pointer'">
    <input
      type="checkbox"
      class="mt-0.5 size-4 shrink-0 accent-[#84CC16]"
      :checked="modelValue"
      :disabled="disabled"
      @change="$emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
    />
    <span class="min-w-0">
      <span class="font-medium">{{ label }}</span>
      <span v-if="hint || $slots.default" class="mt-0.5 block text-xs leading-relaxed text-muted-foreground"><slot>{{ hint }}</slot></span>
    </span>
  </label>
</template>
