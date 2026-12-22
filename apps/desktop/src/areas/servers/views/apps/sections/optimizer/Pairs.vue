<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { nextTick, ref, useId, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import type { Value } from "./rules";

/**
 * Names and their values, a row each. A name being typed may be empty or
 * double for a moment, so the rows are kept here and only told as an object.
 */
const props = defineProps<{ modelValue: Record<string, Value>; name: string; placeholder: string; suggestions?: readonly string[]; add: string; removable?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [Record<string, Value>] }>();
const id = useId();
const box = ref<HTMLElement | null>(null);

const rows = ref<[string, Value][]>([]);
const told = (): Record<string, Value> => Object.fromEntries(rows.value);
watch(
  () => props.modelValue,
  (value) => {
    if (JSON.stringify(value) !== JSON.stringify(told())) rows.value = Object.entries(value);
  },
  { immediate: true },
);

function set(i: number, key: string, value: Value): void {
  rows.value[i] = [key, value];
  emit("update:modelValue", told());
}
function remove(i: number): void {
  rows.value.splice(i, 1);
  emit("update:modelValue", told());
}
async function more(): Promise<void> {
  rows.value.push(["", ""]);
  await nextTick();
  const names = box.value?.querySelectorAll<HTMLInputElement>("input[data-name]");
  names?.[names.length - 1]?.focus();
}
</script>

<template>
  <div ref="box" class="space-y-1.5">
    <div v-for="([key, value], i) in rows" :key="i" class="flex items-center gap-1.5">
      <Input data-name :model-value="key" class="h-8 w-[38%] shrink-0 font-mono text-[12.5px]" :list="suggestions ? `${id}-names` : undefined" :placeholder="placeholder" :aria-label="name" spellcheck="false" @update:model-value="set(i, $event.trim(), value)" />
      <p v-if="value === null" class="flex h-8 min-w-0 flex-1 items-center gap-2 border border-dashed px-3 text-[12.5px] text-muted-foreground">
        taken out of the page
        <button type="button" class="ml-auto font-medium text-foreground underline underline-offset-4 hover:text-brand" @click="set(i, key, '')">Set it</button>
      </p>
      <Input v-else :model-value="value === true ? '' : String(value)" class="h-8 min-w-0 flex-1 text-[13px]" aria-label="Value" @update:model-value="set(i, key, $event)" />
      <Button v-if="removable && value === ''" type="button" variant="ghost" size="sm" class="h-8 shrink-0 px-2 text-muted-foreground" :title="`Take ${key || 'it'} out of the page`" @click="set(i, key, null)">Take out</Button>
      <Button type="button" variant="ghost" size="icon" class="size-8 shrink-0 text-muted-foreground hover:text-destructive" :aria-label="`Remove ${key || name}`" @click="remove(i)"><X /></Button>
    </div>
    <datalist v-if="suggestions" :id="`${id}-names`"><option v-for="s in suggestions" :key="s" :value="s" /></datalist>
    <Button type="button" variant="ghost" size="sm" class="-ml-2 h-7 px-2" :disabled="rows.some(([key]) => key === '')" @click="more"><Plus /> {{ add }}</Button>
  </div>
</template>
