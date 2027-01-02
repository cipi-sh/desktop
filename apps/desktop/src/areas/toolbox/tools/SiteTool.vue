<script setup lang="ts">
import { Accessibility, Gauge, Search, ShieldCheck } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import Figure from "@/areas/servers/ui/Figure.vue";
import Figures from "@/areas/servers/ui/Figures.vue";
import Section from "@/areas/servers/ui/Section.vue";
import type { Tone } from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import { openInBrowser } from "@/ipc/client";

import { count, score, toMarkdown } from "../lib/findings";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { recentOf, remember } from "../lib/recent";
import { checkSite, type SiteReport } from "../lib/site/run";
import { useSites } from "../lib/useSites";
import { errorText, millis } from "../lib/words";
import Awaiting from "../ui/Awaiting.vue";
import CopyButton from "../ui/CopyButton.vue";
import FindingList from "../ui/FindingList.vue";
import NextSteps, { type Step } from "../ui/NextSteps.vue";
import Progress from "../ui/Progress.vue";
import QuickPicks from "../ui/QuickPicks.vue";

const route = useRoute();
const router = useRouter();
const { sites, tld, urlOf } = useSites();

const address = kept("site.address", "");
const report = kept<SiteReport | null>("site.report", null);
const recent = recentOf("site");
const problem = ref<string | null>(null);
/** What is being done now. Nothing when nothing is. */
const step = ref<string | null>(null);
let turn = 0;

const points = (findings: Parameters<typeof score>[0]): number | null => score(findings);
const tone = (value: number | null): Tone | undefined => (value === null || value >= 80 ? undefined : value >= 50 ? "warn" : "bad");
const todo = computed(() => report.value?.groups.reduce((sum, g) => sum + count(g.findings, "fail"), 0) ?? 0);

async function check(): Promise<void> {
  const asked = address.value.trim();
  if (!asked) return;
  const mine = ++turn;
  step.value = "Reading the page";
  problem.value = null;
  try {
    const found = await checkSite(asked, tld.value, undefined, (now) => {
      if (mine === turn) step.value = now;
    });
    if (mine !== turn) return;
    report.value = found;
    remember("site", asked);
  } catch (error) {
    if (mine !== turn) return;
    report.value = null;
    problem.value = errorText(error);
  } finally {
    if (mine === turn) step.value = null;
  }
}

function pick(url: string): void {
  address.value = url.trim();
  void check();
}

function clear(): void {
  turn++;
  address.value = "";
  report.value = null;
  problem.value = null;
  step.value = null;
}

const next = computed<Step[]>(() => {
  if (!report.value) return [];
  const { url } = report.value.answer;
  return [
    ...(url.startsWith("https:") ? [{ tool: "certificate", act: "Check its certificate", text: url }] : []),
    ...(report.value.local ? [] : [{ tool: "domain", act: "Check its domain and mail", text: url }]),
    { tool: "request", act: "Open it as a request", text: url },
  ];
});

const WAITING = [
  { icon: ShieldCheck, title: "Security", text: "Headers, cookies, the certificate, and files that should not be public, such as .env." },
  { icon: Gauge, title: "Speed", text: "The first byte, compression, caching, and what loads before the page shows." },
  { icon: Search, title: "Search and sharing", text: "Title, description, headings, robots.txt and the picture of a shared link." },
  { icon: Accessibility, title: "Accessibility and privacy", text: "Images and fields without a text, and who else the page talks to." },
];

useTool("site", { take: pick, clear, empty: () => !address.value && !report.value && !problem.value, again: () => void check() });

// Another page can send a site here to be checked.
onMounted(() => {
  const asked = route.query.url;
  if (typeof asked !== "string" || !asked) return;
  void router.replace({ query: {} });
  pick(asked);
});
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-3">
      <form class="flex gap-2" @submit.prevent="check">
        <Input v-model="address" placeholder="example.com, or one of your .test sites" aria-label="Address of the page" class="flex-1 bg-card font-mono text-[13px]" autofocus />
        <Button type="submit" :disabled="!!step || !address.trim()">Check the page</Button>
      </form>
      <QuickPicks :recent="recent" :current="address" :sites="sites" @pick="pick" @site="(s) => pick(urlOf(s))" />
    </div>
    <Progress v-if="step" :step="step" />
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

    <div v-if="report" class="space-y-6 transition-opacity" :class="step ? 'opacity-50' : ''" data-testid="site-report">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="min-w-0 flex-1">
          <h3 class="truncate font-display text-[17px] font-semibold">{{ report.title }}</h3>
          <p class="selectable truncate text-[12.5px] text-muted-foreground">
            <span class="font-mono">{{ report.answer.url }}</span> answered {{ report.answer.status }} {{ report.answer.reason }} over {{ report.answer.version }}, first byte after {{ millis(report.answer.timing.first_byte) }}
          </p>
        </div>
        <Button variant="outline" size="sm" @click="openInBrowser(report.answer.url)">Open in the browser</Button>
        <CopyButton big label="Copy the report" :value="toMarkdown(`${report.title} (${report.answer.url})`, report.groups)" />
      </div>
      <Figures :columns="6">
        <Figure label="All" :value="report.score" :of="100" :tone="tone(report.score)" :note="todo ? `${todo} to fix` : 'nothing to fix'" />
        <Figure v-for="g in report.groups" :key="g.id" :label="g.title" :value="points(g.findings)" :of="100" :tone="tone(points(g.findings))" :note="count(g.findings, 'fail') ? `${count(g.findings, 'fail')} to fix` : count(g.findings, 'warn') ? `${count(g.findings, 'warn')} to improve` : 'fine'" />
      </Figures>
      <InfoBanner v-if="report.local">
        This page is on your computer. What only a published server adds is not judged: check the public address too when it is out.
      </InfoBanner>
      <NextSteps :steps="next" />
      <Section v-for="g in report.groups" :key="g.id" :title="g.title" flush :data-testid="`group-${g.id}`"><FindingList :findings="g.findings" /></Section>
    </div>
    <Awaiting v-else-if="!step && !problem" title="Check a page to see what to fix, the most urgent first" :items="WAITING" />
  </div>
</template>
