<script setup lang="ts">
import { Globe } from "lucide-vue-next";
import { ref, watch } from "vue";

import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import { useToast } from "@/composables/useToast";

import { useBrowsers } from "../browsers";

/** A browser asks for the passwords: wherever the user is, they decide. */
const { waiting, decide, problem } = useBrowsers();
const toast = useToast();

// It stays what it was while the dialog goes.
const shown = ref({ name: "", number: "" });
watch(waiting, (w) => w && (shown.value = { ...w }), { immediate: true });

let allowed = false;
async function closed(): Promise<void> {
  const allow = allowed;
  allowed = false;
  const { name, number } = shown.value;
  if (!(await decide(number, allow))) toast.error("That did not work", problem.value?.message);
  else if (allow) toast.success(`${name} can fill in your passwords`);
}
</script>

<template>
  <ConfirmDialog
    :open="!!waiting"
    :title="`Let ${shown.name || 'this browser'} use your passwords?`"
    confirm-label="Allow"
    tone="primary"
    :icon="Globe"
    @confirm="allowed = true"
    @update:open="$event || closed()"
  >
    <span class="block">Allow it only if the browser shows this same number now:</span>
    <span class="my-4 block text-center font-mono text-[34px] font-semibold leading-none tracking-[10px] text-foreground" data-testid="browser-number">{{
      shown.number
    }}</span>
    <span class="block">It gets a password when you choose it in a page, never all of them. You can disconnect it at any time.</span>
  </ConfirmDialog>
</template>
