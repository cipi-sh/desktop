<script setup lang="ts">
import { FileInput, FolderTree, Plus, Search, SearchX, Server, SquareTerminal, Star, TriangleAlert, Zap } from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from "vue-router";

import type { SshData } from "@/areas/vault/api";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import Input from "@/components/ui/Input.vue";
import InspectorFrame from "@/components/ui/InspectorFrame.vue";
import { LIST_LABEL } from "@/components/ui/styles";
import { useWideLayout } from "@/composables/useWideLayout";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { cn, humaniseAgo } from "@/lib/utils";

import ConnectionDetail from "../components/ConnectionDetail.vue";
import ConnectionEditor from "../components/ConnectionEditor.vue";
import EnvironmentMark from "../components/EnvironmentMark.vue";
import ImportConfigDialog from "../components/ImportConfigDialog.vue";
import SshPage from "../components/SshPage.vue";
import { groupConnections, matchesConnection, savedAs, type ListFilter } from "../list";
import { address, parseAddress } from "../lib";
import { openSsh, openSshAdHoc } from "../open";
import { useSessions } from "../sessions";
import { listFilter } from "../settings";
import { useSsh } from "../useSsh";

const route = useRoute();
const router = useRouter();
const wide = useWideLayout();
const { connections, loading, error, refresh, connection, projectName } = useSsh();
const { ofItem } = useSessions();

const query = ref("");
const search = ref<InstanceType<typeof Input> | null>(null);
const list = ref<HTMLElement | null>(null);
const importing = ref(false);
const editing = ref(Boolean(route.query.edit));
const dirty = ref(false);
/** Where the user was going when asked about unsaved changes. */
const leaving = ref("");
const asking = ref(false);

const selectedId = computed(() => (route.params.id ? String(route.params.id) : null));
const isNew = computed(() => selectedId.value === "new");
const selected = computed(() => connection(selectedId.value));
const missing = computed(() => selectedId.value !== null && !isNew.value && !loading.value && !selected.value);
/** `?host=…` fills in a new connection, for a server open without being saved. */
const start = computed<Partial<SshData>>(() => ({
  ...(route.query.host ? { host: String(route.query.host) } : {}),
  ...(route.query.port ? { port: Number(route.query.port) } : {}),
  ...(route.query.username ? { username: String(route.query.username) } : {}),
}));

const chips = computed(() => {
  const count = (key: ListFilter) => connections.value.filter((c) => matchesConnection(c, key, "")).length;
  return [
    { key: "all" as const, label: "All", count: count("all") },
    { key: "favourites" as const, label: "Favourites", count: count("favourites") },
    { key: "recent" as const, label: "Recent", count: count("recent") },
    { key: "production" as const, label: "Production", count: count("production") },
  ];
});
const found = computed(() =>
  connections.value.filter((c) => matchesConnection(c, listFilter.value, query.value, projectName(c.project_id))),
);
const groups = computed(() => groupConnections(found.value, listFilter.value, projectName));
const rows = computed(() => groups.value.flatMap((g) => g.items));
/** What is typed can be the address of a server that is not saved. */
const typed = computed(() => {
  const address = parseAddress(query.value);
  return savedAs(connections.value, address) ? null : address;
});

function select(id: string | null): void {
  void router.push(id ? `/vault/ssh/${id}` : "/vault/ssh");
}
watch(selectedId, () => {
  editing.value = false;
  dirty.value = false;
});
watch(
  [wide, rows, selectedId, () => loading.value],
  () => {
    if (wide.value && selectedId.value === null && route.name === "vault-ssh" && !route.query.opening && rows.value[0]) {
      void router.replace(`/vault/ssh/${rows.value[0].id}`);
    }
  },
  { immediate: true },
);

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
    leaving.value = isNew.value ? "/vault/ssh" : "";
    asking.value = true;
    return;
  }
  editing.value = false;
  if (isNew.value) select(null);
}
function saved(id: string): void {
  editing.value = false;
  dirty.value = false;
  if (id !== selectedId.value) void router.replace(`/vault/ssh/${id}`);
}

