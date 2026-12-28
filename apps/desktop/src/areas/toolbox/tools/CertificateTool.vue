<script setup lang="ts">
import { computed, ref } from "vue";

import CopyText from "@/areas/servers/ui/CopyText.vue";
import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { certificateAt, type Certificate } from "../api";
import { hostOf } from "../lib/domain";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";

const typed = kept("certificate.host", "");
const found = kept<{ host: string; certificate: Certificate } | null>("certificate.found", null);
const problem = ref<string | null>(null);
const busy = ref(false);

const left = computed(() => (found.value ? Math.floor((found.value.certificate.until - Date.now() / 1000) / 86400) : 0));
const day = (at: number): string => new Date(at * 1000).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const covers = computed(() => {
  const { host, certificate } = found.value ?? { host: "", certificate: { names: [] } };
  return certificate.names.some((n) => n === host || (n.startsWith("*.") && host.split(".").slice(1).join(".") === n.slice(2)));
});

async function look(): Promise<void> {
  const host = hostOf(typed.value);
  if (!host) return;
  // The host and the port of an address, whatever else it has.
  const port = Number(/^(?:[a-z]+:\/\/)?[^/?#]*:(\d+)(?:[/?#]|$)/i.exec(typed.value.trim())?.[1] ?? 443);
  busy.value = true;
  problem.value = null;
  try {
    found.value = { host, certificate: await certificateAt(host, port) };
  } catch (error) {
    found.value = null;
    problem.value = errorText(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <form class="flex gap-2" @submit.prevent="look">
      <Input v-model="typed" placeholder="example.com, or mail.example.com:8443" aria-label="Host" class="flex-1 bg-card font-mono text-[13px]" autofocus />
      <Button type="submit" :disabled="busy || !typed.trim()"><Spinner v-if="busy" class="size-4" /> Look</Button>
    </form>
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>
    <Section v-if="found" :title="found.host">
      <Details>
        <DetailRow label="A browser">
          <Status :tone="found.certificate.trusted ? 'ok' : 'bad'">{{ found.certificate.trusted ? "Accepts it" : "Refuses it" }}</Status>
          <p v-if="found.certificate.problem" class="mt-0.5 text-muted-foreground">{{ found.certificate.problem }}</p>
        </DetailRow>
        <DetailRow label="Until"><Status :tone="left < 0 ? 'bad' : left < 15 ? 'warn' : 'ok'">{{ day(found.certificate.until) }}, {{ left < 0 ? "expired" : `${left} days left` }}</Status></DetailRow>
        <DetailRow label="From" :value="day(found.certificate.from)" />
        <DetailRow label="Signed by" :value="found.certificate.issuer" />
        <DetailRow label="For">
          <ul class="selectable font-mono text-[12.5px]"><li v-for="name in found.certificate.names" :key="name">{{ name }}</li></ul>
          <p v-if="!covers" class="mt-1 text-warning">{{ found.host }} is not among them.</p>
        </DetailRow>
        <DetailRow label="Key" :value="found.certificate.key" mono />
        <DetailRow label="SHA-256"><CopyText :value="found.certificate.sha256" label="the fingerprint" /></DetailRow>
      </Details>
    </Section>
  </div>
</template>
