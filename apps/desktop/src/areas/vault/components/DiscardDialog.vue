<script setup lang="ts">
import { FilePenLine } from "lucide-vue-next";

import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";

import { useUnsaved } from "../unsaved";

/** Asks before a form with changes is thrown away. */
defineProps<{ name: string }>();
const { asking, settle } = useUnsaved();
</script>

<template>
  <ConfirmDialog
    :open="asking"
    title="Discard your changes?"
    confirm-label="Discard changes"
    tone="danger"
    :icon="FilePenLine"
    @update:open="$event || settle(false)"
    @confirm="settle(true)"
  >
    What you changed in {{ name || "the new item" }} is not saved yet.
  </ConfirmDialog>
</template>
