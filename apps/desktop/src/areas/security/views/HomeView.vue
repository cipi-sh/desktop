<script setup lang="ts">
import { ChevronRight, CircleStop, Radar, Settings2, ShieldCheck } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { siteHost } from "@/lib/siteUrl";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import { SEVERITIES, STAGES, type Finding } from "../backend";
import { humaniseIn, nextTurn, open, pressing, problems, SEVERITY_NAMES, STAGE_NAMES, tally } from "../lib/summary";
import { useSecurity } from "../store";
import SeverityTag from "../ui/SeverityTag.vue";
import WatchDialog from "../ui/WatchDialog.vue";

/** All the sites at once: what to fix first, and who is looking after them. */
const { state, scan, stop, change, isWaiting } = useSecurity();
const { sites, tld, ready } = useSites();
const router = useRouter();

const settled = ref(false);
const settings = ref(false);
const now = ref(Date.now() / 1000);
let clock: ReturnType<typeof setInterval>;
onMounted(() => {
  void ready.then(() => (settled.value = true));
  clock = setInterval(() => (now.value = Date.now() / 1000), 30_000);
});
onBeforeUnmount(() => clearInterval(clock));

const names = computed(() => sites.value.map((s) => s.name));
const mine = computed(() => names.value.flatMap((n) => (state.reports[n] ? [state.reports[n]!] : [])));
const started = computed(() => state.watch.on || mine.value.length > 0 || !!state.running || state.queue.length > 0);
const all = computed(() => mine.value.flatMap((r) => open(r)));
const totals = computed(() => tally(all.value));
const urgent = computed(() => {
  const order = (f: Finding): number => SEVERITIES.indexOf(f.severity) * 2 + Number(f.seen);
  return mine.value.flatMap((r) => pressing(r).map((f) => ({ site: r.site, f }))).sort((a, b) => order(a.f) - order(b.f) || b.f.since - a.f.since);
});
const MOST = 8;
const more = ref(false);
const rows = computed(() =>
  sites.value
    .map((site) => ({ site, report: state.reports[site.name] ?? null, counts: tally(open(state.reports[site.name])) }))
    .sort((a, b) => SEVERITIES.reduce((d, s) => d || b.counts[s] - a.counts[s], 0) || a.site.name.localeCompare(b.site.name)),
);
const turn = computed(() => nextTurn(state.watch, names.value, state.reports));
const watching = computed(() => {
  if (!state.watch.on) return "Nobody is looking after your sites. They are looked at only when you ask.";
  const every = { 1: "every hour", 6: "every 6 hours", 24: "every day", 168: "every week" }[state.watch.every] ?? `every ${state.watch.every} hours`;
  return `Each site is looked at ${every}${state.watch.changes ? ", and when something in it changes" : ""}.`;
});

