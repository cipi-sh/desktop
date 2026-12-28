<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import Figure from "@/areas/servers/ui/Figure.vue";
import Figures from "@/areas/servers/ui/Figures.vue";
import Section from "@/areas/servers/ui/Section.vue";
import type { Tone } from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";

import { copyText } from "../lib/copy";
import { count, score, toMarkdown } from "../lib/findings";
import { kept } from "../lib/kept";
import { checkSite, type SiteReport } from "../lib/site/run";
import { useSites } from "../lib/useSites";
import { errorText, millis } from "../lib/words";
import FindingList from "../ui/FindingList.vue";
import SitePicker from "../ui/SitePicker.vue";

const route = useRoute();
const router = useRouter();
const { sites, tld, urlOf } = useSites();

const address = kept("site.address", "");
const report = kept<SiteReport | null>("site.report", null);
const problem = ref<string | null>(null);
const busy = ref(false);
const copied = ref(false);
let turn = 0;

const points = (findings: Parameters<typeof score>[0]): number | null => score(findings);
const tone = (value: number | null): Tone | undefined => (value === null || value >= 80 ? undefined : value >= 50 ? "warn" : "bad");
const todo = computed(() => report.value?.groups.reduce((sum, g) => sum + count(g.findings, "fail"), 0) ?? 0);

async function check(): Promise<void> {
  const asked = address.value.trim();
  if (!asked) return;
  const mine = ++turn;
  busy.value = true;
  problem.value = null;
  try {
    const found = await checkSite(asked, tld.value);
    if (mine === turn) report.value = found;
  } catch (error) {
    if (mine !== turn) return;
    report.value = null;
    problem.value = errorText(error);
  } finally {
    if (mine === turn) busy.value = false;
  }
}

function pick(url: string): void {
  address.value = url;
  void check();
}

async function copy(): Promise<void> {
  if (!report.value) return;
  copied.value = await copyText(toMarkdown(`${report.value.title} (${report.value.answer.url})`, report.value.groups));
  setTimeout(() => (copied.value = false), 1600);
}

// Another page can send a site here to be checked.
onMounted(() => {
  const asked = route.query.url;
  if (typeof asked !== "string" || !asked) return;
  void router.replace({ query: {} });
  pick(asked);
});
</script>

<template>
  <div class="space-y-6">
    <form class="flex gap-2" @submit.prevent="check">
      <Input v-model="address" placeholder="example.com, or one of your .test sites" aria-label="Address of the page" class="flex-1 bg-card font-mono text-[13px]" autofocus />
      <SitePicker :sites="sites" @pick="(s) => pick(urlOf(s))" />
      <Button type="submit" :disabled="busy || !address.trim()"><Spinner v-if="busy" class="size-4" /> {{ busy ? "Checking" : "Check" }}</Button>
    </form>
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

    <div v-if="report" class="space-y-6 transition-opacity" :class="busy ? 'opacity-50' : ''" data-testid="site-report">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="min-w-0 flex-1">
          <h3 class="truncate font-display text-[17px] font-semibold">{{ report.title }}</h3>
          <p class="truncate font-mono text-[12.5px] text-muted-foreground">{{ report.answer.url }}</p>
        </div>
        <Button variant="outline" size="sm" @click="openInBrowser(report.answer.url)">Open</Button>
        <Button variant="outline" size="sm" @click="copy">{{ copied ? "Copied" : "Copy the report" }}</Button>
      </div>
      <Figures :columns="6">
        <Figure label="All" :value="report.score" :of="100" :tone="tone(report.score)" :note="todo ? `${todo} to fix` : 'nothing to fix'" />
        <Figure v-for="g in report.groups" :key="g.id" :label="g.title" :value="points(g.findings)" :of="100" :tone="tone(points(g.findings))" />
      </Figures>
      <InfoBanner v-if="report.local">
        This page is on your computer. What only a published server adds is not judged: check the public address too when it is out.
      </InfoBanner>
      <p class="text-[13px] text-muted-foreground">
        {{ report.answer.status }} {{ report.answer.reason }} over {{ report.answer.version }}, first byte after {{ millis(report.answer.timing.first_byte) }}.
      </p>
      <Section v-for="g in report.groups" :key="g.id" :title="g.title" flush :data-testid="`group-${g.id}`"><FindingList :findings="g.findings" /></Section>
    </div>
  </div>
</template>
