<script setup lang="ts">
import { Download } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";

import { ago, count, day, size } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";

interface Row {
  app: string;
  enabled?: boolean;
  since?: string | null;
  retention_months?: number;
  ip_days?: number;
  anonymize?: boolean;
  size_bytes?: number;
}
interface Geo {
  installed?: boolean;
  ranges?: number;
  built_at?: string | null;
}

const analytics = useServerData("analytics", (api) => api.get<{ apps?: Row[] }>("/analytics"));
const geo = useServerData("analytics/geo", (api) => api.get<Geo>("/analytics/geo"));
const { run, isBusy } = useActions();
const rows = computed(() => analytics.data.value?.apps ?? []);
const total = computed(() => rows.value.reduce((n, r) => n + (r.size_bytes ?? 0), 0));
const update = (): void => void run("analytics/geo", (api) => api.post("/analytics/geo/update"), { label: "Download the list of countries", refresh: ["analytics/geo", "analytics"] });
const addresses = (r: Row): string => (r.ip_days === 0 ? "no addresses" : `addresses for ${count(r.ip_days ?? 30, "day")}${r.anonymize ? ", cut to the network" : ""}`);
</script>

<template>
  <Remote v-slot="{}" :from="analytics" what="Analytics" height="240px">
    <Section title="Apps that count their visitors" :description="`Counted on the server from the access logs, with no script on the pages and no cookie. ${size(total)} in all. Turn it on, and set it, on the app's page.`" flush>
      <DataTable
        label="Analytics of the apps"
        :rows="rows"
        :row-key="(r) => r.app"
        empty="No app on this server."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'state', label: 'State' },
          { key: 'kept', label: 'Keeps', from: 'md' },
          { key: 'size', label: 'On disk', align: 'right', mono: true },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" section="analytics" /></template>
        <template #state="{ row }"><Status :tone="row.enabled ? 'ok' : 'idle'">{{ row.enabled ? `On${row.since ? ` since ${day(row.since)}` : ""}` : row.size_bytes ? "Off, what was counted is kept" : "Off" }}</Status></template>
        <template #kept="{ row }"><span class="text-muted-foreground">{{ count(row.retention_months ?? 24, "month") }}, {{ addresses(row) }}</span></template>
        <template #size="{ row }">{{ row.size_bytes ? size(row.size_bytes) : "-" }}</template>
      </DataTable>
    </Section>
  </Remote>
  <Remote v-slot="{ data }" :from="geo" what="The list of countries" optional>
    <Section title="Countries" description="An address is given its country by a list kept on this server: nothing is asked of anyone while counting. The list is the free one of DB-IP (CC BY 4.0), updated every month.">
      <template #actions><Button variant="outline" size="sm" :disabled="isBusy('analytics/geo')" @click="update"><Download /> {{ data.installed ? "Update the list" : "Download the list" }}</Button></template>
      <Status :tone="data.installed ? 'ok' : 'warn'">{{ data.installed ? `${(data.ranges ?? 0).toLocaleString("en-US")} ranges${data.built_at ? `, built ${ago(data.built_at)}` : ""}` : "Not on this server: countries are not told" }}</Status>
    </Section>
  </Remote>
</template>
