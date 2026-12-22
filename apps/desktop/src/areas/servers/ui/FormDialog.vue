<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";

import type { FormErrors } from "../useServer";

/**
 * A form in a dialog: Enter sends it, Escape closes it, and what the server
 * refused is said above the buttons. It stays open while it is being sent.
 */
const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    action: string;
    busy?: boolean;
    disabled?: boolean;
    danger?: boolean;
    width?: "md" | "lg" | "xl";
    errors?: FormErrors;
  }>(),
  { width: "md", errors: undefined },
);
const emit = defineEmits<{ "update:open": [boolean]; submit: [] }>();

const form = useId();
const element = ref<HTMLFormElement | null>(null);

/** The first field, once the dialog has settled its own focus. */
watch(
  element,
  (el) => {
    if (!el) return;
    setTimeout(() => (el.querySelector<HTMLElement>("[autofocus]") ?? el.querySelector<HTMLElement>("input:not([type=checkbox]):not([disabled]), textarea, select"))?.focus(), 0);
  },
  { flush: "post" },
);
const message = computed(() => props.errors?.message.value ?? null);

function submit(): void {
  if (!props.busy && !props.disabled) emit("submit");
}
</script>

<template>
  <DialogFrame :open="open" :title="title" :width="width" :locked="busy" @update:open="emit('update:open', $event)">
    <form :id="form" ref="element" class="space-y-4" @submit.prevent="submit">
      <slot />
      <InfoBanner v-if="message" variant="destructive">{{ message }}</InfoBanner>
    </form>
    <template v-if="$slots['footer-start']" #footer-start><slot name="footer-start" /></template>
    <template #footer>
      <Button variant="outline" :disabled="busy" @click="emit('update:open', false)">Cancel</Button>
      <Button type="submit" :form="form" :variant="danger ? 'destructive' : 'default'" :disabled="busy || disabled">
        <Spinner v-if="busy" class="size-4 text-current" />
        {{ action }}
      </Button>
    </template>
  </DialogFrame>
</template>
