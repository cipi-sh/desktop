<script setup lang="ts">
import { Trash2 } from "lucide-vue-next";

import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { vaultPurgeItems, type ItemSummary } from "../api";
import { plural } from "../lists";
import { useVault } from "../useVault";

/** Deletes trashed items for good. Without `items`, all of them. */
const props = defineProps<{ open: boolean; items: readonly ItemSummary[] | null }>();
const emit = defineEmits<{ "update:open": [boolean]; done: [] }>();

const { trash, refresh } = useVault();
const toast = useToast();

async function purge(): Promise<void> {
  try {
    const count = await vaultPurgeItems(props.items?.map((i) => i.id) ?? null);
    await refresh();
    toast.success(`${plural(count, "item")} deleted`);
    emit("done");
  } catch (e) {
    toast.error("Couldn't delete", (e as IpcError).message);
  }
}
</script>

<template>
  <ConfirmDialog
    :open="open"
    :title="
      !items
        ? 'Empty the trash?'
        : items.length === 1
          ? `Delete ${items[0].name} for good?`
          : `Delete ${items.length} items for good?`
    "
    :confirm-label="items ? 'Delete for good' : 'Empty the trash'"
    tone="danger"
    :icon="Trash2"
    @update:open="emit('update:open', $event)"
    @confirm="purge"
  >
    {{ items ? "" : `This deletes ${plural(trash.length, "item")}. ` }}Their passwords and notes cannot be brought back,
    unless a backup has them.
  </ConfirmDialog>
</template>
