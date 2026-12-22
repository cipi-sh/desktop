<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { fullDate, moment, size } from "../../../lib/format";
import { RANGES } from "../../../lib/metrics";
import type { Point } from "../../../ui/charts/scale";
import ShareBar from "../../../ui/charts/ShareBar.vue";
import TimeChart from "../../../ui/charts/TimeChart.vue";
import TopList from "../../../ui/charts/TopList.vue";
import DataTable from "../../../ui/DataTable.vue";
import Figure from "../../../ui/Figure.vue";
import Figures from "../../../ui/Figures.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import { useServer } from "../../../useServer";
import { useApp } from "../useApp";
import { useStored } from "../../../useStored";
import { agentName, answers, milliseconds, number } from "./parts/numbers";
import ServerLink from "./parts/ServerLink.vue";
import { useRanged } from "../../../useRanged";

interface Hit {
  path: string;
  hits: number;
  bytes: number;
}
interface Slow {
  method: string;
  path: string;
  ms: number;
  at: string;
  status: number;
}
interface Traffic {
  requests: number;
  visitors: number;
  bytes: number;
  statuses?: Record<string, number>;
  codes?: Record<string, number>;
  bots?: { share: number; hits: number };
  timeline?: { t: string; hits: number; errors: number; bytes: number }[];
  bucket_seconds?: number;
  timing_enabled?: boolean;
  timing?: { p50_ms: number; p95_ms: number; p99_ms: number; max_ms: number; app_avg_ms: number | null; app_p95_ms: number | null; slow_paths?: { path: string; avg_ms: number; max_ms: number; hits: number }[]; slowest?: Slow[] } | null;
  top_paths?: Hit[];
  top_bytes?: Hit[];
  top_404?: Hit[];
  top_5xx?: Hit[];
  top_ips?: { ip: string; hits: number; bytes: number }[];
  top_referrers?: { host: string; hits: number }[];
  top_agents?: { agent: string; hits: number }[];
  lines_read?: number;
  truncated?: boolean;
  unparsed?: number;
  first_at?: string | null;
  last_at?: string | null;
}

const { name, path, data } = useApp();
const { id } = useServer();
const range = useStored("traffic.range", "24h");
const { from, value: traffic, stale, error } = useRanged<Traffic>(data("traffic"), range, (api, of) => api.get(path("traffic"), { query: { range: of, top: 25 }, timeout: 90 }));

const SLOW_PATHS = [
  { key: "path", label: "Path", mono: true, class: "max-w-0 w-full truncate" },
  { key: "hits", label: "Requests", align: "right" as const, from: "lg" as const, class: "tnum" },
  { key: "max_ms", label: "Slowest", align: "right" as const, class: "tnum whitespace-nowrap" },
  { key: "avg_ms", label: "Average", align: "right" as const, class: "tnum whitespace-nowrap" },
];
const SLOWEST = [
  { key: "path", label: "Request", mono: true, class: "max-w-0 w-full truncate" },
  { key: "status", label: "Answer", align: "right" as const, from: "lg" as const, mono: true },
  { key: "at", label: "When", align: "right" as const, from: "md" as const, class: "whitespace-nowrap" },
  { key: "ms", label: "Took", align: "right" as const, class: "tnum whitespace-nowrap" },
];

