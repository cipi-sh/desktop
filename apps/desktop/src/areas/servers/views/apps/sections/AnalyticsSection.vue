<script setup lang="ts">
import { ChartColumn } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { ago, day, size } from "../../../lib/format";
import { linkCharts } from "../../../ui/charts/crosshair";
import ShareBar from "../../../ui/charts/ShareBar.vue";
import TimeChart from "../../../ui/charts/TimeChart.vue";
import TopList from "../../../ui/charts/TopList.vue";
import Figure from "../../../ui/Figure.vue";
import Figures from "../../../ui/Figures.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import { useActions, useServerData } from "../../../useServer";
import { useApp } from "../useApp";
import { useStored } from "../../../useStored";
import KeptForm from "./analytics/KeptForm.vue";
import KeptSection from "./analytics/KeptSection.vue";
import { isDates, KEPT, PERIODS, periodQuery, series, type Counted, type Kept, type Report } from "./analytics/read";
import { answers, change, countryName, milliseconds, number } from "./parts/numbers";
import ServerLink from "./parts/ServerLink.vue";
import SetUp from "./parts/SetUp.vue";
import { useRanged } from "../../../useRanged";

const { name, path, data } = useApp();
const { run, isBusy } = useActions();
const key = data("analytics");
const period = useStored("analytics.period", "30d");
linkCharts();

const all = useServerData<{ geo?: boolean; apps?: (Kept & { app: string })[] }>("analytics", (api) => api.get("/analytics"));
const { from, value: report, stale, error } = useRanged<Report>(key, period, (api, of) => api.get(path("analytics"), { query: periodQuery(of), timeout: 60 }));
const kept = computed<Kept>(() => all.data.value?.apps?.find((a) => a.app === name) ?? KEPT);

const choosing = ref(isDates(period.value));
const first = ref("");
const last = ref("");
const today = new Date().toISOString().slice(0, 10);
watch(
  report,
  (r) => {
    if (!r || choosing.value) return;
    first.value = r.from;
    last.value = r.to;
  },
  { immediate: true },
);
if (isDates(period.value)) [first.value, last.value] = period.value.split("..");

function choose(value: string): void {
  choosing.value = value === "dates";
  if (value !== "dates") period.value = value;
}
function showDates(): void {
  if (first.value && last.value && first.value <= last.value) period.value = `${first.value}..${last.value}`;
}

const settings = ref<{ retention: number; ip_days: number; returning_days: number; anonymize: boolean; valid: boolean } | null>(null);
function turnOn(): void {
  if (!settings.value) return;
  const { retention, ip_days, returning_days, anonymize } = settings.value;
  void run(key, (api) => api.post(path("analytics"), { retention, ip_days, returning_days, anonymize }), { label: `Turn on analytics for ${name}`, done: "Analytics is on", refresh: ["analytics", key] });
}

const rows = (counted: readonly Counted[] | undefined, label = (k: string): string => k) => (counted ?? []).map((c) => ({ key: c.key, label: label(c.key), value: c.requests }));
const against = (now: number, before: number | null | undefined, rest = ""): string => [change(now, before), rest].filter(Boolean).join(", ");
</script>

