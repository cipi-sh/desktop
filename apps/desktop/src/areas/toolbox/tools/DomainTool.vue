<script setup lang="ts">
import { AtSign, CalendarClock, ListTree } from "lucide-vue-next";
import { computed, ref } from "vue";

import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { dns, registration, type DnsAnswer, type Resolver } from "../api";
import { hostOf, judgeMail, parents, readMail, readRegistration, type Registration } from "../lib/domain";
import type { Finding } from "../lib/findings";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { recentOf, remember } from "../lib/recent";
import { errorText } from "../lib/words";
import Awaiting from "../ui/Awaiting.vue";
import CopyRows from "../ui/CopyRows.vue";
import FindingList from "../ui/FindingList.vue";
import NextSteps, { type Step } from "../ui/NextSteps.vue";
import Progress from "../ui/Progress.vue";
import QuickPicks from "../ui/QuickPicks.vue";

const KINDS = ["A", "AAAA", "CNAME", "MX", "NS", "TXT", "CAA", "SOA"] as const;
const RESOLVERS = [{ value: "cloudflare", label: "Cloudflare" }, { value: "google", label: "Google" }] as const;

interface Report {
  host: string;
  answers: DnsAnswer[];
  mail: Finding[] | null;
  /** Undefined while it is asked. */
  registered: Registration | null | undefined;
}

const typed = kept("domain.name", "");
const resolver = kept<Resolver>("domain.resolver", "cloudflare");
const selector = kept("domain.selector", "");
const report = kept<Report | null>("domain.report", null);
const recent = recentOf("domain");
const problem = ref<string | null>(null);
const step = ref<string | null>(null);
let turn = 0;

const keptFor = (ttl: number): string => `kept ${ttl >= 3600 ? `${Math.round(ttl / 3600)} h` : ttl >= 60 ? `${Math.round(ttl / 60)} min` : `${ttl} s`}`;
const rows = computed(() => (report.value?.answers ?? []).flatMap((a) => a.records.map((r) => ({ label: a.kind, hint: keptFor(r.ttl), value: r.value }))));
const troubles = computed(() => (report.value?.answers ?? []).filter((a) => a.problem));
const left = computed(() => {
  const until = report.value?.registered?.expires;
  return until ? Math.floor((new Date(until).getTime() - Date.now()) / 86_400_000) : null;
});
const day = (date: Date | null | undefined): string | null => (date ? new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : null);

async function look(): Promise<void> {
  const host = hostOf(typed.value);
  if (!host) return;
  const mine = ++turn;
  step.value = `Asking for the records of ${host}`;
  problem.value = null;
  try {
    const answers = await dns(host, KINDS, resolver.value);
    if (mine !== turn) return;
    report.value = { host, answers, mail: null, registered: undefined };
    remember("domain", host);
    step.value = "Reading SPF, DKIM and DMARC, and asking the registry";
    const ask = async (name: string): Promise<string[]> => (await dns(name, ["TXT"], resolver.value))[0]?.records.map((r) => r.value.trim()) ?? [];
    const [mail, registered] = await Promise.all([readMail(host, answers, ask, selector.value.trim() ? [selector.value.trim().replace(/\._domainkey.*$/, "")] : []), registry(host)]);
    if (mine === turn) report.value = { host, answers, mail: judgeMail(host, mail), registered };
  } catch (error) {
    if (mine !== turn) return;
    report.value = null;
    problem.value = errorText(error);
  } finally {
    if (mine === turn) step.value = null;
  }
}

/** A registry only knows the name that was registered: `shop.example.com` is
 *  asked, then `example.com`. */
async function registry(host: string): Promise<Registration | null> {
  for (const name of parents(host).reverse()) {
    const found = readRegistration(await registration(name).catch(() => null));
    if (found) return found;
  }
  return null;
}

function pick(name: string): void {
  typed.value = hostOf(name);
  void look();
}

function clear(): void {
  turn++;
  typed.value = "";
  selector.value = "";
  report.value = null;
  problem.value = null;
  step.value = null;
}

const next = computed<Step[]>(() => {
  const text = report.value?.host ?? "";
  return [{ tool: "certificate", act: "Check its certificate", text }, { tool: "site", act: "Check its page", text }];
});

