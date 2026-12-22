<script setup lang="ts">
import { Plus } from "lucide-vue-next";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";

import { methodLabel } from "../../lib/balancer";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status, { type Tone } from "../../ui/Status.vue";
import { useServer, useServerData } from "../../useServer";
import NewBalancer from "./balancers/NewBalancer.vue";

interface Row {
  name: string;
  mode: "http" | "tcp";
  domain?: string | null;
  port?: number | null;
  method: string;
  maintenance?: boolean;
  failsafe?: boolean;
  health?: boolean;
  canary?: boolean;
  tls?: boolean;
  backends: number;
  serving: number;
  down: number;
  drained: number;
}

const { id } = useServer();
const balancers = useServerData("balancers", (api) => api.get<{ balancers?: Row[] }>("/balancers"));
const rows = computed(() => balancers.data.value?.balancers ?? []);
const creating = ref(false);
function state(r: Row): { tone: Tone; word: string } {
  if (r.maintenance) return { tone: "warn", word: "In maintenance" };
  if (r.failsafe) return { tone: "bad", word: "Every server fails its check" };
  if (r.down) return { tone: "bad", word: `${r.serving} of ${r.backends} serving, ${r.down} down` };
  return { tone: r.drained ? "warn" : "ok", word: `${r.serving} of ${r.backends} serving${r.drained ? `, ${r.drained} drained` : ""}` };
}
</script>

<template>
  <ServerPage title="Balancers" :refreshing="balancers.refreshing.value" @refresh="balancers.refresh()">
    <Remote v-slot="{}" :from="balancers" what="Balancers" height="240px">
      <Section title="Balancers" description="This server in front of others, Cipi servers with the same app or any other: one domain over several web servers, a TCP port over several databases." :count="rows.length" flush>
        <template #actions><Button size="sm" @click="creating = true"><Plus /> New balancer</Button></template>
        <DataTable
          label="Balancers"
          :rows="rows"
          :row-key="(r) => r.name"
          empty="None on this server. Create one to spread a site, or a database port, over several servers."
          :columns="[
            { key: 'name', label: 'Balancer' },
            { key: 'answers', label: 'Answers', mono: true },
            { key: 'state', label: 'State' },
            { key: 'method', label: 'Shares', from: 'lg' },
          ]"
        >
          <template #name="{ row }"><RouterLink :to="`/servers/${id}/balancers/${row.name}`" class="font-medium underline-offset-4 hover:text-brand hover:underline">{{ row.name }}</RouterLink></template>
          <template #answers="{ row }">{{ row.mode === "http" ? row.domain : `TCP port ${row.port}` }}</template>
          <template #state="{ row }"><Status :tone="state(row).tone">{{ state(row).word }}</Status></template>
          <template #method="{ row }"><span class="text-muted-foreground">{{ methodLabel(row.mode, row.method) }}{{ row.canary ? ", with a canary" : "" }}{{ row.health ? "" : ", not checked" }}</span></template>
        </DataTable>
      </Section>
      <NewBalancer v-if="creating" :taken="rows.map((r) => r.name)" @close="creating = false" />
    </Remote>
  </ServerPage>
</template>
