<script setup lang="ts">
import { ArrowUpCircle, Download, RotateCw } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { ago } from "../../../lib/format";
import AppLink from "../../../ui/AppLink.vue";
import DataTable from "../../../ui/DataTable.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Figure from "../../../ui/Figure.vue";
import Figures from "../../../ui/Figures.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useServerData } from "../../../useServer";

interface Waf {
  installed: boolean;
  running?: boolean;
  failure?: "open" | "closed";
  version?: string;
  coraza?: string;
  crs?: string;
  started?: string | null;
  upgrade?: boolean;
  apps_on?: string[];
  apps?: Record<string, { mode?: string; requests?: number; blocked?: number; avg_ms?: number }>;
}
interface ShieldApp {
  app: string;
  domain?: string;
  active?: boolean;
  rate?: number;
  ip?: number;
  block?: number;
  bots?: number;
  waf?: "block" | "detect" | "off";
  last_24h?: { blocked?: number; would_block?: number; flagged?: number };
}

/** The firewall of the sites: its engine, one for the server, and what each app
 *  has turned on. The rules themselves are on the page of each app. */
const waf = useServerData("waf", (api) => api.get<Waf>("/waf"));
const shield = useServerData("shield", async (api) => (await api.get<{ apps?: ShieldApp[] }>("/shield")).apps ?? []);
const { run, isBusy } = useActions();
const REFRESH = ["waf", "shield"];
const rows = computed(() => [...(shield.data.value ?? [])].sort((a, b) => Number(b.active ?? false) - Number(a.active ?? false) || (b.last_24h?.blocked ?? 0) - (a.last_24h?.blocked ?? 0)));
const sum = (of: (r: ShieldApp) => number | undefined): string => rows.value.reduce((n, r) => n + (of(r) ?? 0), 0).toLocaleString("en-US");
const rulesOf = (r: ShieldApp): number => (r.rate ?? 0) + (r.ip ?? 0) + (r.block ?? 0) + (r.bots ?? 0);
const WAF: Record<string, { tone: Tone; word: string }> = { block: { tone: "ok", word: "Blocks" }, detect: { tone: "warn", word: "Only watches" }, off: { tone: "idle", word: "Off" } };
const state = computed((): { tone: Tone; word: string } => {
  if (!waf.data.value?.installed) return { tone: "idle", word: "Not installed" };
  return waf.data.value.running ? { tone: "ok", word: "Running" } : { tone: "bad", word: "Stopped" };
});

const engine = (what: "install" | "upgrade" | "restart"): void => {
  const LABEL = { install: "Install the web application firewall", upgrade: "Update the web application firewall", restart: "Restart the web application firewall" };
  void run("waf", (api) => api.post(`/waf/${what}`), {
    label: LABEL[what],
    confirm: what === "restart" ? { title: "Restart the web application firewall?", body: `It takes a second or two. Requests are ${waf.data.value?.failure === "closed" ? "refused" : "let through without a check"} meanwhile.`, action: "Restart", calm: true } : undefined,
    refresh: REFRESH,
  });
};
const setFailure = (choice: string): void => {
  const mode = choice === "closed" ? "closed" : "open";
  if (mode === waf.data.value?.failure) return;
  void run("waf", (api) => api.put("/waf/failure", { mode }), {
    label: "Change what happens when the WAF does not answer",
    confirm: {
      title: mode === "closed" ? "Refuse requests when it does not answer?" : "Let requests pass when it does not answer?",
      body: mode === "closed" ? "Safer, but every app that uses it answers 503 while it is down." : "The sites stay up while it is down, and requests reach the apps without a check.",
      action: mode === "closed" ? "Refuse them" : "Let them pass",
      calm: true,
    },
    refresh: REFRESH,
  });
};
</script>

