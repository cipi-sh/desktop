<script setup lang="ts">
import { dialogs } from "../state";
import BringDialog from "./BringDialog.vue";
import EnvironmentsDialog from "./EnvironmentsDialog.vue";
import ExportDialog from "./ExportDialog.vue";

/** The dialogs of the area, on every page of it: the sidebar may be folded. */
</script>

<template>
  <BringDialog v-if="dialogs.bring !== null" :start="dialogs.bring" @close="dialogs.bring = null" />
  <ExportDialog v-if="dialogs.export" :collection="dialogs.export" @close="dialogs.export = null" />
  <EnvironmentsDialog v-if="dialogs.environments" @close="dialogs.environments = false" />
</template>
