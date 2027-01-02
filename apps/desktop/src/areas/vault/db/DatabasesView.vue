<script setup lang="ts">
import { Plus } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";
import AskDialog from "./AskDialog.vue";
import ConnectionDialog from "./ConnectionDialog.vue";
import DatabaseDetail from "./DatabaseDetail.vue";
import DatabasesHome from "./DatabasesHome.vue";
import JobsMenu from "./JobsMenu.vue";
import { focusSearch, select, selected } from "./listState";
import { openDatabase } from "./open";

/** The connection chosen in the sidebar. With none chosen, the databases of
 *  this computer and those used last. */
const route = useRoute();
const router = useRouter();
const { items, open } = useVault();

const current = computed(() => items.value.find((i) => i.kind === "database" && i.id === selected.value) ?? null);
const editing = ref<{ id: string | null } | null>(null);
watch(
  () => route.query,
  ({ item, new: asked }) => {
    if (item) select(String(item));
    if (asked) editing.value = { id: null };
    if (item || asked) void router.replace({ path: "/databases" });
  },
  { immediate: true },
);
let clear: () => void = () => {};
onMounted(() => {
  clear = registerViewActions({ find: focusSearch, create: () => (editing.value = { id: null }) });
});
onBeforeUnmount(() => clear());

function onSaved(id: string, now: boolean): void {
  select(id);
  if (now) void openDatabase({ itemId: id });
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="current?.name ?? 'Databases'">
      <template #actions>
        <JobsMenu />
        <Button v-if="open" variant="outline" size="sm" @click="editing = { id: null }"><Plus /> New connection</Button>
      </template>
    </PageHeader>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <VaultGate v-if="current || !open">
        <DatabaseDetail v-if="current" :item="current" data-testid="connection-detail" @edit="editing = { id: current.id }" @select="select" />
      </VaultGate>
      <DatabasesHome v-if="!current && open" @create="editing = { id: null }" />
    </div>
    <ConnectionDialog v-if="editing" :item-id="editing.id" :project-id="current?.project_id ?? null" @close="editing = null" @saved="onSaved" />
    <AskDialog />
  </div>
</template>
