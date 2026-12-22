<script setup lang="ts">
import { ShieldOff } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { fullDate, moment } from "../../../../lib/format";
import type { Point } from "../../../../ui/charts/scale";
import TimeChart from "../../../../ui/charts/TimeChart.vue";
import TopList from "../../../../ui/charts/TopList.vue";
import Remote from "../../../../ui/Remote.vue";
import Section from "../../../../ui/Section.vue";
import Status, { type Tone } from "../../../../ui/Status.vue";
import { useApp } from "../../useApp";
import { useStored } from "../../useStored";
import { number } from "../parts/numbers";
import { useRanged } from "../parts/useRanged";
import { cause, isExcluded, pathOf, SUM, type Rules, type WafEvent, type WafTop } from "./rules";

/** What the firewall saw: how much of it, from whom, and each request with the rules that fired. */
defineProps<{ rules: Rules }>();
const emit = defineEmits<{ exclude: [number, string]; deny: [string] }>();
const { path, data } = useApp();

const RANGES = ["1h", "24h", "7d", "30d"].map((value) => ({ value, label: value }));
const KINDS = [
  { value: "", label: "All" },
  { value: "blocked", label: "Blocked" },
  { value: "would-block", label: "Would block" },
  { value: "flagged", label: "Flagged" },
];
const WORDS: Record<string, { tone: Tone; word: string }> = {
  blocked: { tone: "bad", word: "Blocked" },
  "would-block": { tone: "warn", word: "Would block" },
  flagged: { tone: "idle", word: "Flagged" },
};

const range = useStored("shield.range", "24h");
const kind = useStored("shield.events", "");
const shown = ref(15);
watch(kind, () => (shown.value = 15));
const top = useRanged<WafTop>(data("waf-top"), range, (api, of) => api.get(path("waf", "top"), { query: { range: of }, timeout: 60 }));
const list = useRanged<WafEvent[]>(data("waf-events"), kind, async (api, action) => (await api.get<{ events?: WafEvent[] }>(path("waf", "events"), { query: { limit: 50, action: action || undefined }, timeout: 60 })).events ?? []);

const points = (key: "blocked" | "other"): Point[] => (top.value.value?.hours ?? []).map((h) => [Math.floor(Date.parse(h.hour) / 1000), h[key]]);
const series = computed(() => [
  { key: "blocked", label: "Blocked", ink: "bad" as const, as: "bar" as const, points: points("blocked") },
  { key: "other", label: "Let through", ink: "blue" as const, as: "bar" as const, points: points("other") },
]);
</script>

<template>
  <Section title="What it saw">
    <template #actions><SegmentedControl v-model="range" :options="RANGES" variant="plain" size="sm" aria-label="Period" /></template>
    <Remote v-slot="{ data: read }" :from="top.from" what="What the firewall saw" height="300px" bare>
      <InfoBanner v-if="top.error.value" variant="destructive" class="mb-4">{{ top.error.value.message }}</InfoBanner>
      <p v-if="!read.value.total" class="py-6 text-center text-[13px] text-muted-foreground">Nothing in this time.</p>
      <div v-else class="space-y-6 transition-opacity" :class="top.stale.value ? 'opacity-50' : ''">
        <TimeChart title="Requests it scored" steps="whole" :step="3600" :format="number" :series="series" :height="168" />
        <div class="grid gap-x-8 gap-y-6 lg:grid-cols-3 [&>*]:min-w-0">
          <TopList title="Rules" ink="orange" :show="6" :rows="(read.value.rules ?? []).filter((r) => r.id !== SUM).map((r) => ({ key: String(r.id), label: r.msg, hint: `${r.id} ${r.msg}`, value: r.count }))" />
          <TopList title="Addresses" ink="orange" mono :show="6" :rows="(read.value.ips ?? []).map((r) => ({ key: r.ip, label: r.ip, value: r.count }))">
            <template #row-action="{ row }">
              <button type="button" class="relative text-xs text-muted-foreground opacity-0 underline underline-offset-2 hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100" :aria-label="`Refuse ${row.key}`" @click="emit('deny', row.key)">Refuse</button>
            </template>
          </TopList>
          <TopList title="Paths" ink="orange" mono :show="6" :rows="(read.value.paths ?? []).map((r) => ({ key: r.path, label: r.path, value: r.count }))" />
        </div>
      </div>
    </Remote>
  </Section>

  <Section title="Events" description="The newest first. When it is not an attack, turn the rule off for that path." flush>
    <template #actions><SegmentedControl v-model="kind" :options="KINDS" variant="plain" size="sm" aria-label="Which events" /></template>
    <Remote v-slot="{ data: read }" :from="list.from" what="The events" height="240px" bare>
      <InfoBanner v-if="list.error.value" variant="destructive" class="m-4">{{ list.error.value.message }}</InfoBanner>
      <EmptyState v-if="!read.value.length" :icon="ShieldOff" :title="kind ? 'No event of this kind' : 'No event yet'" :description="kind ? 'Another kind may have some.' : 'When a request scores, it is written here with the rules that fired.'">
        <template v-if="kind" #action><Button variant="outline" size="sm" @click="kind = ''">Show all</Button></template>
      </EmptyState>
      <ul v-else class="divide-y transition-opacity" :class="list.stale.value ? 'opacity-50' : ''">
        <li v-for="(event, i) in read.value.slice(0, shown)" :key="`${event.time}-${i}`" class="flex items-start gap-4 px-5 py-3">
          <div class="w-[8.5rem] shrink-0 space-y-1">
            <Status :tone="(WORDS[event.action] ?? WORDS.flagged).tone">{{ WORDS[event.action]?.word ?? event.action }}</Status>
            <p class="tnum text-xs text-muted-foreground" :title="fullDate(event.time)">{{ moment(event.time) }}</p>
          </div>
          <div class="min-w-0 flex-1">
            <p class="selectable break-all font-mono text-[12.5px] leading-5"><span class="font-medium">{{ event.method }}</span> {{ event.uri }}</p>
            <ul class="mt-1 space-y-0.5 text-xs leading-relaxed text-muted-foreground">
              <li v-for="fired in event.rules" :key="fired.id"><span class="font-mono text-foreground">{{ fired.id }}</span> {{ fired.msg }}</li>
            </ul>
            <p class="mt-1 text-xs text-muted-foreground">
              from <span class="selectable font-mono text-foreground">{{ event.ip }}</span><template v-if="event.score">, score {{ event.score }}</template>
            </p>
          </div>
          <template v-if="cause(event)">
            <span v-if="isExcluded(rules, cause(event)?.id ?? 0, pathOf(event))" class="shrink-0 pt-1.5 text-xs text-muted-foreground">Rule off here</span>
            <Button v-else variant="ghost" size="sm" class="shrink-0" :title="`Turn rule ${cause(event)?.id} off under ${pathOf(event)}`" @click="emit('exclude', cause(event)?.id ?? 0, pathOf(event))">Not an attack</Button>
          </template>
        </li>
      </ul>
      <div v-if="read.value.length > shown" class="border-t px-5 py-3"><Button variant="outline" size="sm" @click="shown += 20">Show older events</Button></div>
    </Remote>
  </Section>
</template>
