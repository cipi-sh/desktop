<script setup lang="ts">
import { Pause, Play } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { ago, moment, num, size, sizeMb } from "../../lib/format";
import { useIntervalFn } from "../../lib/interval";
import { answering, EVENT_TONES, markersOf, RANGES, rounded, sentence, trouble, type AppMetrics, type AppUptime, type Collector, type MetricEvent, type SeriesOf } from "../../lib/metrics";
import AppLink from "../../ui/AppLink.vue";
import { linkCharts } from "../../ui/charts/crosshair";
import Sparkline from "../../ui/charts/Sparkline.vue";
import TimeChart from "../../ui/charts/TimeChart.vue";
import { percentText } from "../../ui/charts/uptime";
import UptimeBars from "../../ui/charts/UptimeBars.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import Figure from "../../ui/Figure.vue";
import Figures from "../../ui/Figures.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status, { type Tone } from "../../ui/Status.vue";
import { useRanged } from "../../useRanged";
import { useServerData } from "../../useServer";
import { useStored } from "../../useStored";

defineEmits<{ configure: [] }>();

interface Overview {
  collector: Collector;
  host?: { values?: Record<string, number | null> };
  apps?: AppMetrics[];
}
const NAMES = "cpu,mem,load1,net_rx,net_tx";
type Name = "cpu" | "mem" | "load1" | "net_rx" | "net_tx";

const range = useStored("metrics.range", "24h");
const live = useStored("metrics.live", true);
linkCharts();

const overview = useServerData("metrics", (api) => api.get<Overview>("/metrics"));
const series = useRanged("metrics/series", range, (api, of) => api.get<SeriesOf<Name>>("/metrics/series", { query: { metrics: NAMES, range: of } }));
const events = useRanged("metrics/events", range, async (api, of) => (await api.get<{ events?: MetricEvent[] }>("/metrics/events", { query: { range: of === "1h" || of === "6h" ? "24h" : of, limit: 100 } })).events ?? []);
const uptime = useServerData("metrics/uptime", async (api) => (await api.get<{ apps?: AppUptime[] }>("/metrics/uptime")).apps ?? []);

const host = computed(() => overview.data.value?.host?.values ?? {});
const apps = computed(() => overview.data.value?.apps ?? []);
const notice = computed(() => (overview.data.value ? trouble(overview.data.value.collector, Date.now() / 1000) : null));
const s = computed(() => series.value.value?.series ?? {});
const markers = computed(() => markersOf(events.value.value ?? []));
const frame = computed(() => ({ from: series.value.value?.from, to: series.value.value?.to, step: series.value.value?.step, stale: series.stale.value, markers: markers.value }));
const percent = (v: number): string => `${rounded(v)}%`;
const rate = (v: number): string => `${size(v)}/s`;
const toneAt = (value: number | null | undefined, warn: number, bad: number): Tone | undefined => (value == null || value < warn ? undefined : value >= bad ? "bad" : "warn");
const say = (value: number | null | undefined, text: (v: number) => string): string => (value == null ? "-" : text(value));
const cell = (a: AppMetrics, name: string, text: (v: number) => string): string => say(num(a.values?.[name]), text);

const allEvents = ref(false);
const shownEvents = computed(() => (allEvents.value ? (events.value.value ?? []) : (events.value.value ?? []).slice(0, 8)));

let turns = 0;
function readAgain(): void {
  void overview.refresh();
  void series.refresh();
  void events.refresh();
}
useIntervalFn(() => {
  turns += 1;
  if (live.value && (turns % 4 === 0 || !["7d", "30d"].includes(range.value))) readAgain();
}, 30_000);
watch(live, (on) => on && readAgain());
</script>

