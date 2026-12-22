<script setup lang="ts">
/** A label over its control, with a hint under it. */
defineProps<{ label: string }>();
</script>

<template>
  <label class="block min-w-0">
    <span class="mb-1.5 block text-[13px] font-medium">{{ label }}</span>
    <slot />
    <span v-if="$slots.hint" class="mt-1.5 block text-xs text-muted-foreground"><slot name="hint" /></span>
  </label>
</template>
