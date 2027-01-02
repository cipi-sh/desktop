<script setup lang="ts">
import { CircleStop, Radar, ShieldCheck, Sparkles, SquareTerminal } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

import { useShells } from "@/areas/site/code/useShells";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import type { SiteEntry } from "@/ipc/types";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import type { Finding, Stage } from "../backend";
import { askFor, updateAll } from "../lib/advice";
import { CAUSES, groups, open as openOf, problems, STAGE_NAMES } from "../lib/summary";
import { useSecurity } from "../store";
import FindingRow from "../ui/FindingRow.vue";
import Folded from "../ui/Folded.vue";
import OnlineAddress from "../ui/OnlineAddress.vue";
import Pipeline from "../ui/Pipeline.vue";
import SeverityTag from "../ui/SeverityTag.vue";

/** What is wrong in one site, the worst first, and what to do about it. */
const props = defineProps<{ site: SiteEntry; url: string }>();
const router = useRouter();
const { state, scan, stop, ignore, seen, isWaiting } = useSecurity();

const report = computed(() => state.reports[props.site.name] ?? null);
const running = computed(() => (state.running?.site === props.site.name ? state.running : null));
const waiting = computed(() => isWaiting(props.site.name));
const stage = ref<Stage | null>(null);

const current = computed(() => openOf(report.value));
const shown = computed(() => current.value.filter((f) => !stage.value || f.stage === stage.value));
const sections = computed(() => groups(shown.value));
const online = computed(() => (report.value?.findings ?? []).filter((f) => f.online && !f.ignored));
const ignored = computed(() => (report.value?.findings ?? []).filter((f) => f.ignored));
const gaps = computed(() => (running.value ? [] : (report.value?.stages ?? []).filter((s) => s.problem)));
const update = computed(() => updateAll(current.value));
const unfolded = ref(new Set<string>());
function toggle(id: string): void {
  const next = new Set(unfolded.value);
  if (!next.delete(id)) next.add(id);
  unfolded.value = next;
}

// What was not seen before stays marked for as long as the page is open.
const fresh = ref(new Set<string>());
function notice(): void {
  const r = report.value;
  const news = openOf(r).filter((f) => !f.seen);
  if (!r || !news.length) return;
  const first = Math.min(...r.findings.map((f) => f.since));
  fresh.value = new Set([...fresh.value, ...news.filter((f) => f.since > first).map((f) => f.id)]);
  void seen(props.site.name).catch(() => {});
}
watch(() => report.value?.ended, notice, { immediate: true });

const go = (tab: string, query: Record<string, string> = {}): void => void router.push({ name: "site", params: { name: props.site.name, tab }, query });
const ask = (findings: Finding[]): void => go("code", { ask: askFor(findings) });
const file = ({ place }: Finding): void => {
  if (place) go("code", { path: place.path, ...(place.line ? { line: String(place.line) } : {}) });
};
async function run(command: string, title: string): Promise<void> {
  await toastOnError("Couldn't start the terminal", async () => {
    await useShells(props.site.name).open({ run: command, title });
    go("code", { terminal: "1" });
  });
}
const look = (): void => void toastOnError("Couldn't start", () => scan([props.site.name]));
const halt = (): void => void toastOnError("Couldn't stop", () => stop());
const leave = (f: Finding, why: string | null): void => void toastOnError("Couldn't keep it", () => ignore(props.site.name, [f.id], why));

const now = ref(Date.now() / 1000);
let clock: ReturnType<typeof setInterval>;
onMounted(() => (clock = setInterval(() => (now.value = Date.now() / 1000), 30_000)));
onBeforeUnmount(() => clearInterval(clock));
const verdict = computed(() => {
  const urgent = current.value.filter((f) => f.severity === "critical" || f.severity === "high").length;
  if (urgent) return `${problems(urgent)} to fix`;
  if (current.value.length) return "Nothing urgent";
  return "Nothing found";
});
</script>