const WAITING = [
  { icon: AtSign, title: "Mail", text: "Whether SPF, DKIM and DMARC let your mail arrive, and stop who writes in your name." },
  { icon: ListTree, title: "Records", text: "A, AAAA, CNAME, MX, NS, TXT, CAA and SOA, each to copy." },
  { icon: CalendarClock, title: "Registration", text: "Who registered the name, until when, and whether it is locked." },
];

useTool("domain", { take: pick, clear, empty: () => !typed.value && !selector.value && !report.value && !problem.value, again: () => void look() });
</script>

<template>
  <div class="space-y-5">
    <form class="space-y-3" @submit.prevent="look">
      <div class="flex gap-2">
        <Input v-model="typed" placeholder="example.com, an address or an e-mail" aria-label="Domain" class="flex-1 bg-card font-mono text-[13px]" autofocus />
        <Button type="submit" :disabled="!!step || !typed.trim()">Check the domain</Button>
      </div>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
        <label class="flex items-center gap-2"><span class="text-muted-foreground">Ask the DNS of</span> <Select v-model="resolver" :options="RESOLVERS" aria-label="DNS service" class="w-32 bg-card text-[13px]" /></label>
        <label class="flex items-center gap-2" title="The name after s= in the DKIM-Signature of a message you sent. The usual ones are tried without it.">
          <span class="text-muted-foreground">DKIM selector, if it is an unusual one</span> <Input v-model="selector" placeholder="s=" aria-label="DKIM selector" class="h-8 w-32 bg-card font-mono text-[13px]" />
        </label>
      </div>
      <QuickPicks :recent="recent" :current="typed" @pick="pick" />
    </form>
    <Progress v-if="step" :step="step" />
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

    <div v-if="report" class="space-y-6">
      <h3 class="font-mono text-[17px] font-semibold">{{ report.host }}</h3>
      <InfoBanner v-for="t in troubles" :key="t.kind" variant="warning">{{ t.kind }}: {{ t.problem }}</InfoBanner>
      <NextSteps :steps="next" />
      <Section title="Mail" flush>
        <FindingList v-if="report.mail" :findings="report.mail" open />
        <p v-else class="px-5 py-4 text-[13px] text-muted-foreground">What it says of the mail comes in a moment.</p>
      </Section>
      <section>
        <h3 class="mb-3 flex items-baseline gap-2 font-display text-[15px] font-semibold">Records <span class="font-mono text-xs font-normal text-faint">{{ rows.length }}</span></h3>
        <CopyRows v-if="rows.length" :rows="rows" label="DNS records" />
        <p v-else class="border border-dashed border-input px-4 py-3 text-[13px] text-muted-foreground">There are no records for this name. Is it written right?</p>
      </section>
      <Section title="Registration">
        <p v-if="report.registered === undefined" class="text-[13px] text-muted-foreground">The registry has not answered yet.</p>
        <p v-else-if="!report.registered" class="text-[13px] text-muted-foreground">The registry of this domain does not answer to RDAP, or does not know the name.</p>
        <Details v-else>
          <DetailRow label="Domain" :value="report.registered.domain" mono />
          <DetailRow label="Registrar" :value="report.registered.registrar" />
          <DetailRow label="Registered until">
            <Status v-if="left !== null" :tone="left < 0 ? 'bad' : left < 45 ? 'warn' : 'ok'">{{ day(report.registered.expires) }}, {{ left < 0 ? "expired" : `${left} days left` }}</Status>
            <span v-else class="text-faint">The registry does not say</span>
          </DetailRow>
          <DetailRow label="Since" :value="day(report.registered.since)" />
          <DetailRow label="Name servers" :value="report.registered.nameservers.join(', ')" mono />
          <DetailRow label="Transfer"><Status :tone="report.registered.locked ? 'ok' : 'warn'">{{ report.registered.locked ? "Locked" : "Not locked: ask your registrar to lock it" }}</Status></DetailRow>
        </Details>
      </Section>
    </div>
    <Awaiting v-else-if="!step && !problem" title="Check a domain to see" :items="WAITING" />
  </div>
</template>
