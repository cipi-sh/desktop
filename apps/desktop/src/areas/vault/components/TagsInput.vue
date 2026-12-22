<script setup lang="ts">
import { X } from "lucide-vue-next";
import { computed, ref } from "vue";

import SuggestInput from "./SuggestInput.vue";

/** Labels as removable squares, with completion. Return or a comma adds one. */
const props = defineProps<{ modelValue: readonly string[]; options: readonly string[]; id?: string }>();
const emit = defineEmits<{ "update:modelValue": [string[]] }>();

const typed = ref("");
const has = (tag: string): boolean => props.modelValue.some((t) => t.toLowerCase() === tag.toLowerCase());
const rest = computed(() => props.options.filter((o) => !has(o)));

function add(text: string): void {
  const added = text
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag, n, all) => tag && !has(tag) && all.indexOf(tag) === n);
  typed.value = "";
  if (added.length) emit("update:modelValue", [...props.modelValue, ...added]);
}

function onType(text: string): void {
  if (text.includes(",")) add(text);
  else typed.value = text;
}

/** What is typed and not added yet still counts when the form is saved. */
defineExpose({ flush: () => add(typed.value) });
</script>

<template>
  <div>
    <ul v-if="modelValue.length" class="mb-2 flex flex-wrap gap-1.5">
      <li
        v-for="tag in modelValue"
        :key="tag"
        class="flex h-6 items-center gap-1 border bg-card pl-2 pr-0.5 text-xs"
      >
        {{ tag }}
        <button
          type="button"
          class="grid size-5 place-items-center text-faint hover:text-foreground"
          :aria-label="`Remove the tag ${tag}`"
          @click="emit('update:modelValue', modelValue.filter((t) => t !== tag))"
        >
          <X class="size-3" />
        </button>
      </li>
    </ul>
    <SuggestInput
      :id="id"
      :model-value="typed"
      :options="rest"
      placeholder="Add a tag"
      @update:model-value="onType"
      @pick="add"
      @enter="add(typed)"
      @blur.capture="add(typed)"
    />
  </div>
</template>
