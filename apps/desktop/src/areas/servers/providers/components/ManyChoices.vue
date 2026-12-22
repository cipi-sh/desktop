<script setup lang="ts">
import { Search } from "lucide-vue-next";
import { computed, ref } from "vue";

import type { Choice } from "../api";

/** Any number of a list, each with its box. A long one can be searched. */
const props = defineProps<{ modelValue: readonly string[]; options: readonly Choice[]; label: string }>();
const emit = defineEmits<{ "update:modelValue": [string[]] }>();

const typed = ref("");
const shown = computed(() => {
  const wanted = typed.value.trim().toLowerCase();
  return props.options.filter((o) => o.label.toLowerCase().includes(wanted));
});

function toggle(value: string, on: boolean): void {
  emit("update:modelValue", on ? [...props.modelValue, value] : props.modelValue.filter((v) => v !== value));
}
</script>

<template>
  <div class="border" role="group" :aria-label="label">
    <div v-if="options.length > 10" class="flex items-center gap-2 border-b px-3">
      <Search class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
      <input v-model="typed" class="h-8 w-full bg-transparent text-[13px] placeholder:text-muted-foreground focus:outline-none" :placeholder="`Find in ${options.length}`" :aria-label="`Find in ${label}`" />
      <span class="shrink-0 font-mono text-[11px] text-faint">{{ modelValue.length }} chosen</span>
    </div>
    <div class="scrollbar-slim max-h-44 overflow-y-auto">
      <label v-for="option in shown" :key="option.value" class="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-[13px] hover:bg-muted/50">
        <input
          type="checkbox"
          class="size-4 shrink-0 accent-[#84CC16]"
          :checked="modelValue.includes(option.value)"
          @change="toggle(option.value, ($event.target as HTMLInputElement).checked)"
        />
        <span class="min-w-0 truncate" :title="option.label">{{ option.label }}</span>
      </label>
      <p v-if="!shown.length" class="px-3 py-3 text-xs text-muted-foreground">{{ options.length ? "Nothing matches." : "There is nothing to choose from." }}</p>
    </div>
  </div>
</template>
