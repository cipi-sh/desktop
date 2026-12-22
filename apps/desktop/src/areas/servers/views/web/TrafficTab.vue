<script setup lang="ts">
import { computed } from "vue";

import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Switch from "@/components/ui/Switch.vue";

import { num, size } from "../../lib/format";
import { RANGES } from "../../lib/metrics";
import AppLink from "../../ui/AppLink.vue";
import DataTable from "../../ui/DataTable.vue";
import Figure from "../../ui/Figure.vue";
import Figures from "../../ui/Figures.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import { useRanged } from "../../useRanged";
import { useActions, useServerData } from "../../useServer";
import { useStored } from "../../useStored";

interface Row {
  app: string;
  requests: number;
  bytes: number;
  visitors: number;
  errors: number;
  not_found: number;
  bots: number;
  p95_ms: number | null;
}
interface Traffic {
  timing_enabled?: boolean;
  apps?: Row[];
}

const range = useStored("traffic.range", "24h");
const traffic = useRanged("traffic", range, (api, of) => api.get<Traffic>("/traffic", { query: { range: of } }));
const timing = useServerData("traffic/timing", (api) => api.get<{ enabled?: boolean }>("/traffic/timing"));
const { run, isBusy } = useActions();

const rows = computed(() => [...(traffic.value.value?.apps ?? [])].sort((a, b) => b.requests - a.requests));
const total = (key: "requests" | "bytes" | "errors" | "not_found"): number => rows.value.reduce((n, r) => n + (num(r[key]) ?? 0), 0);
const most = computed(() => Math.max(1, ...rows.value.map((r) => r.requests)));
const whole = (n: number | null | undefined): string => (n ?? 0).toLocaleString("en-US");
const timed = computed(() => timing.data.value?.enabled ?? traffic.value.value?.timing_enabled ?? false);

const setTiming = (on: boolean): void =>
  void run("traffic/timing", (api) => api.put("/traffic/timing", { enabled: on }), {
    label: on ? "Log how long requests take" : "Stop logging how long requests take",
    confirm: {
      title: on ? "Add the time to every app's log?" : "Take the time out of every app's log?",
      body: "The nginx configuration of every site changes and nginx is reloaded. A tool of yours that reads the logs sees two more fields, or two fewer, at the end of each line.",
      action: on ? "Add it" : "Take it out",
      calm: true,
    },
    refresh: ["traffic/timing", "traffic"],
  });
</script>

<template>
  <div class="flex items-center gap-3">
    <SegmentedControl v-model="range" :options="RANGES" variant="plain" aria-label="Period" />
    <span class="text-xs text-muted-foreground">From the access logs, as they are now</span>
  </div>
  <Remote v-slot="{}" :from="traffic.from" what="Traffic" height="320px">
    <div class="space-y-8 transition-opacity" :class="traffic.stale.value ? 'opacity-60' : ''">
      <Figures :columns="4">
        <Figure label="Requests" :value="whole(total('requests'))" />
        <Figure label="Sent to visitors" :value="size(total('bytes'))" />
        <Figure label="Failed" :value="whole(total('errors'))" note="answers 5xx" :tone="total('errors') ? 'bad' : undefined" />
        <Figure label="Not found" :value="whole(total('not_found'))" note="answers 404" />
      </Figures>
      <Section title="Apps" description="Open an app for its pages, its visitors' addresses and its slowest requests." :count="rows.length" flush>
        <DataTable
          label="Traffic of the apps"
          :rows="rows"
          :row-key="(r) => r.app"
          empty="No app on this server."
          :columns="[
            { key: 'app', label: 'App' },
            { key: 'requests', label: 'Requests', class: 'w-[28%]' },
            { key: 'visitors', label: 'Addresses', align: 'right', mono: true, from: 'lg' },
            { key: 'bots', label: 'Bots', align: 'right', mono: true, from: 'lg' },
            { key: 'bytes', label: 'Sent', align: 'right', mono: true },
            { key: 'errors', label: '5xx', align: 'right', mono: true },
            { key: 'not_found', label: '404', align: 'right', mono: true },
            { key: 'p95', label: '95% under', align: 'right', mono: true },
          ]"
        >
          <template #app="{ row }"><AppLink :app="row.app" section="traffic" /></template>
          <template #requests="{ row }">
            <span class="flex items-center gap-3">
              <span class="h-1.5 flex-1 bg-muted" aria-hidden="true"><span class="block h-full bg-brand" :style="{ width: `${(row.requests / most) * 100}%` }" /></span>
              <span class="w-20 text-right font-mono text-[12.5px]">{{ whole(row.requests) }}</span>
            </span>
          </template>
          <template #visitors="{ row }">{{ whole(row.visitors) }}</template>
          <template #bots="{ row }">{{ row.bots ?? 0 }}%</template>
          <template #bytes="{ row }">{{ size(row.bytes) }}</template>
          <template #errors="{ row }"><span :class="row.errors ? 'text-destructive' : ''">{{ whole(row.errors) }}</span></template>
          <template #not_found="{ row }">{{ whole(row.not_found) }}</template>
          <template #p95="{ row }">{{ row.p95_ms == null ? "-" : `${row.p95_ms} ms` }}</template>
        </DataTable>
      </Section>
      <Section title="How long requests take" description="nginx does not write it by itself. With this on, every line of the logs ends with the time of the request and the app's share of it, and each app shows its slowest paths.">
        <label class="flex items-center gap-3 text-[13px]">
          <Switch :model-value="timed" :disabled="isBusy('traffic/timing')" aria-label="Log how long requests take" @update:model-value="setTiming" />
          <span>{{ timed ? "In the logs" : "Not in the logs" }}</span>
        </label>
      </Section>
    </div>
  </Remote>
</template>
