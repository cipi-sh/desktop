<script setup lang="ts">
import { computed, nextTick, ref, useId, type HTMLAttributes } from "vue";

import Input from "@/components/ui/Input.vue";
import { cn } from "@/lib/utils";

/**
 * A text field that completes from what is already in use but takes anything:
 * a folder, a username, a tag. The arrows choose, Return or Tab takes.
 */
const props = defineProps<{
  modelValue: string;
  options: readonly string[];
  /** The input's id, for its label. */
  id?: string;
  placeholder?: string;
  mono?: boolean;
  class?: HTMLAttributes["class"];
}>();
const emit = defineEmits<{ "update:modelValue": [string]; pick: [string]; enter: [] }>();

const LIMIT = 6;
const listId = useId();
const input = ref<InstanceType<typeof Input> | null>(null);
const open = ref(false);
const at = ref(-1);

const shown = computed(() => {
  const typed = props.modelValue.trim().toLowerCase();
  const found = props.options.filter((o) => o.toLowerCase().includes(typed) && o.toLowerCase() !== typed);
  return found.slice(0, LIMIT);
});
const visible = computed(() => open.value && shown.value.length > 0);

function onInput(text: string): void {
  emit("update:modelValue", text);
  open.value = true;
  at.value = -1;
}

function take(option: string): void {
  emit("update:modelValue", option);
  emit("pick", option);
  open.value = false;
  at.value = -1;
  void nextTick(() => input.value?.focus());
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (!shown.value.length) return;
    event.preventDefault();
    open.value = true;
    const step = event.key === "ArrowDown" ? 1 : -1;
    at.value = Math.min(shown.value.length - 1, Math.max(-1, at.value + step));
  } else if ((event.key === "Enter" || event.key === "Tab") && visible.value && at.value >= 0) {
    event.preventDefault();
    take(shown.value[at.value]);
  } else if (event.key === "Enter") {
    open.value = false;
    emit("enter");
  } else if (event.key === "Escape" && visible.value) {
    event.preventDefault();
    event.stopPropagation();
    open.value = false;
  }
}

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="relative" @focusout="open = false">
    <Input
      :id="id"
      ref="input"
      :model-value="modelValue"
      :placeholder="placeholder"
      :class="cn(mono && 'font-mono text-[13px]', props.class)"
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      autocapitalize="off"
      :aria-expanded="visible"
      :aria-controls="listId"
      :aria-activedescendant="visible && at >= 0 ? `${listId}-${at}` : undefined"
      @update:model-value="onInput"
      @focus="open = true"
      @keydown="onKeydown"
    />
    <ul
      v-if="visible"
      :id="listId"
      role="listbox"
      class="absolute inset-x-0 top-full z-30 mt-1 border border-input bg-popover py-1"
    >
      <li
        v-for="(option, n) in shown"
        :id="`${listId}-${n}`"
        :key="option"
        role="option"
        :aria-selected="n === at"
        class="cursor-pointer truncate px-3 py-1.5 text-[13px]"
        :class="[n === at ? 'bg-selected' : '', mono && 'font-mono text-xs']"
        @mousedown.prevent="take(option)"
        @mousemove="at = n"
      >
        {{ option }}
      </li>
    </ul>
  </div>
</template>
