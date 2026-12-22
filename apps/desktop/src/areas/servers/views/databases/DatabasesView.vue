<script setup lang="ts">
import { Archive, ArchiveRestore, Database as DatabaseIcon, KeyRound, Link2, Plus, Search, SearchX, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { segment, toServerError } from "../../api";
import { ago, count, fullDate, size, str } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import Meter from "../../ui/Meter.vue";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import ServerPage from "../../ui/ServerPage.vue";
import type { Column } from "../../ui/table";
import { useActions, useServer, useServerData } from "../../useServer";
import { engineLabel, type Engine } from "../apps/app";
import { useStored } from "../../useStored";
import { lastBackup, rememberBackup } from "./backups";
import CreateDatabaseDialog from "./CreateDatabaseDialog.vue";
import { keyOf, pick, realOnes, type By, type Database } from "./dbs";
import LinkDialog from "./LinkDialog.vue";
import RestoreDialog from "./RestoreDialog.vue";
import { sending, stopSending } from "./sending";

/** The databases of a server: back up, restore, a new password. Dropping one
 *  is left to the server's own command line, as Cipi wants it. */
const { id, server } = useServer();
const { run, isBusy } = useActions();
const dbs = useServerData<Database[]>("dbs", (api) => api.get("/dbs"));
const engineData = useServerData<{ default?: string | null; local?: boolean; engines?: Engine[] }>("dbs/engines", (api) => api.get("/dbs/engines"));

const all = computed(() => realOnes(dbs.data.value ?? []));
const engines = computed(() => (engineData.data.value?.engines ?? []).filter((e) => ["installed", "running"].includes(e.status ?? "installed")));
const standard = computed(() => str(engineData.data.value?.default) || str(engines.value.find((e) => e.default)?.engine));
const none = computed(() => engineData.data.value?.local === false);
const oldServer = computed(() => !!engineData.error.value && toServerError(engineData.error.value).unsupported);
const label = (engine?: string | null): string => engineLabel(engine || "mariadb", engines.value) || str(engine);
/** A server that keeps links says so on each row, even when there is none. */
const links = computed(() => all.value.length === 0 || all.value.some((db) => db.link !== undefined));

const search = ref("");
const engine = useStored<string>("dbs.engine", "all");
const by = useStored<By>("dbs.by", "name");
const chips = computed(() => {
  const counts = new Map(engines.value.map((e) => [e.engine, 0]));
  for (const db of all.value) counts.set(db.engine || "mariadb", (counts.get(db.engine || "mariadb") ?? 0) + 1);
  return [{ key: "all", label: "All", count: all.value.length }, ...[...counts].map(([key, n]) => ({ key, label: label(key), count: n }))];
});
const chosen = computed(() => (chips.value.some((chip) => chip.key === engine.value) ? engine.value : "all"));
const rows = computed(() => pick(all.value, { engine: chosen.value, search: search.value, by: by.value }));
const columns = computed<Column[]>(() => [
  { key: "name", label: "Database" },
  ...(links.value ? [{ key: "app", label: "App" }] : []),
  { key: "engine", label: "Engine", from: "md" },
  { key: "size", label: "Size", align: "right" },
  { key: "backup", label: "Last backup from here", from: "lg" },
  { key: "actions", label: "", align: "right", class: "w-[150px]" },
]);

const creating = ref(false);
const restoring = ref<Database | null>(null);
const linking = ref<Database | null>(null);
const dropping = ref<Database | null>(null);
const underway = computed(() => [...sending.values()].filter((one) => one.server === id));
const busy = (db: Database): boolean => isBusy(`dbs/${keyOf(db)}`);

const backup = (db: Database): Promise<boolean> =>
  run(`dbs/${keyOf(db)}`, (api) => api.post(`/dbs/${segment(db.name)}/backup`, { engine: db.engine || undefined }), {
    label: `Back up ${db.name}`,
    done: `${db.name} is backed up`,
    after: (_, job) => {
      const file = str(job?.result?.file) || job?.outcome?.backupFile;
      if (file) rememberBackup(id, keyOf(db), file);
    },
  });
const password = (db: Database): Promise<boolean> =>
  run(`dbs/${keyOf(db)}`, (api) => api.post(`/dbs/${segment(db.name)}/password`, { engine: db.engine || undefined }), {
    label: `New password for ${db.name}`,
    confirm: { title: `Give ${db.name} a new password?`, body: `The old one stops working at once. Until ${db.app ? `${db.app} has` : "its apps have"} the new one as DB_PASSWORD in the .env, ${db.app ? "it" : "they"} cannot read the database.`, action: "New password", icon: KeyRound },
    done: `${db.name} has a new password`,
    show: true,
  });
function refresh(): void {
  void dbs.refresh();
  void engineData.refresh();
}
</script>

<template>
  <ServerPage title="Databases" :refreshing="dbs.refreshing.value" @refresh="refresh">
    <template #actions><Button :disabled="none" @click="creating = true"><Plus /> New database</Button></template>

    <div v-for="one in underway" :key="one.id" class="flex items-center gap-5 border bg-card px-5 py-3 text-[13px]" role="status">
      <div class="min-w-0 flex-1">
        <p class="mb-2 flex items-baseline gap-3"><span class="truncate">Sending <span class="font-mono text-[12.5px]">{{ one.file }}</span> for {{ one.database }}</span><span class="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{{ size(one.sent) }} of {{ size(one.total) }}</span></p>
        <Meter :percent="one.total ? (one.sent / one.total) * 100 : 0" :warn="101" :bad="101" label="Sent" />
      </div>
      <Button variant="outline" size="sm" :disabled="one.stopping" @click="stopSending(one)">Stop</Button>
    </div>

    <Remote v-slot="{ error }" :from="dbs" what="Databases" height="20rem">
      <EmptyState v-if="none && all.length === 0" :icon="DatabaseIcon" title="No database server on this machine" description="Its apps read their databases elsewhere, such as Amazon RDS. Install MariaDB, MySQL or PostgreSQL to keep some here.">
        <RouterLink v-slot="{ navigate }" :to="`/servers/${id}/engines`" custom><Button variant="outline" @click="navigate">See the engines</Button></RouterLink>
      </EmptyState>
      <EmptyState v-else-if="all.length === 0" :icon="DatabaseIcon" :title="`No databases on ${server?.name ?? 'this server'} yet`" description="A Laravel app gets its own when it is created. Make one here for anything else.">
        <Button variant="outline" @click="creating = true"><Plus /> New database</Button>
      </EmptyState>
      <div v-else class="space-y-4">
        <InfoBanner v-if="error" variant="warning">Showing what was read before. {{ error.message }}</InfoBanner>
        <div class="flex items-start gap-3">
          <FilterChips class="min-w-0 flex-1" :chips="chips" :model-value="chosen" label="Filter by engine" @update:model-value="engine = $event" />
          <SegmentedControl v-model="by" aria-label="Order by" variant="plain" size="sm" :options="[{ value: 'name', label: 'Name' }, { value: 'size', label: 'Size' }]" />
          <div class="relative w-44 shrink-0 lg:w-56">
            <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
            <Input v-model="search" class="h-7 bg-card pl-8 text-[13px]" placeholder="Name, user, app" aria-label="Search the databases" />
          </div>
        </div>
        <EmptyState v-if="rows.length === 0" :icon="SearchX" title="No database matches" :description="search ? `Nothing here holds “${search}”.` : `There is none on ${label(chosen)}.`"><Button variant="outline" @click="((search = ''), (engine = 'all'))">Show every database</Button></EmptyState>
        <div v-else class="border bg-card">
          <DataTable :rows="rows" :columns="columns" :row-key="keyOf" label="Databases">
            <template #name="{ row }"><span class="selectable font-mono text-[12.5px] font-medium">{{ row.name }}</span><span v-if="row.user && row.user !== row.name" class="block text-xs text-muted-foreground">User {{ row.user }}</span></template>
            <template #app="{ row }"><span v-if="row.app" class="inline-flex items-center gap-2"><AppLink :app="row.app" /><span v-if="row.link === 'linked'" class="text-xs text-faint" title="Linked by hand. The app did not create it.">linked</span></span><span v-else class="text-faint">None</span></template>
            <template #engine="{ row }"><span class="text-muted-foreground">{{ label(row.engine) }}</span></template>
            <template #size="{ row }"><span class="whitespace-nowrap tabular-nums">{{ row.size ?? "-" }}</span></template>
            <template #backup="{ row }"><span v-if="lastBackup(id, keyOf(row))" class="text-muted-foreground" :title="`${fullDate(lastBackup(id, keyOf(row))?.at)}, in ${lastBackup(id, keyOf(row))?.file}`">{{ ago(lastBackup(id, keyOf(row))?.at) }}</span><span v-else class="text-faint">-</span></template>
            <template #actions="{ row }">
              <div class="flex items-center justify-end gap-1">
                <Button variant="ghost" size="sm" :disabled="busy(row)" @click="backup(row)"><Spinner v-if="busy(row)" class="size-3.5" /><Archive v-else /> Back up</Button>
                <RowMenu
                  :name="row.name"
                  :actions="[
                    { label: 'Restore from a dump', icon: ArchiveRestore, blocked: busy(row) ? 'Wait for what is running' : null, run: () => void (restoring = row) },
                    { label: 'New password', icon: KeyRound, blocked: busy(row) ? 'Wait for what is running' : null, run: () => void password(row) },
                    row.link !== undefined && row.link !== 'own' && { label: row.link === 'linked' ? 'Change its app' : 'Link to an app', icon: Link2, run: () => void (linking = row) },
                    { label: 'Delete', icon: Trash2, danger: true, run: () => void (dropping = row) },
                  ]"
                />
              </div>
            </template>
          </DataTable>
        </div>
        <p class="text-xs text-muted-foreground">
          {{ rows.length === all.length ? count(all.length, "database") : `${rows.length} of ${count(all.length, "database")}` }}. Backups go to <code class="font-mono">/home/cipi/backups</code> on the server.
          <template v-if="oldServer">This server is too old to list its engines.</template>
          <RouterLink v-else :to="`/servers/${id}/engines`" class="underline underline-offset-2 hover:text-foreground">Engines, slow queries and recovery to a point in time</RouterLink>
        </p>
      </div>
    </Remote>

    <CreateDatabaseDialog v-model:open="creating" :engines="engines" :standard="standard" :databases="all" :links="links" />
    <RestoreDialog :database="restoring" @close="restoring = null" />
    <LinkDialog :database="linking" @close="linking = null" />
    <DialogFrame :open="!!dropping" :title="`Delete ${dropping?.name}`" @update:open="!$event && (dropping = null)">
      <div class="space-y-3 text-[13px] leading-relaxed">
        <p>Cipi deletes a database only from the server itself, so that a token alone can never do it. Back it up first, then run:</p>
        <CopyText :value="`sudo cipi db delete ${dropping?.name}${dropping?.engine ? ` --engine=${dropping.engine}` : ''}`" label="the command" block />
        <p v-if="dropping?.app" class="text-warning">{{ dropping.app }} stops working without it.</p>
      </div>
      <template #footer><Button variant="outline" @click="dropping = null">Close</Button></template>
    </DialogFrame>
  </ServerPage>
</template>