<template>
  <div class="min-h-0 overflow-y-auto">
    <EmptyState v-if="state.ready && !report && !waiting" page :icon="ShieldCheck" title="This site was never looked at" description="Cipi looks at its packages, its secrets, its settings, its code, and at what it shows from outside. Nothing in the site is changed."><Button data-testid="scan" @click="look"><Radar />Look at it now</Button></EmptyState>
    <div v-else-if="state.ready" class="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-6">
      <header class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="min-w-0 flex-1">
          <h2 class="font-display text-xl font-semibold" data-testid="verdict">{{ running ? "Looking at the site" : waiting && !report ? "Waiting for its turn" : verdict }}</h2>
          <p class="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground"><span v-if="report">Looked at {{ humaniseAgo(report.ended, now) }}, because {{ CAUSES[report.cause] }}<template v-if="report.checkpoint">, with Checkpoint {{ report.checkpoint }}</template></span><OnlineAddress :site="site.name" /></p>
        </div>
        <Button v-if="update && !running" variant="outline" size="sm" :title="update.run" data-testid="update-all" @click="run(update.run, update.label)"><SquareTerminal />{{ update.label }}</Button>
        <Button v-if="current.length > 1 && !running" variant="outline" size="sm" data-testid="ask-all" @click="ask(shown)"><Sparkles />Ask the assistant</Button>
        <Button v-if="running" variant="outline" size="sm" data-testid="stop" @click="halt"><CircleStop />Stop</Button>
        <Button v-else size="sm" :disabled="waiting" data-testid="scan" @click="look"><Radar />{{ waiting ? "Waiting" : "Look again" }}</Button>
      </header>

      <Pipeline :stages="report?.stages ?? []" :findings="current" :running="running" :waiting="waiting" :selected="stage" @select="stage = $event" />

      <InfoBanner v-for="g in gaps" :key="g.stage" variant="warning">{{ g.problem }} <button v-if="g.problem?.includes('composer install')" type="button" class="font-medium underline" data-testid="install" @click="run('composer install', 'composer install')">Run composer install</button></InfoBanner>

      <section v-for="g in sections" :key="g.id">
        <h3 class="mb-2" :class="SECTION_LABEL">{{ g.title }}</h3>
        <ul class="divide-y" :class="CARD"><FindingRow v-for="f in g.findings" :key="f.id" :finding="f" :open="unfolded.has(f.id)" :fresh="fresh.has(f.id)" @toggle="toggle(f.id)" @file="file(f)" @settings="go('env')" @run="run" @ask="ask([f])" @ignore="leave(f, $event)" /></ul>
      </section>
      <p v-if="report && !shown.length" class="flex items-center gap-2 text-[14px]"><ShieldCheck class="size-4 text-success" />{{ stage ? `Nothing found in ${STAGE_NAMES[stage].title.toLowerCase()}.` : "Nothing is wrong, as far as can be seen from here." }}</p>

      <div v-if="report && !stage" class="flex flex-col gap-1">
        <Folded v-if="online.length" title="Only once it is online" text="This is how a site should be while you work on it. Change these in the settings of the server." :count="online.length">
          <ul class="divide-y" :class="CARD"><FindingRow v-for="f in online" :key="f.id" :finding="f" :open="unfolded.has(f.id)" :fresh="false" @toggle="toggle(f.id)" @file="file(f)" @settings="go('env')" @run="run" @ask="ask([f])" @ignore="leave(f, $event)" /></ul>
        </Folded>
        <Folded v-if="ignored.length" title="Left alone" :count="ignored.length">
          <ul class="divide-y" :class="CARD"><FindingRow v-for="f in ignored" :key="f.id" :finding="f" :open="unfolded.has(f.id)" :fresh="false" @toggle="toggle(f.id)" @file="file(f)" @settings="go('env')" @run="run" @ask="ask([f])" @ignore="leave(f, $event)" /></ul>
        </Folded>
        <Folded v-if="report.solved.length" title="Solved" :count="report.solved.length">
          <ul class="divide-y" :class="CARD"><li v-for="s in report.solved" :key="s.title + s.about + s.at" class="flex items-center gap-3 px-4 py-2.5 text-[13.5px]"><SeverityTag :severity="s.severity" class="w-16" /><span class="min-w-0 flex-1 truncate">{{ s.title }}<span v-if="s.about" class="ml-2 font-mono text-[12px] text-muted-foreground">{{ s.about }}</span></span><span class="shrink-0 text-[12.5px] text-faint">{{ humaniseAgo(s.at, now) }}</span></li></ul>
        </Folded>
      </div>
    </div>
  </div>
</template>