function connectTyped(): void {
  if (typed.value) void openSshAdHoc(typed.value);
  else if (rows.value.length) void openSsh({ itemId: (rows.value.find((r) => r.id === selectedId.value) ?? rows.value[0]).id });
}

function move(step: number): void {
  if (!rows.value.length) return;
  const at = rows.value.findIndex((r) => r.id === selectedId.value);
  const next = rows.value[Math.min(rows.value.length - 1, Math.max(0, at < 0 ? 0 : at + step))];
  select(next.id);
  void nextTick(() => list.value?.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" }));
}
function onListKey(event: KeyboardEvent): void {
  if (event.key === "ArrowDown") move(1);
  else if (event.key === "ArrowUp") move(-1);
  else if (event.key === "Enter") connectTyped();
  else return;
  event.preventDefault();
}

let forget: () => void = () => {};
onMounted(() => {
  forget = registerViewActions({
    find: () => search.value?.focus(),
    create: () => select("new"),
    refresh: () => void refresh(),
  });
});
onUnmounted(() => forget());
</script>

<template>
  <SshPage title="SSH">
    <template v-if="connections.length" #actions>
      <Button variant="outline" size="sm" @click="importing = true"><FileInput /> Import</Button>
      <Button size="sm" variant="outline" @click="select('new')">
        <Plus /> New connection
      </Button>
    </template>

    <AsyncState :loading="loading" :error="connections.length ? null : error?.message" pad="h-full" @retry="refresh">
      <div v-if="!connections.length && !isNew" class="flex h-full flex-col">
        <EmptyState
          page
          :icon="Server"
          title="No servers yet"
          description="Save a server once, then open its terminal or its files from here, or from anywhere with the search."
        >
          <div class="flex gap-2">
            <Button @click="select('new')"><Plus /> New connection</Button>
            <Button variant="outline" @click="importing = true"><FileInput /> Import from ~/.ssh/config</Button>
          </div>
        </EmptyState>
      </div>

      <div v-else class="flex h-full min-h-0">
        <div class="flex min-w-0 flex-1 flex-col pl-4 pt-4">
          <div class="shrink-0 space-y-3 pr-4">
            <div class="relative">
              <Search
                class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <Input
                ref="search"
                v-model="query"
                class="bg-card pl-9"
                placeholder="Search, or type user@host to connect"
                aria-label="Search connections, or type an address"
                @keydown="onListKey"
              />
            </div>
            <FilterChips v-if="connections.length" v-model="listFilter" :chips="chips" label="Filter connections" />
          </div>

          <button
            v-if="typed"
            type="button"
            class="mr-4 mt-3 flex items-center gap-3 border border-brand/45 bg-selected px-3 py-2.5 text-left text-[13px]"
            data-testid="ssh-quick-connect"
            @click="connectTyped"
          >
            <Zap class="size-4 shrink-0 text-brand" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">
              Connect to
              <span class="font-mono font-semibold">
                {{ address({ host: typed.host, port: typed.port ?? 22, username: typed.username ?? "" }) }}
              </span>
              without saving it
            </span>
            <kbd class="shrink-0 border bg-background px-1.5 text-[11px] text-muted-foreground">Enter</kbd>
          </button>

          <div
            ref="list"
            class="mt-1 min-h-0 flex-1 overflow-y-auto pb-4 pr-4 focus:outline-none"
            role="listbox"
            tabindex="0"
            aria-label="SSH connections"
            @keydown="onListKey"
          >
            <template v-for="group in groups" :key="group.key">
              <h3 v-if="group.label" :class="LIST_LABEL">{{ group.label }}</h3>
              <div v-else class="h-2" />
              <div
                v-for="c in group.items"
                :key="c.id"
                role="option"
                :aria-selected="c.id === selectedId"
                :data-id="c.id"
                :class="
                  cn(
                    'group/row flex h-[52px] cursor-pointer items-center gap-3 border px-3 transition-colors',
                    c.id === selectedId ? 'border-brand/45 bg-selected' : 'border-transparent hover:bg-accent/60',
                  )
                "
                @click="select(c.id)"
                @dblclick="openSsh({ itemId: c.id })"
              >
                <div class="min-w-0 flex-1">
                  <p class="flex items-center gap-2">
                    <span class="truncate text-[13.5px] font-semibold leading-tight">{{ c.name }}</span>
                    <Star v-if="c.favorite" class="size-3 shrink-0 fill-current text-brand" aria-label="Favourite" />
                    <span
                      v-if="ofItem(c.id)?.state === 'open'"
                      class="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
                    >
                      <span class="size-2 bg-live" aria-hidden="true" /> Connected
                    </span>
                  </p>
                  <p class="mt-0.5 truncate font-mono text-xs leading-tight text-muted-foreground">{{ address(c) }}</p>
                </div>
                <EnvironmentMark :environment="c.environment" class="group-hover/row:hidden" />
                <span
                  v-if="c.last_used_at && c.environment === 'none'"
                  class="shrink-0 text-xs text-faint group-hover/row:hidden"
                  >{{ humaniseAgo(c.last_used_at) }}</span
                >
                <span class="hidden shrink-0 items-center gap-1 group-hover/row:flex">
                  <Button
                    variant="outline"
                    size="sm"
                    class="h-7 px-2.5"
                    :aria-label="`Open a terminal on ${c.name}`"
                    @click.stop="openSsh({ itemId: c.id })"
                  >
                    <SquareTerminal class="!size-3.5" /> Terminal
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    class="h-7 px-2.5"
                    :aria-label="`Browse the files of ${c.name}`"
                    @click.stop="openSsh({ itemId: c.id, view: 'files' })"
                  >
                    <FolderTree class="!size-3.5" /> Files
                  </Button>
                </span>
              </div>
            </template>
            <p v-if="!connections.length && !typed" class="mt-3 text-[13px] text-muted-foreground">
              The connections you save are listed here.
            </p>
            <EmptyState
              v-else-if="!rows.length && !typed"
              class="mt-4"
              :icon="SearchX"
              title="No connection matches"
              :description="query ? 'Type user@host to connect without saving it.' : 'Nothing under this filter yet.'"
            >
              <Button variant="outline" size="sm" @click="((query = ''), (listFilter = 'all'))">Show all</Button>
            </EmptyState>
          </div>
        </div>

        <div
          v-if="wide"
          class="w-[56%] max-w-[720px] shrink-0 border-l"
          :class="{ 'grid place-items-center': !selected && !isNew }"
        >
          <p v-if="missing" class="text-[13px] text-muted-foreground">This connection is not in the vault any more.</p>
          <p v-else-if="!selected && !isNew" class="text-[13px] text-muted-foreground">Choose a connection.</p>
          <InspectorFrame v-else mode="panel" shown label="Connection" testid="ssh-inspector">
            <ConnectionEditor
              v-if="isNew || editing"
              :id="isNew ? null : selectedId"
              :key="selectedId ?? 'new'"
              :start="start"
              @saved="saved"
              @cancel="cancelEdit"
              @dirty="dirty = $event"
            />
            <ConnectionDetail
              v-else-if="selected"
              :connection="selected"
              @edit="editing = true"
              @select="select"
              @close="select(null)"
            />
          </InspectorFrame>
        </div>
        <InspectorFrame
          v-else
          mode="drawer"
          :shown="isNew || selected !== undefined"
          label="Connection"
          testid="ssh-inspector"
          @close="select(null)"
        >
          <ConnectionEditor
            v-if="isNew || editing"
            :id="isNew ? null : selectedId"
            :key="selectedId ?? 'new'"
            :start="start"
            @saved="saved"
            @cancel="cancelEdit"
            @dirty="dirty = $event"
          />
          <ConnectionDetail
            v-else-if="selected"
            :connection="selected"
            closable
            @edit="editing = true"
            @select="select"
            @close="select(null)"
          />
        </InspectorFrame>
      </div>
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
