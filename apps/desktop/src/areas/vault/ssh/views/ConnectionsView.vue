<script setup lang="ts">
import { FileInput, FileQuestion, Plus, TriangleAlert } from "lucide-vue-next";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from "vue-router";

import type { SshData } from "@/areas/vault/api";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import ConnectionDetail from "../components/ConnectionDetail.vue";
import ConnectionEditor from "../components/ConnectionEditor.vue";
import ImportConfigDialog from "../components/ImportConfigDialog.vue";
import SshHome from "../components/SshHome.vue";
import SshPage from "../components/SshPage.vue";
import { focusSearch } from "../listState";
import { useSsh } from "../useSsh";

/** The server chosen in the sidebar: what it is, or its form. With none
 *  chosen, the quickest way to one. */
const route = useRoute();
const router = useRouter();
const { connections, loading, error, refresh, connection } = useSsh();

const importing = ref(false);
const editing = ref(Boolean(route.query.edit));
const dirty = ref(false);
/** Where the user was going when asked about unsaved changes. */
const leaving = ref("");
const asking = ref(false);

const selectedId = computed(() => (route.params.id ? String(route.params.id) : null));
const isNew = computed(() => selectedId.value === "new");
const selected = computed(() => connection(selectedId.value));
/** `?host=…` fills in a new connection, for a server open without being saved. */
const start = computed<Partial<SshData>>(() => ({
  ...(route.query.host ? { host: String(route.query.host) } : {}),
  ...(route.query.port ? { port: Number(route.query.port) } : {}),
  ...(route.query.username ? { username: String(route.query.username) } : {}),
}));
const title = computed(() => (isNew.value ? "New connection" : (selected.value?.name ?? "SSH")));

function select(id: string | null): void {
  void router.push(id ? `/ssh/${id}` : "/ssh");
}
watch([selectedId, () => route.query.edit], ([, edit]) => {
  editing.value = Boolean(edit);
  dirty.value = false;
});

function guard(to: { fullPath: string }): boolean {
  if (!dirty.value) return true;
  leaving.value = to.fullPath;
  asking.value = true;
  return false;
}
onBeforeRouteUpdate(guard);
onBeforeRouteLeave(guard);
function discard(): void {
  dirty.value = false;
  editing.value = false;
  if (leaving.value) void router.push(leaving.value);
}
function cancelEdit(): void {
  if (dirty.value) {
    leaving.value = isNew.value ? "/ssh" : "";
    asking.value = true;
    return;
  }
  editing.value = false;
  if (isNew.value) select(null);
}
function saved(id: string): void {
  editing.value = false;
  dirty.value = false;
  if (id !== selectedId.value) void router.replace(`/ssh/${id}`);
}

let forget: () => void = () => {};
onMounted(() => {
  forget = registerViewActions({ find: focusSearch, create: () => select("new"), refresh: () => void refresh() });
});
onUnmounted(() => forget());
</script>

<template>
  <SshPage :title="title">
    <template #actions>
      <Button variant="outline" size="sm" @click="importing = true"><FileInput /> Import</Button>
      <Button v-if="!isNew" size="sm" variant="outline" @click="select('new')"><Plus /> New connection</Button>
    </template>

    <AsyncState :loading="loading" :error="connections.length ? null : error?.message" pad="h-full" @retry="refresh">
      <div v-if="isNew || (editing && selected)" class="mx-auto h-full max-w-[760px] border-x" data-testid="ssh-inspector">
        <ConnectionEditor
          :id="isNew ? null : selectedId"
          :key="selectedId ?? 'new'"
          :start="start"
          @saved="saved"
          @cancel="cancelEdit"
          @dirty="dirty = $event"
        />
      </div>
      <div v-else-if="selected" class="mx-auto h-full max-w-[760px] border-x" data-testid="ssh-inspector">
        <ConnectionDetail :connection="selected" @edit="editing = true" @select="select" @close="select(null)" />
      </div>
      <EmptyState
        v-else-if="selectedId"
        page
        :icon="FileQuestion"
        title="This connection is not in the vault"
        description="It may be in the trash, or replaced by an import."
      >
        <Button variant="outline" @click="router.push('/vault/trash')">Look in the trash</Button>
      </EmptyState>
      <SshHome v-else @create="select('new')" @import="importing = true" />
    </AsyncState>

    <ImportConfigDialog v-model:open="importing" />
    <ConfirmDialog
      v-model:open="asking"
      title="Leave without saving?"
      confirm-label="Discard changes"
      tone="danger"
      :icon="TriangleAlert"
      @confirm="discard"
    >
      What you changed in this connection is lost.
    </ConfirmDialog>
  </SshPage>
</template>