const start = (): void => void toastOnError("Couldn't start", async () => {
  await change({ on: true });
  await scan(names.value);
});
const look = (which = names.value): void => void toastOnError("Couldn't start", () => scan(which));
const halt = (): void => void toastOnError("Couldn't stop", () => stop());
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="Security" docs="/guide/security">
      <template v-if="started" #actions>
        <Button variant="outline" size="sm" data-testid="watch" @click="settings = true"><Settings2 />How often</Button>
        <Button v-if="state.running || state.queue.length" variant="outline" size="sm" data-testid="stop" @click="halt"><CircleStop />Stop</Button>
        <Button v-else size="sm" :disabled="!names.length" data-testid="scan-all" @click="look()"><Radar />Look at all now</Button>
      </template>
    </PageHeader>
    <div class="min-h-0 flex-1 overflow-y-auto px-6 py-6">
      <InfoBanner v-if="state.problem" variant="destructive" class="mx-auto mb-6 max-w-5xl">{{ state.problem }}</InfoBanner>

      <section v-if="state.ready && !started" class="mx-auto max-w-3xl pt-6">
        <h2 class="font-display text-[26px] font-semibold leading-tight">Somebody is always looking for a way into your sites.<br />Look first.</h2>
        <p class="mt-3 max-w-prose text-[14.5px] leading-relaxed text-muted-foreground">Cipi goes through each site in the background, over and over, and tells you when something new is wrong. Laravel sites are read by Checkpoint, WordPress is compared with what WordPress.org released.</p>
        <ol class="mt-6 divide-y" :class="CARD"><li v-for="(s, i) in STAGES" :key="s" class="flex items-baseline gap-4 px-4 py-3"><span class="font-mono text-[12px] text-faint">{{ i + 1 }}</span><span class="w-28 shrink-0 text-[14px] font-medium">{{ STAGE_NAMES[s].title }}</span><span class="text-[13.5px] text-muted-foreground">{{ STAGE_NAMES[s].text }}</span></li></ol>
        <div class="mt-6 flex items-center gap-3"><Button :disabled="!names.length" data-testid="start" @click="start"><ShieldCheck />Look after my sites</Button><Button variant="ghost" :disabled="!names.length" data-testid="once" @click="look()">Only once, now</Button></div>
        <p class="mt-4 max-w-prose text-[13px] leading-relaxed text-muted-foreground">{{ settled && !names.length ? "There are no sites yet. Add one in Local, Sites." : "Nothing in the sites is changed, and the code stays here. Only the names and versions of their packages and plugins are asked of osv.dev, Packagist, php.net, endoflife.date and WordPress.org." }}</p>
      </section>

      <div v-else-if="state.ready" class="mx-auto flex max-w-5xl flex-col gap-8">
        <section>
          <dl class="grid grid-cols-4 divide-x" :class="CARD" data-testid="totals"><div v-for="s in SEVERITIES" :key="s" class="px-5 py-4"><dt><SeverityTag :severity="s" /></dt><dd class="mt-1 font-display text-[30px] font-semibold leading-none" :class="!totals[s] && 'text-faint'">{{ totals[s] }}</dd></div></dl>
          <p class="mt-3 flex flex-wrap items-center gap-x-2 text-[13.5px] text-muted-foreground">
            <template v-if="state.running"><Spinner class="size-3.5 text-brand" /><span>Looking at <RouterLink :to="`/security/${state.running.site}`" class="font-medium text-foreground hover:underline">{{ state.running.site }}</RouterLink>: {{ STAGE_NAMES[state.running.stage].title.toLowerCase() }}{{ state.running.note ? `, ${state.running.note}` : "" }}<template v-if="state.queue.length">. Then {{ state.queue.length }} more</template></span></template>
            <template v-else><ShieldCheck v-if="state.watch.on" class="size-4 text-success" /><span>{{ watching }}<template v-if="turn"> Next is {{ turn.site }}, {{ humaniseIn(turn.at, now) }}.</template></span><button v-if="!state.watch.on" type="button" class="font-medium text-brand hover:underline" data-testid="start" @click="start">Look after them</button></template>
          </p>
        </section>

        <section v-if="urgent.length">
          <h2 class="mb-2" :class="SECTION_LABEL">Fix these first</h2>
          <ul class="divide-y" :class="CARD">
            <li v-for="{ site, f } in more ? urgent : urgent.slice(0, MOST)" :key="site + f.id"><button type="button" class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-accent/50" @click="router.push(`/security/${site}`)"><SeverityTag :severity="f.severity" class="w-16" /><span class="min-w-0 flex-1 truncate text-[14px]">{{ f.title }}</span><span v-if="!f.seen" class="shrink-0 bg-live px-1.5 py-0.5 text-[11px] font-semibold text-[#14201A]">New</span><span class="w-32 shrink-0 truncate text-right text-[13px] text-muted-foreground">{{ site }}</span><ChevronRight class="size-4 shrink-0 text-faint" /></button></li>
          </ul>
          <button v-if="urgent.length > MOST" type="button" class="mt-2 text-[13px] font-medium text-brand hover:underline" @click="more = !more">{{ more ? "Show fewer" : `Show all ${urgent.length}` }}</button>
        </section>

        <section>
          <h2 class="mb-2" :class="SECTION_LABEL">Your sites</h2>
          <ul class="divide-y" :class="CARD">
            <li v-for="{ site, report, counts } in rows" :key="site.name" class="group flex items-center">
              <button type="button" class="flex min-w-0 flex-1 items-center gap-4 px-4 py-3 text-left hover:bg-accent/50" :data-testid="`site-${site.name}`" @click="router.push(`/security/${site.name}`)">
                <span class="min-w-0 flex-1"><span class="block truncate text-[14px] font-medium">{{ siteHost(site, tld) }}</span><span class="block truncate text-[12.5px] text-muted-foreground">{{ state.running?.site === site.name ? `Looking at ${STAGE_NAMES[state.running.stage].title.toLowerCase()}` : isWaiting(site.name) ? "Waiting for its turn" : report ? `Looked at ${humaniseAgo(report.ended, now)}` : "Never looked at" }}{{ state.watch.on && state.watch.skip.includes(site.name) ? ", left out" : "" }}</span></span>
                <Spinner v-if="state.running?.site === site.name" class="size-4 text-brand" />
                <span v-if="report" class="flex gap-3"><template v-for="s in SEVERITIES" :key="s"><SeverityTag v-if="counts[s]" :severity="s" :count="counts[s]" :title="`${problems(counts[s])}, ${SEVERITY_NAMES[s].toLowerCase()}`" /></template><span v-if="!open(report).length" class="flex items-center gap-1.5 text-[13px] text-success"><ShieldCheck class="size-4" />Nothing found</span></span>
                <ChevronRight class="size-4 shrink-0 text-faint" />
              </button>
              <Button variant="ghost" size="icon" class="mr-2 size-8 text-muted-foreground" :disabled="isWaiting(site.name)" :aria-label="`Look at ${site.name} now`" :title="`Look at ${site.name} now`" @click="look([site.name])"><Radar /></Button>
            </li>
          </ul>
        </section>
      </div>
    </div>
    <WatchDialog v-model:open="settings" :sites="names" />
  </div>
</template>
