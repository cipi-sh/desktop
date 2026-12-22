<script setup lang="ts">
import { computed } from "vue";

import CopyDialog from "./CopyDialog.vue";
import { openDialog } from "./dialogs";
import ExportDialog from "./ExportDialog.vue";
import ImportDialog from "./ImportDialog.vue";
import SaveQueryDialog from "./SaveQueryDialog.vue";
import StructureDialog from "./StructureDialog.vue";
import type { Workspace } from "./workspace";

/** The one dialog a workspace has open, whoever asked for it. */
defineProps<{ ws: Workspace }>();
const dialog = computed(() => openDialog.value);
const close = (): void => {
  openDialog.value = null;
};
</script>

<template>
  <template v-if="dialog">
    <ExportDialog v-if="dialog.type === 'export_table' || dialog.type === 'export_result' || dialog.type === 'export_database'" :ws="ws" :dialog="dialog" @close="close" />
    <ImportDialog v-else-if="dialog.type === 'import'" :ws="ws" :dialog="dialog" @close="close" />
    <CopyDialog v-else-if="dialog.type === 'copy'" :ws="ws" :dialog="dialog" @close="close" />
    <SaveQueryDialog v-else-if="dialog.type === 'save_query'" :ws="ws" :tab="dialog.tab" @close="close" />
    <StructureDialog v-else :ws="ws" :dialog="dialog" @close="close" />
  </template>
</template>