<template>
  <Remote v-slot="{ data }" :from="waf" what="Shield" height="320px">
    <Figures>
      <Figure label="Apps with Shield" :value="rows.filter((r) => r.active).length" :of="rows.length" />
      <Figure label="WAF blocks" :value="rows.filter((r) => r.waf === 'block').length" :note="`${rows.filter((r) => r.waf === 'detect').length} more only watched`" />
      <Figure label="Blocked, 24 hours" :value="sum((r) => r.last_24h?.blocked)" note="by any rule" />
      <Figure label="Suspicious, 24 hours" :value="sum((r) => r.last_24h?.flagged)" note="under the threshold, let through" />
    </Figures>
    <Section title="Apps" description="What each one has turned on, and what it stopped in the last 24 hours. Open an app to change its rules." flush>
      <Remote v-slot="{}" :from="shield" what="Shield of the apps" height="200px" bare>
        <DataTable
          label="Shield of each app"
          :rows="rows"
          :row-key="(r) => r.app"
          empty="No app on this server yet."
          :columns="[
            { key: 'app', label: 'App' },
            { key: 'waf', label: 'WAF' },
            { key: 'rules', label: 'Own rules', align: 'right', mono: true },
            { key: 'blocked', label: 'Blocked', align: 'right', mono: true },
            { key: 'speed', label: 'Checked by the WAF', align: 'right', from: 'lg' },
          ]"
        >
          <template #app="{ row }"><AppLink :app="row.app" section="shield" /><span class="block font-mono text-xs text-muted-foreground">{{ row.domain }}</span></template>
          <template #waf="{ row }"><Status :tone="(WAF[row.waf ?? 'off'] ?? WAF.off).tone">{{ (WAF[row.waf ?? "off"] ?? WAF.off).word }}</Status></template>
          <template #rules="{ row }"><span :class="rulesOf(row) ? '' : 'text-faint'">{{ rulesOf(row) }}</span></template>
          <template #blocked="{ row }"><span :class="row.last_24h?.blocked ? '' : 'text-faint'">{{ (row.last_24h?.blocked ?? 0).toLocaleString("en-US") }}</span><span v-if="row.last_24h?.would_block" class="block text-xs text-muted-foreground">{{ row.last_24h.would_block }} if it blocked</span></template>
          <template #speed="{ row }"><span class="text-muted-foreground">{{ data.apps?.[row.app] ? `${(data.apps[row.app]?.requests ?? 0).toLocaleString("en-US")} requests, ${data.apps[row.app]?.avg_ms} ms each` : "-" }}</span></template>
        </DataTable>
      </Remote>
    </Section>
    <Section title="Web application firewall" description="Coraza with the OWASP Core Rule Set, a service beside nginx. Apps that turn it on have their requests checked for known attacks.">
      <template #actions>
        <Button v-if="!data.installed" size="sm" :disabled="isBusy('waf')" @click="engine('install')"><Download /> Install</Button>
        <template v-else>
          <Button v-if="data.upgrade" variant="outline" size="sm" :disabled="isBusy('waf')" @click="engine('upgrade')"><ArrowUpCircle /> Update</Button>
          <Button variant="outline" size="sm" :disabled="isBusy('waf')" @click="engine('restart')"><RotateCw /> Restart</Button>
        </template>
      </template>
      <Details>
        <DetailRow label="State"><Status :tone="state.tone">{{ state.word }}</Status></DetailRow>
        <template v-if="data.installed">
          <DetailRow label="Version" :value="`Coraza ${data.coraza ?? '-'}, Core Rule Set ${data.crs ?? '-'}${data.upgrade ? '. A newer one is available' : ''}`" />
          <DetailRow label="Running since" :value="ago(data.started)" />
          <DetailRow label="If it does not answer">
            <SegmentedControl :model-value="data.failure ?? 'open'" variant="plain" size="md" aria-label="If it does not answer" :options="[{ value: 'open', label: 'Let requests pass' }, { value: 'closed', label: 'Refuse them' }]" @update:model-value="setFailure" />
          </DetailRow>
        </template>
      </Details>
      <template v-if="!data.installed" #note>Installing it changes nothing for the apps. Each one turns it on, first only to watch what it would block.</template>
    </Section>
  </Remote>
</template>
