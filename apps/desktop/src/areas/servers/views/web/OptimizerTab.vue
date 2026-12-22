<script setup lang="ts">
import { Download } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";

import { ago, count } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";

interface Row {
  app: string;
  enabled?: boolean;
  applied_at?: string | null;
  version?: number;
  summary?: { rules?: number; redirects?: number; languages?: string[] } | null;
}

const optimizer = useServerData("optimizer", (api) => api.get<{ apps?: Row[] }>("/optimizer"));
const engine = useServerData("optimizer/engine", (api) => api.get<{ installed?: boolean; version?: string }>("/optimizer/engine"));
const { run, isBusy } = useActions();
const rows = computed(() => optimizer.data.value?.apps ?? []);
const install = (): void => void run("optimizer/engine", (api) => api.post("/optimizer/engine/install"), { label: "Install the Optimizer's engine", refresh: ["optimizer/engine", "optimizer"] });
const rules = (r: Row): string => {
  const s = r.summary;
  if (!s) return "None";
  return [count(s.rules ?? 0, "rule"), s.redirects ? count(s.redirects, "redirect") : "", s.languages?.length ? `in ${s.languages.join(", ")}` : ""].filter(Boolean).join(", ");
};
</script>

<template>
  <Remote v-slot="{ data }" :from="engine" what="The engine" optional>
    <Section title="Engine" description="Redirects and headers need nothing. To change the pages themselves on their way out (the head, a text, an element, translations, lazy images) nginx needs its scripting module, once for every app.">
      <template #actions><Button v-if="!data.installed" variant="outline" size="sm" :disabled="isBusy('optimizer/engine')" @click="install"><Download /> Install the module</Button></template>
      <Status :tone="data.installed ? 'ok' : 'warn'">{{ data.installed ? `nginx njs ${data.version ?? ""}` : "Not installed" }}</Status>
    </Section>
  </Remote>
  <Remote v-slot="{}" :from="optimizer" what="The Optimizer" height="240px">
    <Section title="Apps" description="The rules are written on each app's page." :count="rows.length" flush>
      <DataTable
        label="Optimizer of the apps"
        :rows="rows"
        :row-key="(r) => r.app"
        empty="No app on this server."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'state', label: 'State' },
          { key: 'rules', label: 'Rules' },
          { key: 'applied', label: 'Applied', align: 'right', from: 'md' },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" section="optimizer" /></template>
        <template #state="{ row }"><Status :tone="row.enabled ? 'ok' : 'idle'">{{ row.enabled ? "On" : row.summary ? "Off" : "Not used" }}</Status></template>
        <template #rules="{ row }"><span :class="row.summary ? '' : 'text-faint'">{{ rules(row) }}</span></template>
        <template #applied="{ row }"><span class="text-muted-foreground">{{ row.applied_at ? `Version ${row.version}, ${ago(row.applied_at)}` : "-" }}</span></template>
      </DataTable>
    </Section>
  </Remote>
</template>
