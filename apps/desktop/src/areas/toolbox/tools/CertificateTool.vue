<script setup lang="ts">
import { BadgeCheck, CalendarClock, Globe, ListChecks } from "lucide-vue-next";
import { computed, ref } from "vue";

import Figure from "@/areas/servers/ui/Figure.vue";
import Figures from "@/areas/servers/ui/Figures.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { certificateAt, type Certificate } from "../api";
import { hostOf, portOf } from "../lib/domain";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { recentOf, remember } from "../lib/recent";
import { useSites } from "../lib/useSites";
import { errorText } from "../lib/words";
import Awaiting from "../ui/Awaiting.vue";
import CopyRows from "../ui/CopyRows.vue";
import NextSteps, { type Step } from "../ui/NextSteps.vue";
import Progress from "../ui/Progress.vue";
import QuickPicks from "../ui/QuickPicks.vue";

const { sites, urlOf } = useSites();
/** One without HTTPS has no certificate to see. */
const secure = computed(() => sites.value.filter((s) => s.secure));

const typed = kept("certificate.host", "");
const found = kept<{ host: string; port: number; certificate: Certificate } | null>("certificate.found", null);
const recent = recentOf("certificate");
const problem = ref<string | null>(null);
const step = ref<string | null>(null);
let turn = 0;

const left = computed(() => (found.value ? Math.floor((found.value.certificate.until - Date.now() / 1000) / 86400) : 0));
const day = (at: number): string => new Date(at * 1000).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const covers = computed(() => {
  const { host, certificate } = found.value ?? { host: "", certificate: { names: [] } };
  return certificate.names.some((n) => n === host || (n.startsWith("*.") && host.split(".").slice(1).join(".") === n.slice(2)));
});
const rows = computed(() => {
  if (!found.value) return [];
  const { certificate: c } = found.value;
  return [
    { label: "For", hint: c.names.length > 1 ? `${c.names.length} names` : undefined, value: c.names.join(", ") },
    { label: "Signed by", value: c.issuer },
    { label: "Valid from", value: day(c.from) },
    { label: "Valid until", value: day(c.until) },
    { label: "Key", value: c.key },
    { label: "SHA-256", hint: "Its fingerprint", value: c.sha256 },
  ];
});

async function look(): Promise<void> {
  const host = hostOf(typed.value);
  if (!host) return;
  const port = portOf(typed.value) ?? 443;
  const mine = ++turn;
  step.value = `Asking ${host} for its certificate`;
  problem.value = null;
  try {
    const certificate = await certificateAt(host, port);
    if (mine !== turn) return;
    found.value = { host, port, certificate };
    remember("certificate", port === 443 ? host : `${host}:${port}`);
  } catch (error) {
    if (mine !== turn) return;
    found.value = null;
    problem.value = errorText(error);
  } finally {
    if (mine === turn) step.value = null;
  }
}

function pick(text: string): void {
  const [host, port] = [hostOf(text), portOf(text)];
  typed.value = port && port !== 443 ? `${host}:${port}` : host;
  void look();
}

function clear(): void {
  turn++;
  typed.value = "";
  found.value = null;
  problem.value = null;
  step.value = null;
}

const next = computed<Step[]>(() => {
  const text = found.value?.host ?? "";
  return [
    { tool: "site", act: "Check its page", text: found.value && found.value.port !== 443 ? `https://${text}:${found.value.port}` : text },
    ...(sites.value.some((s) => hostOf(urlOf(s)) === text) ? [] : [{ tool: "domain", act: "Check its domain and mail", text }]),
  ];
});

const WAITING = [
  { icon: CalendarClock, title: "How long it lasts", text: "The day it stops working, and how many days are left." },
  { icon: BadgeCheck, title: "Whether a browser accepts it", text: "And why it does not, when it does not." },
  { icon: ListChecks, title: "Which names it is for", text: "And whether the one you asked about is among them." },
  { icon: Globe, title: "Any server that speaks TLS", text: "Write the port after the name: mail.example.com:993." },
];

useTool("certificate", { take: pick, clear, empty: () => !typed.value && !found.value && !problem.value, again: () => void look() });
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-3">
      <form class="flex gap-2" @submit.prevent="look">
        <Input v-model="typed" placeholder="example.com, or mail.example.com:993" aria-label="Host" class="flex-1 bg-card font-mono text-[13px]" autofocus />
        <Button type="submit" :disabled="!!step || !typed.trim()">Check the certificate</Button>
      </form>
      <QuickPicks :recent="recent" :current="typed" :sites="secure" @pick="pick" @site="(s) => pick(urlOf(s))" />
    </div>
    <Progress v-if="step" :step="step" />
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>
    <div v-if="found" class="space-y-5 transition-opacity" :class="step ? 'opacity-50' : ''" data-testid="certificate">
      <h3 class="font-mono text-[17px] font-semibold">{{ found.host }}<span v-if="found.port !== 443" class="text-muted-foreground">:{{ found.port }}</span></h3>
      <Figures :columns="3">
        <Figure label="A browser" :value="found.certificate.trusted ? 'Accepts it' : 'Refuses it'" :tone="found.certificate.trusted ? undefined : 'bad'" />
        <Figure :label="left < 0 ? 'Expired' : 'Expires in'" :value="left < 0 ? `${-left} days ago` : `${left} days`" :tone="left < 0 ? 'bad' : left < 15 ? 'warn' : undefined" />
        <Figure label="For this name" :value="covers ? 'Yes' : 'No'" :tone="covers ? undefined : 'bad'" />
      </Figures>
      <InfoBanner v-if="found.certificate.problem" variant="destructive">{{ found.certificate.problem }}</InfoBanner>
      <InfoBanner v-if="!covers" variant="warning">{{ found.host }} is not among the names it is for.</InfoBanner>
      <CopyRows :rows="rows" label="The certificate" />
      <NextSteps :steps="next" />
    </div>
    <Awaiting v-else-if="!step && !problem" title="Check a host to see" :items="WAITING" />
  </div>
</template>
