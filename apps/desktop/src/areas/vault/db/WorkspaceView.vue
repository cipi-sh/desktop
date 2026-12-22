<script setup lang="ts">
import { ArrowLeft, ArrowRightLeft, Download, Ellipsis, PanelLeft, Pencil, PlugZap, Unplug, Upload } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, type FunctionalComponent } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Spinner from "@/components/ui/Spinner.vue";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { cn } from "@/lib/utils";

import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";
import AskDialog from "./AskDialog.vue";
import ConnectionDialog from "./ConnectionDialog.vue";
import DefinitionView from "./DefinitionView.vue";
import { openDialog } from "./dialogs";
import EngineMark from "./EngineMark.vue";
import { ENGINES, parseLocalId } from "./engines";
import EnvironmentMark from "./EnvironmentMark.vue";
import JobsMenu from "./JobsMenu.vue";
import { useJobs } from "./jobs";
import OverviewTab from "./OverviewTab.vue";
import { loadQueries } from "./queries";
import QueryTab from "./QueryTab.vue";
import { recall } from "./remember";
import KeyList from "./redis/KeyList.vue";
import KeysFileDialog from "./redis/KeysFileDialog.vue";
import NewKeyDialog from "./redis/NewKeyDialog.vue";
import RedisPane from "./redis/RedisPane.vue";
import { loadKeyspaces, redisSpace, scan } from "./redis/store";
import SchemaTree from "./SchemaTree.vue";
import TableTab from "./TableTab.vue";
import TabStrip from "./TabStrip.vue";
import WorkspaceDialogs from "./WorkspaceDialogs.vue";
import { activeTab, connect, disconnect, loadTable, openQuery, reopenTab, structureChanged, workspace } from "./workspace";

/** One open database: what it holds on the left, tabs on the right. */
const route = useRoute();
const router = useRouter();
const { open: vaultOpen, items } = useVault();

const id = computed(() => String(route.params["id"] ?? ""));
const ws = computed(() => workspace(id.value));
const local = computed(() => parseLocalId(id.value));
const item = computed(() => items.value.find((i) => i.id === id.value) ?? null);
const name = computed(() => ws.value.opened?.name ?? item.value?.name ?? (local.value ? `Local ${ENGINES[local.value.engine].label}` : "Database"));
const engine = computed(() => ws.value.opened?.engine ?? item.value?.engine ?? local.value?.engine ?? "mysql");
const redis = computed(() => engine.value === "redis");
const tab = computed(() => activeTab(ws.value));
const mayChange = computed(() => !!ws.value.opened && !ws.value.opened.read_only);
const known = computed(() => local.value !== null || item.value !== null);

/** This computer's own databases need no vault. */
const Through: FunctionalComponent = (_, { slots }) => slots["default"]?.();

/** Opens it as soon as it can be: at once for this computer's own, else once
 *  the vault is open. Again when the user is back from the SSH server that
 *  wanted something first. */
watch(
  [id, () => local.value !== null || (vaultOpen.value && item.value !== null)],
  ([, ready]) => {
    if (ready && (ws.value.state === "idle" || ws.value.sshStep)) void connect(ws.value);
    if (ready) void loadQueries(id.value);
  },
  { immediate: true },
);

const editing = ref(false);
async function onEdited(): Promise<void> {
  const mine = ws.value;
  await disconnect(mine);
  await connect(mine);
}

// The keys of a workspace, and what the menu's Find, New and Refresh do

const tree = shallowRef<{ focus: () => void } | null>(null);
const pane = shallowRef<{ refresh?: () => void; find?: () => void } | null>(null);
const keyDialog = ref<"create" | "export" | "import" | null>(null);

function create(): void {
  if (ws.value.state !== "open") return;
  if (!redis.value) openQuery(ws.value);
  else if (mayChange.value) keyDialog.value = "create";
}
function onKey(event: KeyboardEvent): void {
  if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== "t" || redis.value) return;
  event.preventDefault();
  reopenTab(ws.value);
}
let clear: () => void = () => {};
let quiet: () => void = () => {};
onMounted(() => {
  clear = registerViewActions({
    find: () => {
      showTree.value = true;
      requestAnimationFrame(() => tree.value?.focus());
    },
    create,
    refresh: () => pane.value?.refresh?.(),
  });
  quiet = useJobs().onFinished((job) => {
    const mine = job.kind === "import" ? job.connection === id.value : false;
    if (!mine || ws.value.state !== "open") return;
    if (redis.value) {
      void scan(ws.value);
      void loadKeyspaces(ws.value);
      return;
    }
    void structureChanged(ws.value);
    const now = activeTab(ws.value);
    if (now?.kind === "table") void loadTable(ws.value, now, { fresh: true });
  });
});
onBeforeUnmount(() => {
  clear();
  quiet();
  openDialog.value = null;
});

