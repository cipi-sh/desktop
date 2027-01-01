<script setup lang="ts">
import { Check, Copy } from "lucide-vue-next";
import { onUnmounted, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import { useToast } from "@/composables/useToast";

import { copyText } from "../lib/copy";
import { errorText } from "../lib/words";

/** Copies a text, and says that it did. `value` may be made only when asked. */
const props = withDefaults(defineProps<{ value: string | (() => string | Promise<string>); label?: string; big?: boolean }>(), { label: "Copy" });

const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(timer));

async function copy(): Promise<void> {
  let text: string;
  try {
    text = typeof props.value === "function" ? await props.value() : props.value;
  } catch (error) {
    useToast().error("Could not copy", errorText(error));
    return;
  }
  if (!(await copyText(text))) return;
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = false), 1600);
}
</script>

<template>
  <Button :variant="big ? 'outline' : 'ghost'" size="sm" :class="big ? '' : 'h-6 gap-1.5 px-2 text-xs'" @click="copy">
    <component :is="copied ? Check : Copy" class="!size-3.5" :class="copied ? 'text-brand' : ''" aria-hidden="true" />
    <span aria-live="polite">{{ copied ? "Copied" : label }}</span>
  </Button>
</template>
