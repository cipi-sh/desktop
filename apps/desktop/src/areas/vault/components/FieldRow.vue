<script setup lang="ts">
import { Check, Copy, ExternalLink, Eye, EyeOff } from "lucide-vue-next";
import { computed, onUnmounted, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { copyField, fieldLabel } from "../actions";
import { vaultReveal } from "../api";
import SecretText from "./SecretText.vue";

/**
 * One line of an open item. Clicking the line copies it, in Rust: a hidden
 * value reaches the page only when its eye is pressed, and leaves it again
 * after a while.
 */
const props = defineProps<{
  itemId: string;
  field: string;
  label?: string;
  /** Null when it is hidden. */
  value: string | null;
  mono?: boolean;
  /** Offers to open the value in the browser. */
  link?: boolean;
}>();
const emit = defineEmits<{ open: [] }>();

const HIDE_AFTER_MS = 60_000;

const title = computed(() => fieldLabel(props.field, props.label));
const shown = ref<string | null>(null);
const copied = ref(false);
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

async function copy(): Promise<void> {
  copied.value = await copyField(props.itemId, props.field, title.value);
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copied.value = false), 1500);
}

function hide(): void {
  clearTimeout(hideTimer);
  shown.value = null;
}

async function toggle(): Promise<void> {
  if (shown.value !== null) {
    hide();
    return;
  }
  try {
    shown.value = await vaultReveal(props.itemId, props.field);
    hideTimer = setTimeout(hide, HIDE_AFTER_MS);
  } catch (e) {
    useToast().error(`Couldn't show the ${title.value.toLowerCase()}`, (e as IpcError).message);
  }
}

onUnmounted(() => {
  hide();
  clearTimeout(copiedTimer);
});
defineExpose({ toggle });
</script>

<template>
  <div
    class="group flex min-h-[54px] items-center gap-1 border-b pr-2 transition-colors last:border-b-0 hover:bg-accent/50"
    :data-testid="`field-${field}`"
  >
    <button
      type="button"
      class="min-w-0 flex-1 self-stretch py-2 pl-4 pr-2 text-left focus-visible:outline-offset-[-2px]"
      :aria-label="`Copy ${title}`"
      @click="copy"
    >
      <span class="block text-xs text-muted-foreground">{{ title }}</span>
      <span class="mt-0.5 block text-[13.5px] leading-5" :class="mono && 'font-mono text-[13px]'">
        <template v-if="value !== null"
          ><span class="block truncate" :title="value">{{ value }}</span></template
        >
        <SecretText v-else-if="shown !== null" :text="shown" />
        <span v-else class="tracking-[2px] text-muted-foreground" aria-hidden="true">••••••••••••</span>
      </span>
    </button>
    <slot />
    <Button
      v-if="value === null"
      variant="ghost"
      size="icon"
      class="size-8 text-muted-foreground"
      :aria-label="shown === null ? `Show ${title}` : `Hide ${title}`"
      :title="shown === null ? 'Show' : 'Hide'"
      :aria-pressed="shown !== null"
      @click="toggle"
    >
      <Eye v-if="shown === null" />
      <EyeOff v-else />
    </Button>
    <Button
      v-if="link"
      variant="ghost"
      size="icon"
      class="size-8 text-muted-foreground"
      :aria-label="`Open ${value} in the browser`"
      title="Open in the browser"
      @click="emit('open')"
    >
      <ExternalLink />
    </Button>
    <Button
      variant="ghost"
      size="icon"
      class="size-8 text-muted-foreground"
      tabindex="-1"
      aria-hidden="true"
      title="Copy"
      @click="copy"
    >
      <Check v-if="copied" class="text-success" />
      <Copy v-else />
    </Button>
  </div>
</template>