<template>
  <Remote v-slot="{ data: read }" :from="from" what="Analytics" height="420px">
    <SetUp v-if="read.value.empty && !kept.enabled && !read.value.first_day" :icon="ChartColumn" title="Count who visits, without a script in the pages">
      Visitors, pages, countries, where people come from and what they use: counted on the server from nginx's own log. No cookie, and nothing leaves the server.
      <template #form><KeptForm :kept="kept" @change="settings = $event" /></template>
      <template #action><Button :disabled="isBusy(key) || !settings?.valid" @click="turnOn">Turn on analytics</Button></template>
    </SetUp>

    <template v-else>
      <div class="space-y-3">
        <div class="flex flex-wrap items-center gap-3">
          <SegmentedControl :model-value="choosing ? 'dates' : period" :options="PERIODS" variant="plain" aria-label="Period" @update:model-value="choose" />
          <form v-if="choosing" class="flex items-center gap-2" @submit.prevent="showDates">
            <Input v-model="first" type="date" class="h-8 w-36 text-[13px]" :max="last || today" aria-label="From" />
            <span class="text-xs text-muted-foreground">to</span>
            <Input v-model="last" type="date" class="h-8 w-36 text-[13px]" :min="first" :max="today" aria-label="To" />
            <Button type="submit" variant="outline" size="sm" :disabled="!first || !last || first > last">Show</Button>
          </form>
          <p v-if="read.value.collected_at && !choosing" class="ml-auto text-xs text-muted-foreground">Counted {{ ago(read.value.collected_at) }}</p>
        </div>
        <InfoBanner v-if="error" variant="destructive">{{ error.message }}</InfoBanner>
        <InfoBanner v-if="all.data.value && !kept.enabled" variant="warning">Analytics is off: nothing new is counted. This is what it had.</InfoBanner>
      </div>

      <EmptyState
        v-if="read.value.empty || !read.value.totals"
        :icon="ChartColumn"
        title="Nothing counted in this period"
        :description="read.value.first_day ? `Counting started on ${day(read.value.first_day)}.` : 'The first numbers come within five minutes of turning it on.'"
      />
      <div v-else class="space-y-8 transition-opacity" :class="stale ? 'opacity-50' : ''">
        <div>
          <Figures>
            <Figure label="Visitors" :value="number(read.value.totals.visitors)" :note="against(read.value.totals.visitors, read.value.previous?.visitors, `${number(read.value.totals.returning_visitors)} returning`)" />
            <Figure label="Pages seen" :value="number(read.value.totals.pages)" :note="against(read.value.totals.pages, read.value.previous?.pages, 'by people')" />
            <Figure label="Requests" :value="number(read.value.totals.requests)" :note="against(read.value.totals.requests, read.value.previous?.requests, `${number(read.value.totals.bots)} from bots`)" />
            <Figure label="Failed" :value="number(read.value.totals.s5xx)" :note="against(read.value.totals.s5xx, read.value.previous?.s5xx, 'answers of 5xx')" :tone="read.value.totals.s5xx > 0 ? 'bad' : undefined" />
          </Figures>
          <div class="grid gap-px border border-t-0 bg-border [&>*]:min-w-0 [&>*]:bg-card [&>*]:p-5">
            <TimeChart
              v-if="read.value.step === 'hour'"
              title="Visitors by hour"
              steps="whole"
              :step="3600"
              utc
              :format="number"
              :height="188"
              :series="[{ key: 'v', label: 'Visitors', ink: 'green', as: 'bar', points: series(read.value, 'visitors') }]"
            />
            <TimeChart
              v-else
              title="Visitors by day"
              steps="whole"
              :step="86400"
              utc
              :format="number"
              :height="188"
              :series="[
                { key: 'new', label: 'New', ink: 'green', as: 'bar', points: series(read.value, 'new_visitors') },
                { key: 'returning', label: 'Returning', ink: 'blue', as: 'bar', points: series(read.value, 'returning_visitors') },
              ]"
            />
            <TimeChart
              title="Requests"
              steps="whole"
              :step="read.value.step === 'hour' ? 3600 : 86400"
              utc
              :format="number"
              :series="[
                { key: 'all', label: 'All', ink: 'blue', as: 'area', points: series(read.value, 'requests') },
                { key: 'bots', label: 'Bots', ink: 'violet', as: 'line', points: series(read.value, 'bots') },
                { key: '4xx', label: 'Refused or not found', ink: 'orange', as: 'line', points: series(read.value, 'not_found_or_refused') },
                { key: '5xx', label: 'Failed', ink: 'bad', as: 'line', points: series(read.value, 'errors') },
              ]"
            />
          </div>
          <p v-if="read.value.previous" class="mt-2 text-xs text-muted-foreground">
            Compared with {{ day(read.value.previous.from) }} to {{ day(read.value.previous.to) }}. {{ size(read.value.totals.bytes) }} sent<template v-if="read.value.totals.avg_ms != null">, {{ milliseconds(read.value.totals.avg_ms) }} on average to answer a page</template>.
          </p>
        </div>

        <Section title="Answers">
          <ShareBar :parts="answers({ '2xx': read.value.totals.s2xx, '3xx': read.value.totals.s3xx, '4xx': read.value.totals.s4xx, '5xx': read.value.totals.s5xx })" label="Answers by class" :format="number" />
          <p class="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 border-t pt-3 text-xs">
            <span v-for="code in read.value.statuses ?? []" :key="code.key"><span class="font-mono font-medium">{{ code.key }}</span> <span class="tnum text-muted-foreground">{{ number(code.requests) }}</span></span>
          </p>
        </Section>

        <section class="grid gap-px border bg-border lg:grid-cols-2 [&>*]:min-w-0 [&>*]:bg-card [&>*]:p-5">
          <TopList title="Pages" :rows="rows(read.value.paths)" unit="requests" mono />
          <TopList title="Countries" :rows="rows(read.value.countries, countryName)" unit="requests" empty="Not known: the server does not have the list of address ranges.">
            <template v-if="read.value.geo === false" #action><ServerLink to="traffic?tab=analytics" class="text-xs">Download it</ServerLink></template>
          </TopList>
          <TopList title="Where they came from" :rows="rows(read.value.referrers)" unit="requests" empty="No other site sent anyone here." />
          <TopList title="Addresses" :rows="rows(read.value.ips)" unit="requests" mono :empty="read.value.settings?.ip_days === 0 ? 'Not kept, as set below.' : 'Nothing yet.'" />
          <div class="grid gap-8 lg:col-span-2 lg:grid-cols-3 [&>*]:min-w-0">
            <TopList title="Browsers" :rows="rows(read.value.browsers)" ink="blue" />
            <TopList title="Systems" :rows="rows(read.value.systems)" ink="blue" />
            <TopList title="Devices" :rows="rows(read.value.devices)" ink="blue" />
          </div>
        </section>
      </div>

      <KeptSection v-if="all.data.value && kept.enabled" :kept="kept" />
      <Section v-else-if="all.data.value" title="Turn it on again">
        <KeptForm :kept="kept" @change="settings = $event" />
        <div class="mt-5 flex justify-end border-t pt-4"><Button size="sm" :disabled="isBusy(key) || !settings?.valid" @click="turnOn">Turn on analytics</Button></div>
      </Section>
      <p class="text-xs leading-relaxed text-muted-foreground">
        <template v-if="read.value.first_day">Counted since {{ day(read.value.first_day) }}. </template>
        <template v-if="read.value.known_visitors">{{ number(read.value.known_visitors) }} visitors known. </template>
        <template v-if="read.value.size_bytes">{{ size(read.value.size_bytes) }} on the server. </template>
        Days are UTC days.<template v-if="read.value.geo"> Countries by DB-IP, CC BY 4.0.</template>
      </p>
    </template>
  </Remote>
</template>
