<script setup lang="ts">
import { Mail, Server } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { useRouter } from "vue-router";

import { useDaemon } from "@/composables/useDaemon";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { insightsAcross } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { formatCount } from "@/lib/insights";
import { humaniseBytes } from "@/lib/utils";

import { faultsOf, machine } from "../api";
import { workersOf } from "../lib/queue";
import { hitRate, hosts, missed, slowQueries, slowRoutes } from "../lib/rank";
import { clockOrDay, hiddenFaults, isHidden, LEVEL_TEXT, many, placeOf, times, titleOf } from "../lib/words";
import Ranked from "../parts/Ranked.vue";
import SitesTable from "../parts/SitesTable.vue";
import Spark from "../parts/Spark.vue";
import { MILLIS, RANGE_WORDS, useObserve } from "../useObserve";
import { usePolled } from "../usePolled";
import { useQueues } from "../useQueues";

/** How everything is going, at a glance: the computer, the sites, and what
 *  takes them the longest. */
const props = defineProps<{ sites: readonly SiteEntry[]; hostOf: (site: string) => string }>();
const router = useRouter();
const { site, range, apps } = useObserve();

const MOST = 6;
const whose = computed(() => !site.value);
const across = usePolled(() => insightsAcross(site.value, range.value), 4000, () => [site.value, range.value]);
const computer = usePolled(machine, 4000);
const faults = usePolled(() => faultsOf(site.value, Date.now() - MILLIS[range.value]), 8000, () => [site.value, range.value]);

const { queues, read } = useQueues();
const asked = computed(() => props.sites.filter((s) => !site.value || s.name === site.value));
const readQueues = (): void => void read(asked.value, apps.value);
let clockwork: ReturnType<typeof setInterval>;
onMounted(() => {
  readQueues();
  clockwork = setInterval(() => document.visibilityState === "visible" && readQueues(), 60_000);
});
onBeforeUnmount(() => clearInterval(clockwork));
watch([asked, apps], readQueues);

const m = computed(() => computer.data.value);
const now = computed(() => m.value?.samples[m.value.samples.length - 1] ?? null);
const taken = computed(() => (m.value?.taken ?? []).filter((t) => !site.value || t.site === site.value || t.kind === "php"));
/** Of the whole computer, and not of one of its processors. */
const busy = (cpu: number): string => `${(cpu / (m.value?.cores ?? 1)).toFixed(cpu / (m.value?.cores ?? 1) < 10 ? 1 : 0)}%`;

const a = computed(() => across.data.value);
const total = computed(() => a.value?.sites.reduce((n, r) => n + r.kpis.requests, 0) ?? 0);
const rate = computed(() => (a.value ? hitRate(a.value) : null));
const found = computed(() => {
  const hidden = hiddenFaults();
  return (faults.data.value ?? []).filter((f) => !isHidden(f, hidden));
});
const lines = computed(() =>
  asked.value.flatMap((s) => {
    const q = queues.value[s.name];
    if (!q || (!q.lines.length && !q.failures)) return [];
    const sum = (key: "waiting" | "running" | "later"): number => q.lines.reduce((n, l) => n + l[key], 0);
    return [{ site: s.name, waiting: sum("waiting"), running: sum("running"), later: sum("later"), failures: q.failures, idle: sum("waiting") > 0 && !workersOf(s.name, m.value?.taken ?? []).length && q.app !== "wordpress" }];
  }),
);
const { report } = useDaemon();
const unread = computed(() => report.value?.mail?.unread ?? 0);

