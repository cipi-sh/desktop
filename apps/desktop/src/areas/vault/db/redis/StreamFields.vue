<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

/** The field and value pairs of a stream's entry. */
const props = defineProps<{ modelValue: [string, string][] }>();
const emit = defineEmits<{ "update:modelValue": [[string, string][]] }>();

function set(at: number, part: 0 | 1, text: string): void {
  emit("update:modelValue", props.modelValue.map((pair, i): [string, string] => (i !== at ? pair : part ? [pair[0], text] : [text, pair[1]])));
}
</script>

<template>
  <div class="space-y-2">
    <div v-for="(pair, i) in modelValue" :key="i" class="flex gap-2">
      <Input :model-value="pair[0]" class="w-[38%] font-mono text-[13px]" placeholder="field" aria-label="Field" spellcheck="false" @update:model-value="set(i, 0, $event)" />
      <Input :model-value="pair[1]" class="flex-1 font-mono text-[13px]" placeholder="value" aria-label="Value" spellcheck="false" @update:model-value="set(i, 1, $event)" />
      <Button variant="ghost" class="size-9 p-0" aria-label="Remove the field" :disabled="modelValue.length === 1" @click="emit('update:modelValue', modelValue.filter((_, j) => j !== i))"><X /></Button>
    </div>
    <Button variant="ghost" class="h-7 px-2 text-[12px]" @click="emit('update:modelValue', [...modelValue, ['', '']])"><Plus class="!size-3.5" /> Field</Button>
  </div>
</template>
