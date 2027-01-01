<script setup lang="ts">
import { onBeforeUnmount, shallowRef, watch } from "vue";

import type { Pane } from "@/areas/vault/ssh/terminal";
import TerminalPane from "@/areas/vault/ssh/components/TerminalPane.vue";

import type { ShellAsk } from "../api";
import { startPane } from "../code/useShells";

/** A terminal for one command, gone with what shows it. */
const props = defineProps<{ ask: ShellAsk }>();
const emit = defineEmits<{ ended: [status: number | null] }>();

const pane = shallowRef<Pane | null>(null);
let gone = false;
watch(
  () => props.ask,
  async (ask) => {
    pane.value?.dispose();
    const next = await startPane(ask, (status) => emit("ended", status));
    if (gone) next.dispose();
    else pane.value = next;
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  gone = true;
  pane.value?.dispose();
});
</script>

<template>
  <div class="flex min-h-0 flex-col bg-terminal">
    <TerminalPane v-if="pane" :key="pane.id" :pane="pane" :several="false" focused @again="pane.open('')" />
  </div>
</template>
