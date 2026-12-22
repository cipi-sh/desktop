<script setup lang="ts">
import { Pause, Play } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { count, moment, sizeMb } from "../../../lib/format";
import { EVENT_TONES, markersOf, RANGES, rounded, sentence, trouble, type MetricEvent } from "../../../lib/metrics";
import { useIntervalFn } from "../../../lib/interval";
import { linkCharts } from "../../../ui/charts/crosshair";
import TimeChart from "../../../ui/charts/TimeChart.vue";
import { percentText } from "../../../ui/charts/uptime";
import UptimeBars from "../../../ui/charts/UptimeBars.vue";
import Figure from "../../../ui/Figure.vue";
import Figures from "../../../ui/Figures.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useServerData } from "../../../useServer";
import { useApp } from "../useApp";
import { useStored } from "../../../useStored";
import { anyOf, lastOf, NAMES, statsOf, type Overview, type SeriesReply, type Uptime } from "./metrics/read";
import { milliseconds } from "./parts/numbers";
import ServerLink from "./parts/ServerLink.vue";
import { useRanged } from "../../../useRanged";

const { name, path, data } = useApp();
const range = useStored("metrics.range", "24h");
const live = ref(true);
linkCharts();

const overview = useServerData<Overview>("metrics", (api) => api.get("/metrics"));
const series = useRanged<SeriesReply>(data("metrics"), range, (api, of) => api.get(path("metrics"), { query: { metrics: NAMES.join(","), range: of } }));
const events = useRanged<MetricEvent[]>(data("metrics/events"), range, async (api, of) => (await api.get<{ events?: MetricEvent[] }>("/metrics/events", { query: { app: name, range: of === "1h" || of === "6h" ? "24h" : of, limit: 100 } })).events ?? []);
const uptime = useServerData<Uptime>(data("metrics/uptime"), (api) => api.get("/metrics/uptime", { query: { app: name, range: "30d" } }));

const own = computed(() => overview.data.value?.apps.find((a) => a.app === name) ?? null);
const stats = computed(() => statsOf(own.value, sizeMb));
const notice = computed(() => (overview.data.value ? trouble(overview.data.value.collector, Date.now() / 1000) : null));
const markers = computed(() => markersOf(events.value.value ?? []));

const s = computed(() => series.value.value?.series ?? {});
const frame = computed(() => ({ from: series.value.value?.from, to: series.value.value?.to, step: series.value.value?.step, stale: series.stale.value, markers: markers.value }));
const fpmMax = computed(() => lastOf(s.value.fpm_max));
const workersWanted = computed(() => lastOf(s.value.workers_total));

