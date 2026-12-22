<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { ref, useId } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { items } from "../lib/format";

/** A short list of addresses, domains, labels: each can be taken away, and
 *  several can be pasted at once, separated by spaces, commas or lines. */
const props = defineProps<{
  modelValue: readonly string[];
  label: string;
  placeholder?: string;
  empty?: string;
  hint?: string;
  /** Why an item cannot be added, or null. */
  check?: (item: string) => string | null;
  lower?: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [string[]] }>();

const id = useId();
const typed = ref("");
const problem = ref<string | null>(null);

function add(): void {
  const wanted = items(props.lower ? typed.value.toLowerCase() : typed.value);
  if (!wanted.length) return;
  for (const item of wanted) {
    problem.value = props.check?.(item) ?? null;
    if (problem.value) return;
  }
  emit("update:modelValue", [...new Set([...props.modelValue, ...wanted])]);
  typed.value = "";
}
/** What is typed and not added yet, so that a form does not lose it. */
defineExpose({ commit: add });
</script>

<template>
  <div>
    <label :for="id" class="mb-1.5 block text-[13px] font-medium">{{ label }}</label>
    <ul v-if="modelValue.length" class="mb-2 flex flex-wrap gap-1.5">
      <li v-for="item in modelValue" :key="item" class="flex h-7 max-w-full items-center border bg-muted font-mono text-[12.5px]">
        <span class="selectable truncate pl-2.5 pr-1.5">{{ item }}</span>
        <button
          type="button"
          class="grid h-full w-7 place-items-center text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
          :disabled="disabled"
          :aria-label="`Remove ${item}`"
          @click="emit('update:modelValue', modelValue.filter((x) => x !== item))"
        >
          <X class="size-3.5" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <p v-else-if="empty" class="mb-2 text-xs text-muted-foreground">{{ empty }}</p>
    <div class="flex gap-2">
      <Input :id="id" v-model="typed" class="font-mono text-[13px]" :placeholder="placeholder" :disabled="disabled" autocomplete="off" autocapitalize="none" spellcheck="false" :aria-invalid="!!problem" @keydown.enter.prevent="add" @input="problem = null" />
      <Button variant="outline" :disabled="disabled || !typed.trim()" @click="add"><Plus /> Add</Button>
    </div>
    <p v-if="problem" class="mt-1.5 text-xs text-destructive" role="alert">{{ problem }}</p>
    <p v-else-if="hint" class="mt-1.5 text-xs leading-relaxed text-muted-foreground">{{ hint }}</p>
  </div>
</template>
