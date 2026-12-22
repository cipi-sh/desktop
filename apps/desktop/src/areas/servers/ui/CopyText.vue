<script setup lang="ts">
import { Check, Copy } from "lucide-vue-next";
import { onUnmounted, ref } from "vue";

import { useToast } from "@/composables/useToast";

/**
 * Something one pastes elsewhere: a host, a path, a command. The whole value
 * is the button, so there is no small target to hit.
 */
const props = defineProps<{ value: string; label?: string; block?: boolean }>();

const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(timer));

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.value);
  } catch {
    useToast().error("Could not copy", "The clipboard is not available. Select the text and copy it by hand.");
    return;
  }
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = false), 1600);
}
</script>

<template>
  <button
    type="button"
    class="group/copy inline-flex min-w-0 max-w-full items-center gap-2 text-left font-mono text-[12.5px] transition-colors [font-variant-ligatures:none] hover:text-brand focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    :class="block ? 'w-full border bg-background px-3 py-2' : ''"
    :title="copied ? 'Copied' : `Copy ${label ?? value}`"
    @click.stop="copy"
  >
    <span class="min-w-0 flex-1" :class="block ? 'whitespace-pre-wrap break-all' : 'truncate'"><slot>{{ value }}</slot></span>
    <component
      :is="copied ? Check : Copy"
      class="size-3.5 shrink-0 transition-opacity"
      :class="[copied ? 'text-brand' : 'text-faint', block || copied ? '' : 'opacity-0 group-hover/copy:opacity-100 group-focus-visible/copy:opacity-100']"
      aria-hidden="true"
    />
    <span class="sr-only" aria-live="polite">{{ copied ? "Copied" : "" }}</span>
  </button>
</template>