<template>
  <Remote v-slot="{ data }" :from="overview" what="Metrics" height="360px">
    <InfoBanner v-if="notice" variant="warning">
      {{ notice.text }}
      <CopyText v-if="notice.command" :value="notice.command" label="command" class="ml-1" />
      <button v-else type="button" class="ml-1 text-brand underline-offset-4 hover:underline" @click="$emit('configure')">Turn it on</button>
    </InfoBanner>

    <Figures :columns="6">
      <Figure label="CPU" :value="say(host.cpu, percent)" :tone="toneAt(host.cpu, 85, 95)" note="last minute" />
      <Figure label="Memory" :value="say(host.mem, percent)" :note="host.mem_used_mb ? `${sizeMb(host.mem_used_mb)} used` : ''" :tone="toneAt(host.mem, 90, 97)" />
      <Figure label="Load" :value="say(host.load1, rounded)" note="last minute" />
      <Figure label="Disk" :value="say(host.disk, percent)" :tone="toneAt(host.disk, 80, 90)" :note="host.swap ? `swap ${percent(host.swap)}` : ''" />
      <Figure label="Network in" :value="say(host.net_rx, rate)" />
      <Figure label="Network out" :value="say(host.net_tx, rate)" />
    </Figures>

    <section v-if="data.collector.sqlite !== false">
      <header class="mb-3 flex items-center gap-3">
        <SegmentedControl v-model="range" :options="RANGES" variant="plain" aria-label="Period" />
        <span class="text-xs text-muted-foreground">Measured every minute, last {{ ago(data.collector.last_run) }}</span>
        <Button variant="ghost" size="sm" class="ml-auto text-muted-foreground" :aria-pressed="live" @click="live = !live"><component :is="live ? Pause : Play" />{{ live ? "Pause" : "Follow" }}</Button>
      </header>
      <Remote v-slot="{ error }" :from="series.from" what="The charts" height="420px">
        <InfoBanner v-if="error" variant="destructive" class="mb-3">{{ error.message }}</InfoBanner>
        <div class="grid gap-px border bg-border lg:grid-cols-2 [&>*]:min-w-0">
          <div class="bg-card p-5"><TimeChart v-bind="frame" title="CPU" :y-max="100" :format="percent" :series="[{ key: 'cpu', label: 'CPU', ink: 'green', as: 'area', peak: 'highest', points: s.cpu ?? [] }]" /></div>
          <div class="bg-card p-5"><TimeChart v-bind="frame" title="Memory" :y-max="100" :format="percent" :series="[{ key: 'mem', label: 'Memory', ink: 'green', as: 'area', points: s.mem ?? [] }]" /></div>
          <div class="bg-card p-5"><TimeChart v-bind="frame" title="Load" :format="rounded" :series="[{ key: 'load', label: 'Over a minute', ink: 'green', peak: 'highest', points: s.load1 ?? [] }]" /></div>
          <div class="bg-card p-5">
            <TimeChart
              v-bind="frame"
              title="Network"
              steps="bytes"
              :format="rate"
              :series="[
                { key: 'out', label: 'Out', ink: 'blue', points: s.net_tx ?? [] },
                { key: 'in', label: 'In', ink: 'green', points: s.net_rx ?? [] },
              ]"
            />
          </div>
        </div>
      </Remote>
    </section>

    <Section title="Apps" description="The last minute of each: what it uses, what it answers." :count="apps.length" flush>
      <DataTable
        label="Metrics of the apps"
        :rows="apps"
        :row-key="(a) => a.app"
        :dim="(a) => !!a.suspended"
        empty="No app on this server."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'health', label: 'Answers in' },
          { key: 'cpu', label: 'CPU', align: 'right', mono: true },
          { key: 'mem', label: 'Memory', align: 'right', mono: true },
          { key: 'req', label: 'Requests/min', align: 'right', mono: true },
          { key: 'errors', label: '5xx/min', align: 'right', mono: true },
          { key: 'up', label: 'Uptime 24 h', align: 'right', mono: true, from: 'lg' },
          { key: 'up30', label: '30 days', align: 'right', mono: true, from: 'xl' },
          { key: 'spark', label: 'Last hour', from: 'lg', class: 'w-36' },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" section="metrics" /></template>
        <template #health="{ row }"><Status :tone="answering(row).tone">{{ answering(row).word }}</Status></template>
        <template #cpu="{ row }">{{ cell(row, "cpu", percent) }}</template>
        <template #mem="{ row }">{{ cell(row, "mem_mb", sizeMb) }}</template>
        <template #req="{ row }">{{ cell(row, "req", rounded) }}</template>
        <template #errors="{ row }"><span :class="(num(row.values?.http_5xx) ?? 0) > 0 ? 'text-destructive' : ''">{{ cell(row, "http_5xx", rounded) }}</span></template>
        <template #up="{ row }">{{ percentText(row.uptime?.["24h"] ?? null) }}</template>
        <template #up30="{ row }">{{ percentText(row.uptime?.["30d"] ?? null) }}</template>
        <template #spark="{ row }"><Sparkline v-if="row.spark?.req?.length" :values="row.spark.req" ink="blue" :height="24" /></template>
      </DataTable>
    </Section>

    <Section title="Uptime" description="Each app with a health check is asked every minute. One bar is one day, of the last 30." flush>
      <Remote v-slot="{ data: rows }" :from="uptime" what="Uptime" height="120px" bare>
        <ul>
          <li v-for="row in rows" :key="row.app" class="flex items-center gap-5 border-b px-5 py-3 text-[13px] last:border-b-0">
            <AppLink :app="row.app" section="metrics" class="w-32 truncate" />
            <UptimeBars :days="row.days" :label="`Uptime of ${row.app}`" :height="26" class="min-w-0 flex-1" />
            <span class="w-44 text-right"><span class="tnum font-semibold">{{ percentText(row.uptime) }}</span><span class="block text-xs text-muted-foreground">{{ row.incidents ? `${row.incidents} ${row.incidents === 1 ? "incident" : "incidents"}, ${row.down_minutes ?? 0} min down` : "No incident" }}</span></span>
          </li>
          <li v-if="!rows.length" class="px-5 py-6 text-[13px] text-muted-foreground">No app has a health check yet. Add one on the app's page, and its uptime is kept here.</li>
        </ul>
      </Remote>
    </Section>

    <Section title="What happened" :count="events.value.value?.length" flush>
      <Remote :from="events.from" what="Events" bare height="120px">
        <ul>
          <li v-for="(event, i) in shownEvents" :key="i" class="flex min-h-10 items-center gap-4 border-b px-5 py-2 text-[13px] last:border-b-0">
            <span class="w-28 shrink-0 truncate font-medium">{{ event.subject || event.source }}</span>
            <Status :tone="EVENT_TONES[event.status]" class="min-w-0 flex-1">{{ sentence(event.summary) }}</Status>
            <span class="tnum shrink-0 text-xs text-muted-foreground">{{ moment(event.ts) }}</span>
          </li>
          <li v-if="!shownEvents.length" class="px-5 py-6 text-[13px] text-muted-foreground">No deploy, alert or failed check in this time.</li>
        </ul>
        <button v-if="!allEvents && (events.value.value?.length ?? 0) > 8" type="button" class="w-full border-t px-5 py-2.5 text-left text-[13px] text-brand hover:bg-muted/50" @click="allEvents = true">Show all {{ events.value.value?.length }}</button>
      </Remote>
    </Section>
  </Remote>
</template>
