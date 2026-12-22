<script setup lang="ts">
import { X } from "lucide-vue-next";
import { onBeforeUnmount, onMounted, ref } from "vue";

import { cn } from "@/lib/utils";

import type { Pane } from "../terminal";

/** Shows a terminal that lives on its own: taking this away only hides it. */
const props = defineProps<{
  pane: Pane;
  /** One of several, so it needs to say which is in use and how to close it. */
  several: boolean;
  focused: boolean;
}>();
const emit = defineEmits<{ close: []; again: [] }>();

const host = ref<HTMLElement | null>(null);
onMounted(() => {
  if (host.value) props.pane.mount(host.value);
  if (props.focused) props.pane.focus();
});
onBeforeUnmount(() => props.pane.unmount());
</script>

<template>
  <div
    class="group/pane relative flex min-h-0 min-w-0 flex-1 basis-0 flex-col bg-terminal text-terminal-foreground"
    data-testid="ssh-pane"
    data-terminal
    @mousedown="pane.focus()"
  >
    <span
      v-if="several"
      :class="cn('absolute inset-x-0 top-0 z-10 h-0.5', focused ? 'bg-live' : 'bg-transparent')"
      aria-hidden="true"
    />
    <div ref="host" class="min-h-0 flex-1 pb-1 pl-3 pt-2.5" />
    <div
      v-if="pane.state.state === 'ended' || pane.state.state === 'failed'"
      class="flex shrink-0 items-center gap-3 border-t border-white/15 px-3 py-2 text-[13px]"
      role="status"
    >
      <span class="size-2 shrink-0 bg-warning" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate">{{ pane.state.message }}</span>
      <button
        type="button"
        class="shrink-0 border border-white/25 px-2.5 py-1 text-xs font-medium hover:bg-white/10"
        @click="emit('again')"
      >
        Open again
      </button>
    </div>
    <button
      v-if="several"
      type="button"
      class="absolute right-3 top-2 z-10 grid size-6 place-items-center bg-terminal text-terminal-foreground/70 opacity-0 hover:text-terminal-foreground focus-visible:opacity-100 group-hover/pane:opacity-100"
      aria-label="Close this terminal"
      title="Close this terminal"
      @click="emit('close')"
    >
      <X class="size-3.5" />
    </button>
  </div>
</template>
