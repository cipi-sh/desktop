<script setup lang="ts">
/** A colour, and the system's own way to choose another. */
defineProps<{ modelValue: string; label: string }>();
const emit = defineEmits<{ "update:modelValue": [string]; settled: [] }>();
</script>

<template>
  <label class="flex items-center gap-2 text-[13px]"><span class="relative size-7 shrink-0 border" :style="{ background: modelValue }"><input type="color" class="absolute inset-0 size-full cursor-pointer opacity-0" :value="modelValue" :aria-label="label" @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)" @change="emit('settled')" /></span><span class="min-w-0 flex-1 truncate">{{ label }}</span><span class="font-mono text-[12px] uppercase text-muted-foreground">{{ modelValue }}</span></label>
</template>
