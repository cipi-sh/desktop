<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";

import type { Server } from "../api";
import { addingServer, editingServer, importingServers, removingServer } from "./dialogs";
import ImportDialog from "./ImportDialog.vue";
import RemoveDialog from "./RemoveDialog.vue";
import ServerDialog from "./ServerDialog.vue";

/** The windows about connections, mounted once by the sidebar. What one was
 *  about stays while it closes, so that its title does not blink. */
const editing = shallowRef<Server | null>(null);
const removing = shallowRef<Server | null>(null);
watch([addingServer, editingServer], ([adding, server]) => {
  if (adding) editing.value = null;
  else if (server) editing.value = server;
});
watch(removingServer, (server) => {
  if (server) removing.value = server;
});
const formOpen = computed(() => addingServer.value || editingServer.value !== null);

function closeForm(open: boolean): void {
  if (open) return;
  addingServer.value = false;
  editingServer.value = null;
}
</script>

<template>
  <ServerDialog :open="formOpen" :server="editing" @update:open="closeForm" />
  <ImportDialog v-model:open="importingServers" />
  <RemoveDialog :open="removingServer !== null" :server="removing" @update:open="(open) => !open && (removingServer = null)" />
</template>