// The tree's width

// Names of keys are longer than names of tables, so each kind has its own.
const treeKey = computed(() => (redis.value ? "cipi.db.keys" : "cipi.db.tree"));
const usualWidth = computed(() => (redis.value ? 320 : 236));
const width = ref(236);
const showTree = ref(true);
watch(
  treeKey,
  (key) => {
    const kept = recall<{ width: number; shown: boolean }>(localStorage, key);
    width.value = kept?.width ?? usualWidth.value;
    showTree.value = kept?.shown ?? true;
  },
  { immediate: true },
);
watch([width, showTree], () => localStorage.setItem(treeKey.value, JSON.stringify({ width: width.value, shown: showTree.value })));
function onResize(event: PointerEvent): void {
  const from = event.clientX;
  const before = width.value;
  const move = (e: PointerEvent): void => {
    width.value = Math.min(560, Math.max(170, before + e.clientX - from));
  };
  const up = (): void => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  event.preventDefault();
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

/** The page goes first, and takes the id in the route with it. */
async function leave(): Promise<void> {
  const mine = ws.value;
  await router.push("/vault/databases");
  await disconnect(mine);
}
const redisDatabase = computed(() => (ws.value.state === "open" && redis.value ? redisSpace(ws.value).database : 0));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="workspace" @keydown="onKey">
    <PageHeader :title="name">
      <template #actions>
        <JobsMenu />
        <DropdownMenu v-if="ws.opened">
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="sm" class="w-8 px-0" aria-label="More" title="More"><Ellipsis /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="min-w-[220px]">
            <template v-if="!redis && (ws.database || engine === 'sqlite')">
              <DropdownMenuItem @select="openDialog = { type: 'export_database', database: ws.database, tables: [] }"><Download class="size-3.5" /> Export the database</DropdownMenuItem>
              <DropdownMenuItem v-if="mayChange" @select="openDialog = { type: 'import', database: ws.database, table: null }"><Upload class="size-3.5" /> Import a file</DropdownMenuItem>
              <DropdownMenuItem v-if="engine !== 'sqlite'" @select="openDialog = { type: 'copy', database: ws.database, tables: [] }"><ArrowRightLeft class="size-3.5" /> Copy to another database</DropdownMenuItem>
              <DropdownMenuSeparator />
            </template>
            <DropdownMenuItem v-if="item" @select="editing = true"><Pencil class="size-3.5" /> Edit the connection</DropdownMenuItem>
            <DropdownMenuItem @select="leave"><Unplug class="size-3.5" /> Disconnect</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button v-if="ws.state === 'open' && !redis" variant="outline" size="sm" @click="openQuery(ws)">New query</Button>
      </template>
    </PageHeader>

    <component :is="local ? Through : VaultGate">
      <div class="flex h-9 shrink-0 items-center gap-2.5 border-b bg-card px-3 text-[12.5px]" :class="ws.opened?.environment === 'production' && 'border-b-destructive/60'">
        <RouterLink to="/vault/databases" class="grid size-6 place-items-center text-muted-foreground hover:text-foreground" title="All databases" aria-label="All databases"><ArrowLeft class="size-4" /></RouterLink>
        <button v-if="ws.state === 'open'" type="button" :class="cn('grid size-6 place-items-center text-muted-foreground hover:text-foreground', showTree && 'bg-muted')" :title="showTree ? 'Hide the list' : 'Show the list'" :aria-label="showTree ? 'Hide the list' : 'Show the list'" :aria-pressed="showTree" @click="showTree = !showTree">
          <PanelLeft class="size-4" />
        </button>
        <EngineMark :engine="engine" class="size-6 text-[10px]" />
        <template v-if="ws.opened">
          <span class="selectable truncate font-mono text-xs text-muted-foreground" :title="ws.opened.address">{{ ws.opened.address }}</span>
          <span class="truncate text-xs text-faint max-lg:hidden">
            {{ [ENGINES[engine].label + " " + ws.opened.server.version, ws.opened.through_ssh ? "through SSH" : ws.opened.server.encrypted ? "encrypted" : ""].filter(Boolean).join(", ") }}
          </span>
          <span class="ml-auto" />
          <span v-if="ws.opened.read_only" class="shrink-0 border px-1.5 text-[11px] font-medium leading-[18px] text-muted-foreground">Read-only</span>
          <EnvironmentMark :environment="ws.opened.environment" />
        </template>
      </div>

      <div v-if="!known" class="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <div>
          <p class="text-sm font-semibold">This connection is not in the vault</p>
          <p class="mt-1 text-[13px] text-muted-foreground">It may have been deleted, or moved to the trash.</p>
        </div>
        <Button variant="outline" @click="router.push('/vault/databases')">All databases</Button>
      </div>
      <div v-else-if="ws.state === 'connecting' || ws.state === 'idle'" class="flex flex-1 flex-col items-center justify-center gap-3 text-[13px] text-muted-foreground" role="status">
        <Spinner class="size-5" /> Connecting to {{ name }}
      </div>
      <div v-else-if="ws.state === 'failed'" class="flex flex-1 items-center justify-center p-8" data-testid="connect-failed">
        <div class="w-full max-w-[480px]">
          <PlugZap class="size-7 text-destructive" aria-hidden="true" />
          <h3 class="mt-4 font-display text-xl font-bold tracking-tight">Not connected to {{ name }}</h3>
          <p class="selectable mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{{ ws.error }}</p>
          <div class="mt-5 flex gap-2">
            <Button v-if="ws.sshStep" @click="router.push(ws.sshStep.path)">{{ ws.sshStep.label }}</Button>
            <Button :variant="ws.sshStep ? 'outline' : 'default'" @click="connect(ws)">Try again</Button>
            <Button v-if="item" variant="ghost" @click="editing = true">Edit the connection</Button>
            <Button v-else variant="ghost" @click="router.push('/services')">Open Services</Button>
          </div>
        </div>
      </div>

      <template v-else>
        <div v-if="ws.sshStep" class="flex shrink-0 items-center gap-3 border-b bg-warning/10 px-4 py-2 text-[13px]" role="alert" data-testid="ssh-step">
          <span class="min-w-0 flex-1">The connection was lost, and the server on the way needs you before it opens again.</span>
          <Button size="sm" @click="router.push(ws.sshStep.path)">{{ ws.sshStep.label }}</Button>
        </div>
        <div class="flex min-h-0 flex-1">
          <div v-if="showTree" class="relative shrink-0 border-r bg-background" :style="{ width: `${width}px` }">
            <KeyList v-if="redis" ref="tree" :key="`keys-${id}`" :ws="ws" @create="keyDialog = 'create'" @export="keyDialog = 'export'" @import="keyDialog = 'import'" />
            <SchemaTree v-else ref="tree" :key="id" :ws="ws" />
            <div class="absolute -right-[3px] top-0 z-20 h-full w-[6px] cursor-col-resize hover:bg-brand/40" role="separator" aria-orientation="vertical" aria-label="Width of the list" @pointerdown="onResize" @dblclick="width = usualWidth" />
          </div>
          <RedisPane v-if="redis" ref="pane" :key="`${id}-${redisDatabase}`" class="min-w-0 flex-1" :ws="ws" @create="keyDialog = 'create'" />
          <div v-else class="flex min-w-0 flex-1 flex-col">
            <TabStrip :ws="ws" />
            <div class="min-h-0 flex-1">
              <OverviewTab v-if="!tab" ref="pane" :key="id" :ws="ws" />
              <TableTab v-else-if="tab.kind === 'table'" ref="pane" :key="tab.id" :ws="ws" :tab="tab" />
              <QueryTab v-else-if="tab.kind === 'query'" ref="pane" :key="`q-${tab.id}`" :ws="ws" :tab="tab" />
              <DefinitionView v-else ref="pane" :key="`d-${tab.id}`" class="h-full" :ws="ws" :database="tab.database" :object="tab.object" :name="tab.title" />
            </div>
          </div>
        </div>
      </template>
    </component>

    <WorkspaceDialogs v-if="ws.state === 'open' && !redis" :ws="ws" />
    <NewKeyDialog v-if="keyDialog === 'create'" :ws="ws" @close="keyDialog = null" />
    <KeysFileDialog v-else-if="keyDialog" :ws="ws" :direction="keyDialog" @close="keyDialog = null" />
    <ConnectionDialog v-if="editing" :item-id="id" @close="editing = false" @saved="onEdited" />
    <AskDialog />
  </div>
</template>
