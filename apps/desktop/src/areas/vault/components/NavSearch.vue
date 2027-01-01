<script setup lang="ts">
import { Search, X } from "lucide-vue-next";
import { ref } from "vue";

import Input from "@/components/ui/Input.vue";

/** The search of a sidebar that is a list. The arrows go from it into the
 *  list, whose rows carry `data-nav-row`. */
defineProps<{ modelValue: string; placeholder: string; label: string }>();
const emit = defineEmits<{ "update:modelValue": [string]; enter: [] }>();

const input = ref<InstanceType<typeof Input> | null>(null);
const box = ref<HTMLElement | null>(null);

function onKey(event: KeyboardEvent): void {
  if (event.key === "Enter") emit("enter");
  else if (event.key === "Escape") emit("update:modelValue", "");
  else if (event.key === "ArrowDown") box.value?.closest("nav")?.querySelector<HTMLElement>("[data-nav-row]")?.focus();
  else return;
  event.preventDefault();
}
defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div ref="box" class="relative">
    <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
    <Input
      ref="input"
      :model-value="modelValue"
      class="h-8 bg-card pl-8 pr-8 text-[13px]"
      :placeholder="placeholder"
      :aria-label="label"
      spellcheck="false"
      @update:model-value="emit('update:modelValue', String($event))"
      @keydown="onKey"
    />
    <button
      v-if="modelValue"
      type="button"
      class="absolute right-0 top-0 grid size-8 place-items-center text-muted-foreground hover:text-foreground"
      aria-label="Clear the search"
      @click="emit('update:modelValue', '')"
    >
      <X class="size-3.5" />
    </button>
  </div>
</template>
