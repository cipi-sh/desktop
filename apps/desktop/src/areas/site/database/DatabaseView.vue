<script setup lang="ts">
import { DatabaseZap, Play } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

import { useVault } from "@/areas/vault/useVault";
import ConnectionDialog from "@/areas/vault/db/ConnectionDialog.vue";
import { ENGINES } from "@/areas/vault/db/engines";
import { chooseDatabase, connect, loadDatabases, OVERVIEW, workspace } from "@/areas/vault/db/workspace";
import WorkspaceView from "@/areas/vault/db/WorkspaceView.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { createDatabase, startService, type IpcError } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";

import { lingering } from "./lingering";
import SourceMenu from "./SourceMenu.vue";
import { look, sourcesOf, whyNone, type Source } from "./sources";

/** The database of a site without leaving it: all of Databases, on what the
 *  settings of the site name, with tabs that are only its own. */
const props = defineProps<{ site: SiteEntry }>();
const emit = defineEmits<{ go: [tab: string] }>();
const { items, refresh } = useVault();

const facts = shallowRef<Awaited<ReturnType<typeof look>> | null>(null);
const problem = ref("");
async function load(): Promise<void> {
  problem.value = "";
  try {
    facts.value = await look(props.site);
  } catch (e) {
    problem.value = (e as IpcError).message;
  }
}

// ── which one ──
const KEPT = `cipi.site.database.${props.site.name}`;
/** The one chosen last, and the database the settings named then. */
const kept = ((): { id?: string; named?: string } => {
  try {
    return (JSON.parse(localStorage.getItem(KEPT) ?? "{}") ?? {}) as { id?: string; named?: string };
  } catch {
    return {};
  }
})();
const chosen = ref(kept.id ?? "");
const sources = computed(() => (facts.value ? sourcesOf(props.site, facts.value.settings, facts.value.services, items.value) : []));
const picked = computed(() => sources.value.find((s) => s.id === chosen.value) ?? sources.value.find((s) => s.group === "site") ?? null);
const why = computed(() => (facts.value ? whyNone(facts.value.settings, sources.value) : ""));
const stopped = computed(() => !!picked.value?.service && picked.value.service.state !== "running");
const closed = ref(false);

/** A database that the settings began to name since the last time is shown;
 *  otherwise the one that was being looked at is. */
function ready(source: Source): void {
  const ws = workspace(source.id);
  lingering(ws);
  const { database } = source;
  if (!database || (kept.named === database && ws.database)) return;
  kept.named = database;
  keep();
  ws.active = OVERVIEW;
  if (ws.state === "open") void chooseDatabase(ws, database);
  else ws.database = database;
}
const keep = (): void => localStorage.setItem(KEPT, JSON.stringify({ id: chosen.value || undefined, named: kept.named }));
function pick(source: Source): void {
  closed.value = false;
  chosen.value = source.id;
  keep();
}
const shown = shallowRef<Source | null>(null);
watch(
  () => (stopped.value || closed.value ? null : picked.value),
  (now) => {
    if (now && now.id !== shown.value?.id) ready(now);
    shown.value = now;
  },
);

// ── what is in the way ──
const starting = ref(false);
async function start(): Promise<void> {
  const source = picked.value;
  if (!source?.service) return;
  starting.value = true;
  problem.value = "";
  try {
    await startService(source.service.service);
    await load();
    const ws = workspace(source.id);
    if (ws.state === "failed") void connect(ws);
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    starting.value = false;
  }
}
const ws = computed(() => (shown.value ? workspace(shown.value.id) : null));
/** The database of the settings, when the service has none called that. */
const lacking = computed(() => {
  const name = shown.value?.group === "site" && shown.value.service ? shown.value.database : "";
  return name && ws.value?.state === "open" && ws.value.databases.length && !ws.value.databases.some((d) => d.name === name) ? name : "";
});
const noFile = computed(() => shown.value?.engine === "sqlite" && shown.value.group === "site" && ws.value?.state === "failed");
const making = ref(false);
async function make(): Promise<void> {
  const [name, source] = [lacking.value, shown.value];
  if (!name || !source?.service || !ws.value) return;
  making.value = true;
  problem.value = "";
  try {
    await createDatabase(source.service.service, name);
    await loadDatabases(ws.value);
    await chooseDatabase(ws.value, name);
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    making.value = false;
  }
}

const creating = ref(false);
async function onSaved(id: string, open: boolean): Promise<void> {
  await refresh();
  if (!open) return;
  closed.value = false;
  chosen.value = id;
  keep();
}

/** Back from Services or from the editor, the settings may be others. */
const again = (): void => void (document.visibilityState === "visible" && load());
onMounted(() => {
  void load();
  document.addEventListener("visibilitychange", again);
});
onBeforeUnmount(() => document.removeEventListener("visibilitychange", again));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="site-database-tab">
    <WorkspaceView v-if="shown" :key="shown.id" :connection="shown.id" class="min-h-0 flex-1" @left="closed = true">
      <template #source><SourceMenu :sources="sources" :picked="shown" @pick="pick" @create="creating = true" /></template>
      <template #notice>
        <div v-if="lacking || noFile || problem" class="flex shrink-0 items-center gap-3 border-b bg-warning/10 px-4 py-2 text-[13px]" role="status" data-testid="database-notice">
          <p class="min-w-0 flex-1">
            <template v-if="problem">{{ problem }}</template>
            <template v-else-if="lacking">The settings name <span class="font-mono text-[12.5px]">{{ lacking }}</span>, and {{ shown.detail }} has no database called that.</template>
            <template v-else>The project has no database file yet. The wizard makes it, with its tables.</template>
          </p>
          <Button v-if="lacking" size="sm" class="h-7" :disabled="making" @click="make"><Spinner v-if="making" class="!size-3.5 text-current" />Create it</Button>
          <Button v-if="lacking || noFile" size="sm" variant="outline" class="h-7" @click="emit('go', 'setup')">Set up the site</Button>
        </div>
      </template>
    </WorkspaceView>

    <template v-else-if="facts">
      <div class="flex h-9 shrink-0 items-center border-b bg-card pl-1.5 pr-2"><SourceMenu :sources="sources" :picked="picked" @pick="pick" @create="creating = true" /></div>
      <EmptyState v-if="picked && closed" page :icon="DatabaseZap" :title="`${picked.label} is closed`" description="Its tabs are kept for when you open it again.">
        <Button @click="closed = false">Open it</Button>
      </EmptyState>
      <EmptyState v-else-if="picked" page :icon="DatabaseZap" :title="`${picked.service?.display_name ?? ENGINES[picked.engine].label} is not running`" :description="problem || `${picked.label} is in it.`">
        <Button :disabled="starting" data-testid="start-database" @click="start"><Spinner v-if="starting" class="!size-3.5 text-current" /><Play v-else />Start it</Button>
      </EmptyState>
      <EmptyState v-else page :icon="DatabaseZap" title="No database of its own, yet" :description="why">
        <div class="flex justify-center gap-2">
          <Button @click="emit('go', 'setup')">Set up the site</Button>
          <Button variant="outline" @click="creating = true">New connection</Button>
        </div>
      </EmptyState>
    </template>
    <EmptyState v-else-if="problem" page title="The settings of the site could not be read" :description="problem"><Button variant="outline" @click="load">Try again</Button></EmptyState>
    <div v-else class="flex flex-1 items-center justify-center"><Spinner class="size-5 text-muted-foreground" /></div>
    <ConnectionDialog v-if="creating" :item-id="null" @close="creating = false" @saved="onSaved" />
  </div>
</template>
