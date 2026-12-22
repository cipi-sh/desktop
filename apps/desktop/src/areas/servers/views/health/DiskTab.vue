<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";

import { count, num, sizeKb, sizeMb } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import ShareBar from "../../ui/charts/ShareBar.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status from "../../ui/Status.vue";
import { useServerData } from "../../useServer";

interface AppDisk {
  app: string;
  files_kb: number;
  database_kb: number;
  total_kb: number;
  percent?: number;
  limit_gb: number | null;
  limit_percent: number | null;
  over_limit?: boolean;
}
interface Disk {
  disk?: { mount?: string; size_gb?: number; used_gb?: number; free_gb?: number; used_percent?: number };
  apps?: AppDisk[];
  apps_total_gb?: number;
  other_gb?: number;
}
interface EngineDisk {
  engine: string;
  databases?: { name: string; size_mb: number | null; keys?: number; documents?: number }[];
  on_disk_mb: number | null;
  memory_mb: number | null;
  note?: string | null;
}

const disk = useServerData("disk", (api) => api.get<Disk>("/disk"));
const engines = useServerData("disk/dbs", (api) => api.get<EngineDisk[]>("/disk/dbs"));
const NAMES: Record<string, string> = { mariadb: "MariaDB", mysql: "MySQL", pgsql: "PostgreSQL", postgresql: "PostgreSQL", valkey: "Valkey", redis: "Valkey", meilisearch: "Meilisearch" };

const gb = (v: number | undefined): string => sizeMb((v ?? 0) * 1024);
const parts = computed(() => {
  const d = disk.data.value;
  return [
    { key: "apps", label: "Apps", value: d?.apps_total_gb ?? 0, ink: "blue" as const },
    { key: "other", label: "System, logs, other databases and backups", value: d?.other_gb ?? 0, ink: "violet" as const },
    { key: "free", label: "Free", value: d?.disk?.free_gb ?? 0, ink: "quiet" as const },
  ];
});
const apps = computed(() => [...(disk.data.value?.apps ?? [])].sort((a, b) => (b.total_kb ?? 0) - (a.total_kb ?? 0)));
const limitTone = (a: AppDisk): "ok" | "warn" | "bad" => (a.over_limit ? "bad" : (a.limit_percent ?? 0) >= 90 ? "warn" : "ok");
const measure = (): void => {
  void disk.refresh({ force: true });
  void engines.refresh({ force: true });
};
const contents = (e: EngineDisk): string => count(e.databases?.length ?? 0, e.engine === "meilisearch" ? "index" : "database", e.engine === "meilisearch" ? "indexes" : "databases");
</script>

<template>
  <Remote v-slot="{ data }" :from="disk" what="Disk" height="320px">
    <Section :title="`Disk ${data.disk?.mount ?? '/'}`">
      <template #actions><Button variant="outline" size="sm" :disabled="disk.refreshing.value || engines.refreshing.value" @click="measure"><RefreshCw /> Measure again</Button></template>
      <p class="mb-4 text-[13px]">
        <span class="font-display text-xl font-semibold">{{ Math.round(data.disk?.used_percent ?? 0) }}%</span>
        <span class="ml-2 text-muted-foreground">used, {{ gb(data.disk?.used_gb) }} of {{ gb(data.disk?.size_gb) }}. {{ gb(data.disk?.free_gb) }} free.</span>
      </p>
      <ShareBar :parts="parts" label="What the disk is used for" :format="(v) => gb(v)" />
    </Section>
    <Section title="Apps" description="The files are the app's home: releases, shared files, logs. The largest first." :count="apps.length" flush>
      <DataTable
        label="Disk used by the apps"
        :rows="apps"
        :row-key="(a) => a.app"
        empty="No app on this server."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'files', label: 'Files', align: 'right', mono: true },
          { key: 'database', label: 'Database', align: 'right', mono: true },
          { key: 'total', label: 'Total', align: 'right', mono: true },
          { key: 'share', label: 'Of the disk', align: 'right', mono: true, from: 'md' },
          { key: 'limit', label: 'Limit' },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" /></template>
        <template #files="{ row }">{{ sizeKb(row.files_kb) }}</template>
        <template #database="{ row }">{{ row.database_kb ? sizeKb(row.database_kb) : "-" }}</template>
        <template #total="{ row }">{{ sizeKb(row.total_kb) }}</template>
        <template #share="{ row }">{{ (num(row.percent) ?? 0).toFixed(1) }}%</template>
        <template #limit="{ row }">
          <Status v-if="row.limit_gb !== null" :tone="limitTone(row)">{{ row.limit_percent }}% of {{ row.limit_gb }} GB{{ row.over_limit ? ", over it" : "" }}</Status>
          <span v-else class="text-faint">None</span>
        </template>
      </DataTable>
      <template #note>
        <span class="flex flex-wrap items-center gap-x-1.5">A limit warns and blocks nothing. It is set on the server: <CopyText value="sudo cipi app limits <app> --disk=<GB>" label="command" /></span>
      </template>
    </Section>
  </Remote>
  <Section title="Databases" description="What each engine keeps, on disk and in memory. Measuring them can take some seconds." flush>
    <Remote v-slot="{ data: found }" :from="engines" what="The size of the databases" height="160px" bare>
      <p v-if="!found.length" class="px-5 py-6 text-[13px] text-muted-foreground">No database engine on this server.</p>
      <div v-for="engine in found" :key="engine.engine" class="border-b px-5 py-4 last:border-b-0">
        <p class="flex flex-wrap items-baseline gap-x-4 text-[13px]">
          <span class="font-medium">{{ NAMES[engine.engine] ?? engine.engine }}</span>
          <span class="text-xs text-muted-foreground">{{ contents(engine) }}</span>
          <span v-if="engine.memory_mb !== null" class="text-xs text-muted-foreground"><span class="font-mono">{{ sizeMb(engine.memory_mb) }}</span> in memory</span>
          <span v-if="engine.note" class="text-xs text-muted-foreground">{{ engine.note }}</span>
          <span v-if="engine.on_disk_mb !== null" class="ml-auto font-mono text-[12.5px]">{{ sizeMb(engine.on_disk_mb) }} on disk</span>
        </p>
        <ul class="mt-2 grid gap-x-8 md:grid-cols-2">
          <li v-for="db in [...(engine.databases ?? [])].sort((a, b) => (b.size_mb ?? 0) - (a.size_mb ?? 0))" :key="db.name" class="flex justify-between gap-4 border-t py-1.5 font-mono text-[12.5px]">
            <span class="truncate">{{ db.name }}</span>
            <span class="shrink-0 text-muted-foreground">
              <template v-if="db.keys !== undefined">{{ count(db.keys, "key") }}</template>
              <template v-if="db.documents !== undefined">{{ count(db.documents, "document") }}, </template>
              <template v-if="db.size_mb !== null">{{ sizeMb(db.size_mb) }}</template>
            </span>
          </li>
        </ul>
      </div>
    </Remote>
  </Section>
</template>