const go = (section: string): void => void router.push(`/observe/${section}`);
function look(name: string, section = "requests"): void {
  site.value = name;
  go(section);
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto" data-testid="observe-now">
    <div class="mx-auto flex max-w-[1400px] flex-col gap-4 px-6 py-5">
      <section :class="CARD" data-testid="machine">
        <div class="grid gap-x-8 gap-y-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)]">
          <div v-if="m && now" class="min-w-0"><p :class="SECTION_LABEL">Processor</p><p class="mt-1 font-display text-[26px] font-semibold leading-none tabular-nums">{{ Math.round(now.cpu) }}%</p><Spark class="mt-3" :points="m.samples.map((s) => ({ at: s.at, value: s.cpu }))" :most="100" :say="(v) => `${Math.round(v)}%`" label="How busy the processor was" /><p class="mt-1.5 text-[12px] text-muted-foreground">{{ m.cores }} processors</p></div>
          <div v-if="m && now" class="min-w-0"><p :class="SECTION_LABEL">Memory</p><p class="mt-1 font-display text-[26px] font-semibold leading-none tabular-nums">{{ Math.round((now.memory / m.memory) * 100) }}%</p><Spark class="mt-3" :points="m.samples.map((s) => ({ at: s.at, value: s.memory }))" :most="m.memory" :say="humaniseBytes" label="Memory in use" /><p class="mt-1.5 text-[12px] text-muted-foreground">{{ humaniseBytes(now.memory) }} of {{ humaniseBytes(m.memory) }}<template v-if="m.disk">. {{ humaniseBytes(m.disk[1]) }} free on the disk</template></p></div>
          <div v-if="m" class="min-w-0"><p :class="SECTION_LABEL">What Cipi and the sites take of it</p>
            <ul class="scrollbar-slim mt-2 max-h-[10.5rem] overflow-y-auto text-[13px]"><li v-for="t in taken" :key="`${t.name} ${t.site}`" class="flex items-baseline gap-3 py-0.5"><span class="min-w-0 flex-1 truncate">{{ t.name }}<span v-if="t.site" class="ml-2 text-[12px] text-muted-foreground">{{ t.site }}</span><span v-if="t.processes > 1" class="ml-2 text-[12px] text-faint">{{ t.processes }} processes</span></span><span class="w-14 shrink-0 text-right tabular-nums text-muted-foreground">{{ busy(t.cpu) }}</span><span class="w-20 shrink-0 text-right tabular-nums">{{ humaniseBytes(t.memory) }}</span></li><li v-if="!taken.length" class="py-1 text-muted-foreground">Nothing of theirs is running.</li></ul>
          </div>
          <p v-if="!m" class="col-span-full flex items-center gap-2 text-[13px] text-muted-foreground"><Server v-if="computer.problem.value" class="size-4" /><Spinner v-else class="size-4" />{{ computer.problem.value || "Looking at the computer" }}</p>
        </div>
      </section>

      <template v-if="a">
        <SitesTable v-if="a.sites.length" :rows="a.sites" :host-of="hostOf" @open="look($event)" />
        <p v-else class="border border-dashed px-5 py-6 text-center text-[13.5px] text-muted-foreground" data-testid="quiet">Nobody opened {{ site ? hostOf(site) : "a site" }} in {{ RANGE_WORDS[range] }}. Open one in the browser and it shows up here.</p>

        <div class="grid items-start gap-4 lg:grid-cols-2">
          <section class="flex min-w-0 flex-col" :class="CARD" data-testid="faults">
            <header class="flex items-baseline gap-3 px-4 pb-1 pt-3.5"><h3 :class="SECTION_LABEL">Exceptions</h3><button v-if="found.length" type="button" class="ml-auto text-[12.5px] font-medium text-brand hover:underline" @click="go('exceptions')">{{ found.length > MOST ? `All ${found.length}` : "Open" }}</button></header>
            <p v-if="!found.length" class="px-4 pb-4 pt-1 text-[13px] text-muted-foreground">{{ faults.data.value ? `Nothing went wrong in ${RANGE_WORDS[range]}, as far as the logs say.` : "Reading the logs" }}</p>
            <ul v-else class="pb-2"><li v-for="f in found.slice(0, MOST)" :key="f.key"><button type="button" class="flex w-full items-baseline gap-3 px-4 py-1.5 text-left hover:bg-accent/50" @click="router.push(`/observe/exceptions?key=${f.key}`)"><span class="min-w-0 flex-1"><span class="flex items-baseline gap-2"><span class="shrink-0 text-[13px] font-medium" :class="LEVEL_TEXT[f.level]">{{ titleOf(f.thrown) }}</span><span v-if="whose" class="shrink-0 text-[12px] text-muted-foreground">{{ f.site }}</span></span><span class="block truncate text-[12.5px] text-muted-foreground" :title="f.thrown.message">{{ f.thrown.class ? f.thrown.message : placeOf(f.thrown) }}</span></span><span class="shrink-0 text-right text-[12px] text-muted-foreground"><span class="block text-[13px] tabular-nums text-foreground">{{ times(f.count) }}</span>{{ clockOrDay(f.last) }}</span></button></li></ul>
          </section>
          <section class="flex min-w-0 flex-col" :class="CARD" data-testid="queues">
            <header class="flex items-baseline gap-3 px-4 pb-1 pt-3.5"><h3 :class="SECTION_LABEL">Queues</h3><button v-if="lines.length" type="button" class="ml-auto text-[12.5px] font-medium text-brand hover:underline" @click="go('queues')">Open</button></header>
            <p v-if="!lines.length" class="px-4 pb-4 pt-1 text-[13px] text-muted-foreground">Nothing is waiting, and nothing failed.</p>
            <ul v-else class="pb-2"><li v-for="l in lines" :key="l.site"><button type="button" class="flex w-full items-baseline gap-3 px-4 py-1.5 text-left text-[13px] hover:bg-accent/50" @click="look(l.site, 'queues')"><span class="min-w-0 flex-1 truncate">{{ l.site }}<span v-if="l.idle" class="ml-2 text-[12px] text-warning">nobody works on it</span></span><span class="shrink-0 tabular-nums">{{ formatCount(l.waiting) }} waiting</span><span v-if="l.running" class="shrink-0 tabular-nums text-muted-foreground">{{ formatCount(l.running) }} running</span><span v-if="l.later" class="shrink-0 tabular-nums text-muted-foreground">{{ formatCount(l.later) }} later</span><span v-if="l.failures" class="shrink-0 tabular-nums text-destructive">{{ formatCount(l.failures) }} failed</span></button></li></ul>
          </section>
          <Ranked title="Slow pages" hint="One request in twenty takes longer" :rows="slowRoutes(a, MOST, whose)" none="No page was asked for yet." opens @open="look($event.site)" />
          <Ranked title="Queries that take the longest" hint="All together" :rows="slowQueries(a, MOST, whose)" none="No queries were seen. They are of PHP sites that talk to their database through PDO, as Laravel and Symfony do." opens @open="look($event.site)" />
          <Ranked title="Cache" :hint="rate === null ? '' : `${rate}% found, ${many(a.pulse.cache_hits + a.pulse.cache_misses, 'read')}`" :rows="missed(a, MOST, whose)" :none="rate === null ? 'The cache was not read.' : 'Everything that was looked for was there.'" />
          <Ranked title="Calls to other servers" hint="Time they took" :rows="hosts(a, MOST, whose)" none="The sites called nobody." />
        </div>
        <p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground"><span>{{ many(total, "request") }} in {{ RANGE_WORDS[range] }}</span><span v-if="a.pulse.jobs_done + a.pulse.jobs_failed">{{ many(a.pulse.jobs_done, "job") }} done while a page waited<template v-if="a.pulse.jobs_failed">, {{ a.pulse.jobs_failed }} failed</template></span><span v-if="a.pulse.log_warnings">{{ many(a.pulse.log_warnings, "warning") }} written to the logs</span><RouterLink to="/mail" class="ml-auto inline-flex items-center gap-1.5 hover:text-foreground"><Mail class="size-3.5" />{{ unread ? `${many(unread, "mail")} to read` : "Mail the sites sent" }}</RouterLink></p>
      </template>
      <p v-else class="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner v-if="!across.problem.value" class="size-4" />{{ across.problem.value || "Asking Cipi about the sites" }}</p>
    </div>
  </div>
</template>
