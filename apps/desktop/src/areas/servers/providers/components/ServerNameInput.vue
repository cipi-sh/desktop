<script setup lang="ts">
import { computed } from "vue";

import Input from "@/components/ui/Input.vue";

import type { Choice } from "../api";

/** A value that is typed, or picked from the names the connector knows: your
 *  servers, for a DNS record. The names stay in sight under the field. */
const props = defineProps<{ modelValue: string; options: readonly Choice[]; placeholder?: string; id?: string }>();
defineEmits<{ "update:modelValue": [string] }>();

const MOST = 6;
/** The ones that match what is typed. An address matches none, and then all of
 *  them can still take its place. */
const offered = computed(() => {
  const typed = props.modelValue.trim().toLowerCase();
  if (props.options.some((o) => o.value === props.modelValue)) return props.options;
  const found = props.options.filter((o) => o.label.toLowerCase().includes(typed));
  return found.length ? found : props.options;
});
</script>

<template>
  <Input
    :id="id"
    :model-value="modelValue"
    :placeholder="placeholder"
    class="font-mono text-[13px]"
    autocomplete="off"
    autocapitalize="none"
    spellcheck="false"
    @update:model-value="$emit('update:modelValue', $event)"
  />
  <div v-if="options.length" class="mt-2 flex min-h-7 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
    <span class="mr-0.5">Your servers</span>
    <button
      v-for="option in offered.slice(0, MOST)"
      :key="option.value"
      type="button"
      class="h-7 max-w-full truncate border px-2 font-mono text-[12px] transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      :class="option.value === modelValue ? 'border-brand/60 bg-selected text-foreground' : ''"
      :aria-pressed="option.value === modelValue"
      :title="option.label"
      @click="$emit('update:modelValue', option.value)"
    >
      {{ option.label }}
    </button>
    <span v-if="offered.length > MOST">and {{ offered.length - MOST }} more: type to find them</span>
  </div>
</template>
