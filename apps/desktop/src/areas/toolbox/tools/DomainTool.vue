<script setup lang="ts">
import { computed, ref } from "vue";

import DataTable from "@/areas/servers/ui/DataTable.vue";
import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { dns, registration, type DnsAnswer, type Resolver } from "../api";
import { hostOf, judgeMail, parents, readMail, readRegistration, type Registration } from "../lib/domain";
import type { Finding } from "../lib/findings";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import FindingList from "../ui/FindingList.vue";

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
const problem = ref<string | null>(null);
const busy = ref(false);
let turn = 0;

const rows = computed(() => (report.value?.answers ?? []).flatMap((a) => a.records.map((r, i) => ({ ...r, key: `${a.kind}${i}` }))));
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
  busy.value = true;
  problem.value = null;
  try {
    const answers = await dns(host, KINDS, resolver.value);
    if (mine !== turn) return;
    report.value = { host, answers, mail: null, registered: undefined };
    const ask = async (name: string): Promise<string[]> => (await dns(name, ["TXT"], resolver.value))[0]?.records.map((r) => r.value.trim()) ?? [];
    const [mail, registered] = await Promise.all([readMail(host, answers, ask, selector.value.trim() ? [selector.value.trim().replace(/\._domainkey.*$/, "")] : []), registry(host)]);
    if (mine === turn) report.value = { host, answers, mail: judgeMail(host, mail), registered };
  } catch (error) {
    if (mine !== turn) return;
    report.value = null;
    problem.value = errorText(error);
  } finally {
    if (mine === turn) busy.value = false;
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
</script>

<template>
  <div class="space-y-6">
    <form class="flex flex-wrap items-end gap-3" @submit.prevent="look">
      <Field v-slot="{ id }" label="Domain" class="min-w-60 flex-1"><Input :id="id" v-model="typed" placeholder="example.com" class="bg-card font-mono text-[13px]" autofocus /></Field>
      <Field v-slot="{ id }" label="DKIM selector" optional class="w-40"><Input :id="id" v-model="selector" placeholder="s=" class="bg-card font-mono text-[13px]" /></Field>
      <Field v-slot="{ id }" label="Ask" class="w-32"><Select :id="id" v-model="resolver" :options="RESOLVERS" aria-label="DNS service" class="h-9 w-full" /></Field>
      <Button type="submit" :disabled="busy || !typed.trim()"><Spinner v-if="busy" class="size-4" /> Look up</Button>
    </form>
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

    <template v-if="report">
      <InfoBanner v-for="t in troubles" :key="t.kind" variant="warning">{{ t.kind }}: {{ t.problem }}</InfoBanner>
      <Section title="Mail" flush>
        <FindingList v-if="report.mail" :findings="report.mail" open />
        <p v-else class="flex items-center gap-2 px-5 py-4 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Reading SPF, DKIM and DMARC</p>
      </Section>
      <Section title="Records" :count="rows.length" flush>
        <DataTable
          :rows="rows"
          :row-key="(r) => r.key"
          :columns="[{ key: 'kind', label: 'Kind', mono: true, class: 'w-20' }, { key: 'value', label: 'Value', mono: true }, { key: 'ttl', label: 'Kept for', align: 'right', class: 'w-24' }]"
          label="DNS records"
          empty="There are no records for this name."
        >
          <template #value="{ row }"><span class="selectable break-all">{{ row.value }}</span></template>
          <template #ttl="{ row }"><span class="whitespace-nowrap text-muted-foreground">{{ row.ttl >= 3600 ? `${Math.round(row.ttl / 3600)} h` : row.ttl >= 60 ? `${Math.round(row.ttl / 60)} min` : `${row.ttl} s` }}</span></template>
        </DataTable>
      </Section>
      <Section title="Registration">
        <p v-if="report.registered === undefined" class="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Asking the registry</p>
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
    </template>
  </div>
</template>
