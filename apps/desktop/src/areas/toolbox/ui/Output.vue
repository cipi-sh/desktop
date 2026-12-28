<script setup lang="ts">
import { Check, Copy } from "lucide-vue-next";
import { onUnmounted, ref } from "vue";

import Button from "@/components/ui/Button.vue";

import { copyText } from "../lib/copy";

/** What a tool gives back: a text to select, or to copy whole. */
const props = withDefaults(defineProps<{ value: string; label?: string; problem?: string | null; placeholder?: string; wrap?: boolean; tall?: boolean }>(), { label: "Result", wrap: true });

const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(timer));

async function copy(): Promise<void> {
  if (!(await copyText(props.value))) return;
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = false), 1600);
}
</script>

<template>
  <div>
    <div class="mb-1.5 flex h-6 items-center gap-2">
      <p class="min-w-0 flex-1 truncate text-[13px] font-medium">{{ label }}</p>
      <slot name="actions" />
      <Button v-if="value && !problem" variant="ghost" size="sm" class="h-6 gap-1.5 px-2 text-xs" @click="copy">
        <component :is="copied ? Check : Copy" class="!size-3.5" /> {{ copied ? "Copied" : "Copy" }}
      </Button>
    </div>
    <p v-if="problem" class="border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive" role="alert">{{ problem }}</p>
    <pre
      v-else
      class="selectable overflow-auto border bg-card px-3 py-2 font-mono text-[12.5px] leading-relaxed [font-variant-ligatures:none]"
      :class="[wrap ? 'whitespace-pre-wrap break-words' : '', tall ? 'max-h-[60vh] min-h-40' : 'min-h-[38px]', value ? '' : 'text-faint']"
      data-testid="output"
      >{{ value || placeholder }}</pre>
  </div>
</template>
