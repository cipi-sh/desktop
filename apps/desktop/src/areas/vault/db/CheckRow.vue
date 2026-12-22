<script setup lang="ts">
/** A checkbox with its label, and a line under it when it needs one. */
defineProps<{ modelValue: boolean; label: string; hint?: string; disabled?: boolean }>();
defineEmits<{ "update:modelValue": [boolean] }>();
</script>

<template>
  <label :class="['flex items-start gap-2.5 text-[13px]', disabled && 'opacity-50']">
    <input
      type="checkbox"
      class="mt-0.5 size-4 shrink-0 accent-[hsl(var(--brand))]"
      :checked="modelValue"
      :disabled="disabled"
      @change="$emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
    />
    <span>
      {{ label }}
      <span v-if="hint" class="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{{ hint }}</span>
    </span>
  </label>
</template>
