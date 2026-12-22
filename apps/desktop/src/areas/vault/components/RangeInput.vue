<script setup lang="ts">
/** A slider with the app's square corners. */
defineProps<{ modelValue: number; min: number; max: number }>();
const emit = defineEmits<{ "update:modelValue": [number] }>();
</script>

<template>
  <input
    type="range"
    class="range h-5 min-w-0 flex-1"
    :min="min"
    :max="max"
    :value="modelValue"
    :style="{ '--done': `${((modelValue - min) / (max - min)) * 100}%` }"
    @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
  />
</template>

<style scoped>
.range {
  appearance: none;
  background: transparent;
}
.range::-webkit-slider-runnable-track {
  height: 4px;
  background: linear-gradient(to right, hsl(var(--brand)) var(--done), hsl(var(--input)) var(--done));
}
.range::-webkit-slider-thumb {
  appearance: none;
  width: 14px;
  height: 18px;
  margin-top: -7px;
  border: 0;
  background: hsl(var(--brand));
}
.range:focus-visible {
  outline: none;
}
.range:focus-visible::-webkit-slider-thumb {
  outline: 2px solid hsl(var(--ring));
  outline-offset: 2px;
}
</style>
