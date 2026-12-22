<script setup lang="ts">
import { ArrowUpRight, Check } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { ago } from "../../../../lib/format";
import CopyText from "../../../../ui/CopyText.vue";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import DnsRecords from "../parts/DnsRecords.vue";
import { issued, stepOf, type Primary } from "./read";

/** The way of the whole app to CloudFront, one step after the other, and back. */
const props = defineProps<{ primary: Primary; busy: boolean }>();
defineEmits<{ make: []; move: []; back: [] }>();
const at = computed(() => stepOf(props.primary));
const ORDER = ["certificate", "distribution", "move", "live"];
const steps = computed(() =>
  [
    { key: "certificate", title: "Certificate" },
    { key: "distribution", title: "CloudFront" },
    { key: "move", title: "Move the traffic" },
  ].map((step) => ({ ...step, done: step.key === "certificate" ? issued(props.primary) : ORDER.indexOf(step.key) < ORDER.indexOf(at.value), now: step.key === at.value })),
);
const test = computed(() => `https://${props.primary.distribution_domain}`);
</script>

<template>
  <Section title="In front of the app" :description="`CloudFront, for ${primary.domains?.join(', ') || 'its domains'}.`" flush>
    <template #actions><Status :tone="primary.live ? 'ok' : 'idle'">{{ primary.live ? "Visitors go to Lambda" : "Visitors still go to this server" }}</Status></template>
    <ol class="divide-y">
      <li v-for="(step, i) in steps" :key="step.key" class="flex gap-4 px-5 py-4" :aria-current="step.now ? 'step' : undefined">
        <span class="tnum grid size-6 shrink-0 place-items-center border font-mono text-xs" :class="step.done ? 'border-transparent bg-selected text-brand' : step.now ? 'border-foreground' : 'text-faint'"><Check v-if="step.done" class="size-3.5" /><template v-else>{{ i + 1 }}</template></span>
        <div class="min-w-0 flex-1 space-y-3 text-[13px]">
          <h4 class="pt-0.5 font-medium" :class="step.done || step.now ? '' : 'text-muted-foreground'">{{ step.title }}</h4>
          <template v-if="step.key === 'certificate'">
            <p v-if="issued(primary)" class="text-muted-foreground">Issued by AWS.</p>
            <template v-else>
              <p class="leading-relaxed text-muted-foreground">AWS waits for these records at the DNS of the domains, then issues it by itself. They move no traffic.<template v-if="primary.cert_status"> Now: {{ primary.cert_status.replace(/_/g, " ").toLowerCase() }}.</template></p>
              <DnsRecords v-if="primary.cert_records?.length" :records="primary.cert_records" />
            </template>
          </template>
          <template v-else-if="step.key === 'distribution'">
            <template v-if="primary.distribution_domain">
              <p class="flex flex-wrap items-center gap-x-4 gap-y-1">
                <CopyText :value="primary.distribution_domain" label="the address" />
                <button type="button" class="inline-flex items-center gap-1 font-medium underline underline-offset-4 hover:text-brand" @click="toastOnError('Could not open the page', () => openInBrowser(test))">Try the app there <ArrowUpRight class="size-3.5" /></button>
              </p>
              <p v-if="primary.api_endpoint" class="text-xs text-muted-foreground">API Gateway behind it: <span class="selectable font-mono [font-variant-ligatures:none]">{{ primary.api_endpoint }}</span></p>
            </template>
            <template v-else>
              <p class="leading-relaxed text-muted-foreground">Made with the settings as they are, once the certificate is issued.</p>
              <Button v-if="step.now" variant="outline" size="sm" :disabled="busy" @click="$emit('make')">Make the distribution</Button>
            </template>
          </template>
          <template v-else>
            <p class="leading-relaxed text-muted-foreground">
              <template v-if="primary.live">Moved {{ ago(primary.cutover_at) }}. Going back gives the DNS records to put back; this server answers as it always did.</template>
              <template v-else>Cipi checks the certificate, CloudFront and its address, then says which DNS records to change. Visitors move when you change them.<template v-if="primary.failback_at"> They came back to this server {{ ago(primary.failback_at) }}.</template></template>
            </p>
            <Button v-if="primary.live" variant="outline" size="sm" :disabled="busy" @click="$emit('back')">Go back to this server</Button>
            <Button v-else-if="step.now" variant="outline" size="sm" :disabled="busy" @click="$emit('move')">Move it to Lambda</Button>
          </template>
        </div>
      </li>
    </ol>
  </Section>
</template>