const points = (pick: (row: NonNullable<Traffic["timeline"]>[number]) => number): Point[] => (traffic.value?.timeline ?? []).map((row) => [Math.floor(Date.parse(row.t) / 1000), pick(row)]);
const codes = computed(() => Object.entries(traffic.value?.codes ?? {}).sort((a, b) => b[1] - a[1]));
const paths = (rows: readonly Hit[] | undefined, by: "hits" | "bytes" = "hits") => (rows ?? []).map((r) => ({ key: r.path, label: r.path, value: r[by], aside: by === "bytes" ? `${number(r.hits)} requests` : r.bytes ? size(r.bytes) : undefined }));
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <SegmentedControl v-model="range" :options="RANGES" variant="plain" aria-label="Period" />
    <p class="text-xs text-muted-foreground">From nginx's access log as it is now. For months, see Analytics.</p>
  </div>

  <Remote v-slot="{ data: read }" :from="from" what="Traffic" height="420px">
    <InfoBanner v-if="error" variant="destructive">{{ error.message }}</InfoBanner>
    <InfoBanner v-if="read.value.truncated" variant="warning">The log has more lines than are read at once. The newest {{ number(read.value.lines_read) }} were read, the oldest are left out.</InfoBanner>

    <EmptyState v-if="!read.value.requests" title="No request in this time" description="The access log has no line for it. A longer period may have some." />
    <div v-else class="space-y-8 transition-opacity" :class="stale ? 'opacity-50' : ''">
      <div>
        <Figures>
          <Figure label="Visitors" :value="number(read.value.visitors)" note="different addresses" />
          <Figure label="Requests" :value="number(read.value.requests)" :note="read.value.bots ? `${Math.round(read.value.bots.share)}% from bots` : ''" />
          <Figure label="Sent" :value="size(read.value.bytes)" note="to visitors" />
          <Figure label="Failed" :value="number(read.value.statuses?.['5xx'] ?? 0)" note="answers of 5xx" :tone="(read.value.statuses?.['5xx'] ?? 0) > 0 ? 'bad' : undefined" />
        </Figures>
        <div class="grid gap-px border border-t-0 bg-border [&>*]:min-w-0">
          <div class="bg-card p-5">
            <TimeChart title="Requests" steps="whole" :step="read.value.bucket_seconds" :format="number" :series="[{ key: 'hits', label: 'Requests', ink: 'blue', as: 'area', points: points((r) => r.hits) }]" :height="188" />
          </div>
          <div class="grid gap-px bg-border lg:grid-cols-2 [&>*]:min-w-0">
            <div class="bg-card p-5">
              <TimeChart title="Failed (5xx)" steps="whole" :step="read.value.bucket_seconds" :format="number" :series="[{ key: 'errors', label: 'Failed', ink: 'bad', as: 'bar', points: points((r) => r.errors) }]" :height="140" />
            </div>
            <div class="bg-card p-5">
              <TimeChart title="Sent" steps="bytes" :step="read.value.bucket_seconds" :format="size" :series="[{ key: 'bytes', label: 'Sent', ink: 'green', as: 'area', points: points((r) => r.bytes) }]" :height="140" />
            </div>
          </div>
        </div>
      </div>

      <Section title="Answers">
        <ShareBar :parts="answers(read.value.statuses ?? {})" label="Answers by class" :format="number" />
        <p class="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 border-t pt-3 text-xs">
          <span v-for="[code, hits] in codes" :key="code"><span class="font-mono font-medium">{{ code }}</span> <span class="tnum text-muted-foreground">{{ number(hits) }}</span></span>
        </p>
      </Section>

      <Section title="How long requests took" :flush="!!read.value.timing">
        <template v-if="read.value.timing">
          <dl class="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
            <div v-for="[label, ms] in [['Half within', read.value.timing.p50_ms], ['95% within', read.value.timing.p95_ms], ['99% within', read.value.timing.p99_ms], ['The slowest', read.value.timing.max_ms]] as const" :key="label" class="bg-card px-5 py-3">
              <dt class="text-xs text-muted-foreground">{{ label }}</dt>
              <dd class="mt-0.5 font-display text-lg font-semibold" :class="ms >= 1000 ? 'text-warning' : ''">{{ milliseconds(ms) }}</dd>
            </div>
          </dl>
          <p v-if="read.value.timing.app_avg_ms !== null" class="border-t px-5 py-2.5 text-xs text-muted-foreground">
            Of this, the app itself took {{ milliseconds(read.value.timing.app_avg_ms) }} on average, and up to {{ milliseconds(read.value.timing.app_p95_ms) }} for 95% of the requests.
          </p>
          <div class="grid gap-px border-t bg-border lg:grid-cols-2 [&>*]:min-w-0">
            <div class="bg-card">
              <DataTable :rows="read.value.timing.slow_paths ?? []" :columns="SLOW_PATHS" :row-key="(r) => r.path" label="Slowest paths" empty="No path was asked often enough to tell.">
                <template #path="{ row }"><span :title="row.path">{{ row.path }}</span></template>
                <template #hits="{ row }">{{ number(row.hits) }}</template>
                <template #max_ms="{ row }">{{ milliseconds(row.max_ms) }}</template>
                <template #avg_ms="{ row }"><span :class="row.avg_ms >= 1000 ? 'text-warning' : ''">{{ milliseconds(row.avg_ms) }}</span></template>
              </DataTable>
            </div>
            <div class="bg-card">
              <DataTable :rows="read.value.timing.slowest ?? []" :columns="SLOWEST" :row-key="(r) => `${r.at}${r.path}`" label="Slowest requests" empty="No request yet.">
                <template #path="{ row }"><span :title="`${row.method} ${row.path}`"><span class="text-muted-foreground">{{ row.method }}</span> {{ row.path }}</span></template>
                <template #status="{ row }"><span :class="row.status >= 500 ? 'text-destructive' : ''">{{ row.status }}</span></template>
                <template #at="{ row }"><span :title="fullDate(row.at)">{{ moment(row.at) }}</span></template>
                <template #ms="{ row }"><span :class="row.ms >= 1000 ? 'text-warning' : ''">{{ milliseconds(row.ms) }}</span></template>
              </DataTable>
            </div>
          </div>
        </template>
        <p v-else class="text-[13px] leading-relaxed text-muted-foreground">
          <template v-if="read.value.timing_enabled">No request of this time says how long it took. It is written down from the moment it was turned on.</template>
          <template v-else>nginx does not write down how long a request takes. <ServerLink to="traffic">Turn it on for the server</ServerLink>, and the slowest paths appear here.</template>
        </p>
      </Section>

      <section class="grid gap-px border bg-border lg:grid-cols-2 [&>*]:min-w-0 [&>*]:bg-card [&>*]:p-5">
        <TopList title="Most asked for" :rows="paths(read.value.top_paths)" unit="requests" mono />
        <TopList title="Most sent" :rows="paths(read.value.top_bytes, 'bytes')" unit="size" :format="size" mono />
        <TopList title="Not found (404)" :rows="paths(read.value.top_404)" unit="requests" ink="orange" mono empty="Everything asked for was found." />
        <TopList title="Failed (5xx)" :rows="paths(read.value.top_5xx)" unit="requests" ink="bad" mono empty="Nothing failed." />
        <TopList title="Addresses" :rows="(read.value.top_ips ?? []).map((r) => ({ key: r.ip, label: r.ip, value: r.hits, aside: size(r.bytes) }))" unit="requests" ink="blue" mono>
          <template #row-action="{ row }">
            <RouterLink :to="{ path: `/servers/${id}/apps/${encodeURIComponent(name)}/shield`, query: { deny: row.key } }" class="relative text-xs text-muted-foreground opacity-0 hover:text-destructive hover:underline focus-visible:opacity-100 group-hover/row:opacity-100" :aria-label="`Block ${row.key} in Shield`">Block</RouterLink>
          </template>
        </TopList>
        <TopList title="Where they came from" :rows="(read.value.top_referrers ?? []).map((r) => ({ key: r.host, label: r.host, value: r.hits }))" unit="requests" ink="blue" empty="No other site sent anyone here." />
        <TopList class="lg:col-span-2" title="Browsers and bots" :rows="(read.value.top_agents ?? []).map((r) => ({ key: r.agent, label: agentName(r.agent), hint: r.agent, value: r.hits }))" unit="requests" ink="blue" />
      </section>

      <p class="text-xs text-muted-foreground">
        {{ number(read.value.lines_read) }} lines read<template v-if="read.value.first_at">, from {{ moment(read.value.first_at) }} to {{ moment(read.value.last_at) }}</template><template v-if="read.value.unparsed">. {{ number(read.value.unparsed) }} could not be understood</template>.
      </p>
    </div>
  </Remote>
</template>
