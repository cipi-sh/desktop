<script setup lang="ts">
import { ArrowDown, ArrowUp, X } from "lucide-vue-next";
import { onMounted, ref, watch } from "vue";

import type { Pane } from "../terminal";

/** Looks for text in a terminal, what has scrolled away included. */
const props = defineProps<{ pane: Pane }>();
const emit = defineEmits<{ close: [] }>();

const text = ref("");
const field = ref<HTMLInputElement | null>(null);
onMounted(() => field.value?.focus());
watch(text, (now) => props.pane.find(now, "last"));
defineExpose({ focus: () => field.value?.select() });

function close(): void {
  props.pane.endFind();
  emit("close");
  props.pane.focus();
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Enter") props.pane.find(text.value, event.shiftKey ? "down" : "up");
  else if (event.key === "Escape") close();
  else return;
  event.preventDefault();
}
</script>

<template>
  <div
    class="absolute right-4 top-3 z-20 flex items-center gap-1 border bg-popover p-1 text-popover-foreground"
    role="search"
    data-testid="ssh-search"
  >
    <input
      ref="field"
      v-model="text"
      class="h-7 w-52 bg-transparent px-2 text-[13px] outline-none placeholder:text-muted-foreground"
      placeholder="Find in this terminal"
      aria-label="Find in this terminal"
      @keydown="onKeydown"
    />
    <span class="tnum min-w-[52px] text-right text-xs text-muted-foreground" aria-live="polite">
      <template v-if="text && pane.state.found.count">
        {{ pane.state.found.index + 1 }} of {{ pane.state.found.count }}
      </template>
      <template v-else-if="text">None</template>
    </span>
    <button
      type="button"
      class="grid size-7 place-items-center hover:bg-accent"
      aria-label="Previous"
      title="Previous (Enter)"
      @click="pane.find(text, 'up')"
    >
      <ArrowUp class="size-3.5" />
    </button>
    <button
      type="button"
      class="grid size-7 place-items-center hover:bg-accent"
      aria-label="Next"
      title="Next (Shift Enter)"
      @click="pane.find(text, 'down')"
    >
      <ArrowDown class="size-3.5" />
    </button>
    <button type="button" class="grid size-7 place-items-center hover:bg-accent" aria-label="Close" @click="close">
      <X class="size-3.5" />
    </button>
  </div>
</template>
