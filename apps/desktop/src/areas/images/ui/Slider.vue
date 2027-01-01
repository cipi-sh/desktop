<script setup lang="ts">
import { computed } from "vue";

/** One number of the picture. It follows the hand, and is one step back when
 *  the hand leaves it. Its name puts it back to what it was. */
const props = withDefaults(defineProps<{ label: string; modelValue: number; min?: number; max?: number; rest?: number; unit?: string; track?: string }>(), { min: -100, max: 100, rest: 0, unit: "", track: "" });
const emit = defineEmits<{ "update:modelValue": [number]; settled: [] }>();

const place = (v: number): number => ((v - props.min) / (props.max - props.min)) * 100;
const style = computed(() => {
  const [from, to] = [Math.min(place(props.rest), place(props.modelValue)), Math.max(place(props.rest), place(props.modelValue))];
  return { "--track": props.track || `linear-gradient(to right, hsl(var(--input)) ${from}%, hsl(var(--brand)) ${from}%, hsl(var(--brand)) ${to}%, hsl(var(--input)) ${to}%)` };
});
const set = (v: number): void => emit("update:modelValue", Math.min(props.max, Math.max(props.min, Math.round(v))));
const typed = (event: Event): void => {
  const field = event.target as HTMLInputElement;
  const v = parseFloat(field.value.replace(",", "."));
  if (!Number.isNaN(v)) set(v);
  field.value = String(props.modelValue);
  emit("settled");
};
const putBack = (): void => {
  set(props.rest);
  emit("settled");
};
</script>

<template>
  <div class="grid grid-cols-[1fr_auto] items-center gap-x-3">
    <button type="button" class="truncate text-left text-[13px] disabled:cursor-default" :class="modelValue === rest ? 'text-muted-foreground' : 'font-medium hover:underline'" :disabled="modelValue === rest" :title="modelValue === rest ? undefined : 'Put it back'" @click="putBack">{{ label }}</button>
    <input class="h-6 w-12 bg-transparent text-right font-mono text-[12px] text-muted-foreground outline-none hover:text-foreground focus:bg-background focus:text-foreground focus:ring-1 focus:ring-ring" :value="`${modelValue}${unit}`" :aria-label="`${label}, number`" @change="typed" @focus="($event.target as HTMLInputElement).select()" />
    <input type="range" class="range col-span-2 h-5 w-full" :min="min" :max="max" :value="modelValue" :style="style" :aria-label="label" :data-testid="`slider-${label.toLowerCase().replace(/\W+/g, '-')}`" @input="set(Number(($event.target as HTMLInputElement).value))" @change="emit('settled')" />
  </div>
</template>

<style scoped>
.range {
  appearance: none;
  background: transparent;
  cursor: pointer;
}
.range::-webkit-slider-runnable-track {
  height: 4px;
  background: var(--track);
}
.range::-webkit-slider-thumb {
  appearance: none;
  width: 12px;
  height: 16px;
  margin-top: -6px;
  border: 0;
  background: hsl(var(--foreground));
}
.range:focus-visible {
  outline: none;
}
.range:focus-visible::-webkit-slider-thumb {
  outline: 2px solid hsl(var(--ring));
  outline-offset: 2px;
}
</style>