const PERIODS = [["24h", "24 h"], ["7d", "7 d"], ["30d", "30 d"]] as const;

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
  <Remote v-slot="{ data: all }" :from="overview" what="Metrics" height="320px">
    <InfoBanner v-if="notice" variant="warning">
      {{ notice.text }}
      <ServerLink to="monitoring">{{ notice.act === "install" ? "Install it" : notice.act === "enable" ? "Turn it on" : "See the server's monitoring" }}</ServerLink>
    </InfoBanner>

    <template v-if="all.collector.sqlite !== false">
      <Figures><Figure v-for="stat in stats" :key="stat.label" v-bind="stat" /></Figures>

      <section>
        <header class="mb-3 flex items-center gap-3">
          <SegmentedControl v-model="range" :options="RANGES" variant="plain" aria-label="Period" />
          <Button variant="ghost" size="sm" class="ml-auto text-muted-foreground" :aria-pressed="live" @click="live = !live">
            <component :is="live ? Pause : Play" />{{ live ? "Pause" : "Follow" }}
          </Button>
        </header>
        <Remote v-slot="{ error }" :from="series.from" what="The charts" height="420px">
          <InfoBanner v-if="error" variant="destructive" class="mb-3">{{ error.message }}</InfoBanner>
          <div class="grid gap-px border bg-border lg:grid-cols-2 [&>*:last-child:nth-child(even)]:lg:col-span-2 [&>*]:min-w-0">
            <div class="bg-card p-5 lg:col-span-2">
              <TimeChart
                v-bind="frame"
                title="Requests a minute"
                steps="whole"
                :height="188"
                :format="rounded"
                :series="[{ key: 'req', label: 'Requests', ink: 'blue', as: 'area', points: s.req ?? [] }]"
              />
            </div>
            <div class="bg-card p-5">
              <TimeChart v-bind="frame" title="Response time" :format="milliseconds" :series="[{ key: 'ms', label: 'Average', ink: 'green', peak: 'highest', points: s.http_ms ?? [] }]" />
            </div>
            <div class="bg-card p-5">
              <TimeChart v-bind="frame" title="Errors a minute (5xx)" steps="whole" :format="rounded" :series="[{ key: '5xx', label: 'Errors', ink: 'bad', as: 'bar', points: s.http_5xx ?? [] }]" />
            </div>
            <div class="bg-card p-5">
              <TimeChart v-bind="frame" title="CPU" :format="(v) => `${rounded(v)}%`" :series="[{ key: 'cpu', label: 'of one core', ink: 'green', as: 'area', peak: 'highest', points: s.cpu ?? [] }]" />
            </div>
            <div class="bg-card p-5">
              <TimeChart v-bind="frame" title="Memory" steps="bytes" :format="sizeMb" :series="[{ key: 'mem', label: 'Memory', ink: 'green', as: 'area', points: s.mem_mb ?? [] }]" />
            </div>
            <div v-if="anyOf(s.fpm_max)" class="bg-card p-5">
              <TimeChart
                v-bind="frame"
                title="PHP processes"
                steps="whole"
                :format="rounded"
                :threshold="fpmMax ? { value: fpmMax, label: 'limit' } : null"
                :series="[{ key: 'fpm', label: 'Processes', ink: 'green', points: s.fpm_procs ?? [] }]"
              />
            </div>
            <div v-if="anyOf(s.workers_total)" class="bg-card p-5">
              <TimeChart
                v-bind="frame"
                title="Queue workers"
                steps="whole"
                :format="rounded"
                :threshold="workersWanted ? { value: workersWanted, label: 'configured' } : null"
                :series="[{ key: 'workers', label: 'Running', ink: 'green', points: s.workers_up ?? [] }]"
              />
            </div>
          </div>
          <p v-if="anyOf(s.fpm_saturated)" class="mt-2 text-xs leading-relaxed text-muted-foreground">
            At times every PHP process was busy and requests had to wait. More processes, or faster requests, fix it.
          </p>
        </Remote>
      </section>

      <Section title="Uptime">
        <template v-if="own?.health && own.uptime" #actions>
          <span v-for="[period, label] in PERIODS" :key="period" class="text-[13px] text-muted-foreground">{{ label }} <span class="tnum font-semibold text-foreground">{{ percentText(own.uptime[period]) }}</span></span>
        </template>
        <Remote v-if="own?.health" v-slot="{ data: up }" :from="uptime" what="Uptime" bare height="96px">
          <UptimeBars :days="up.days" label="Uptime of the last 30 days" />
          <p class="mt-3 border-t pt-3 text-[13px] text-muted-foreground">
            <template v-if="up.checks">
              {{ up.incidents ? `${count(up.incidents, "incident")} and ${count(up.down_minutes, "minute")} down` : "No incident" }} in 30 days, {{ count(up.checks, "check") }} of <span class="selectable font-mono text-[12.5px]">{{ own.health.url }}</span>
            </template>
            <template v-else>The first checks of <span class="selectable font-mono text-[12.5px]">{{ own.health.url }}</span> are on their way.</template>
          </p>
        </Remote>
        <p v-else class="text-[13px] text-muted-foreground">
          The server does not ask this app whether it answers, so there is no uptime and no response time. <ServerLink :to="`apps/${name}/health`">Add a health check</ServerLink>
        </p>
      </Section>

      <Section title="What happened" :count="events.value.value?.length" flush>
        <Remote v-slot="{ data: list }" :from="events.from" what="Events" bare height="120px">
          <ul v-if="list.value.length" class="max-h-96 divide-y overflow-y-auto">
            <li v-for="(event, i) in list.value" :key="i" class="flex min-h-10 items-center gap-4 px-5 py-2 text-[13px]">
              <Status :tone="EVENT_TONES[event.status]" class="min-w-0 flex-1">{{ sentence(event.summary) }}</Status>
              <span class="tnum shrink-0 text-xs text-muted-foreground">{{ moment(event.ts) }}</span>
            </li>
          </ul>
          <p v-else class="px-5 py-6 text-[13px] text-muted-foreground">No deploy, alert or failed check in this time.</p>
        </Remote>
      </Section>
    </template>
  </Remote>
</template>
