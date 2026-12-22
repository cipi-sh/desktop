<script setup lang="ts">
import { FilePenLine } from "lucide-vue-next";
import { nextTick } from "vue";

import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";

import { useUnsaved } from "../unsaved";

/** Asks before a form with changes is thrown away. */
defineProps<{ name: string }>();
const { asking, settle } = useUnsaved();

/** The dialog closes before it confirms: only a close with no answer means no. */
function closed(): void {
  void nextTick(() => asking.value && settle(false));
}
</script>

<template>
  <ConfirmDialog
    :open="asking"
    title="Discard your changes?"
    confirm-label="Discard changes"
    tone="danger"
    :icon="FilePenLine"
    @update:open="$event || closed()"
    @confirm="settle(true)"
  >
    What you changed in {{ name || "the new item" }} is not saved yet.
  </ConfirmDialog>
</template>
