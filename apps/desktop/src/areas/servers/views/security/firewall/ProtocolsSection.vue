<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { networkName, protocolOf, quicPort, type Protocols } from "../../../lib/firewall";
import { count } from "../../../lib/format";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions } from "../../../useServer";

const props = defineProps<{ protocols: Protocols | null }>();
const { run, isBusy } = useActions();
const h2 = computed(() => (props.protocols ? protocolOf(props.protocols, "http2") : null));
const h3 = computed(() => (props.protocols ? protocolOf(props.protocols, "http3") : null));
const port = computed(() => (props.protocols ? quicPort(props.protocols) : "closed"));
const holders = computed(() => (props.protocols?.http3?.held_by ?? []).map(networkName).join(" and "));
const without = computed(() => props.protocols?.http3?.without ?? []);
const unattended = computed(() => props.protocols?.nginx?.autoupdate === false && (h2.value?.enabled || h3.value?.enabled));

const LABEL = { http2: "HTTP/2", http3: "HTTP/3" };
const BODY = {
  http2: ["Every HTTPS site of this server answers it, and a browser that does not ask for it still gets HTTP/1.1. nginx is tested first, then it reloads.", "The sites go back to HTTP/1.1 over TLS."],
  http3: ["Every app with a certificate answers it over QUIC. Port 443/udp is opened in the firewall. nginx is tested first, then it reloads.", "Port 443/udp is closed, and the apps answer over TCP only."],
};
const set = (which: "http2" | "http3", on: boolean, again = false): void =>
  void run("firewall/protocols", (api) => (on ? api.put(`/firewall/${which}`) : api.delete(`/firewall/${which}`)), {
    label: `Turn ${LABEL[which]} ${on ? "on" : "off"}`,
    confirm: again ? undefined : { title: `Turn ${LABEL[which]} ${on ? "on" : "off"}?`, body: BODY[which][on ? 0 : 1] ?? "", action: on ? "Turn on" : "Turn off", calm: on },
    done: `${LABEL[which]} is ${on ? "on" : "off"}`,
    refresh: ["firewall"],
  });
</script>

<template>
  <Section title="HTTP/2 and HTTP/3" description="For the whole server, off until turned on. Pages load over fewer and faster connections, HTTP/3 most of all on phones and unsteady networks." flush>
    <p v-if="!protocols" class="px-5 py-5 text-[13px] text-muted-foreground">The Cipi on this server cannot do it from here yet. Update it first.</p>
    <ul v-else>
      <li class="flex items-start gap-4 border-b px-5 py-4 text-[13px]">
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-3 font-medium">HTTP/2 <Status :tone="h2?.enabled ? 'ok' : 'idle'">{{ h2?.enabled ? "On" : "Off" }}</Status></p>
          <p class="mt-1 max-w-[72ch] text-muted-foreground">{{ h2?.blocked ?? (h2?.enabled ? "Every HTTPS site of this server answers it." : "Every HTTPS site of this server would answer it.") }}</p>
          <p v-if="h2?.elsewhere.length" class="mt-1 text-xs text-muted-foreground">Also turned on in a configuration Cipi did not write: {{ h2.elsewhere.join(", ") }}</p>
        </div>
        <Button variant="outline" size="sm" :disabled="isBusy('firewall/protocols') || (!h2?.enabled && !!h2?.blocked)" @click="set('http2', !h2?.enabled)">{{ h2?.enabled ? "Turn off" : "Turn on" }}</Button>
      </li>
      <li class="flex items-start gap-4 px-5 py-4 text-[13px]">
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-3 font-medium">HTTP/3 <Status :tone="h3?.enabled ? (port === 'closed' ? 'bad' : 'ok') : 'idle'">{{ h3?.enabled ? "On" : "Off" }}</Status></p>
          <p class="mt-1 max-w-[72ch] text-muted-foreground">
            <template v-if="h3?.blocked">{{ h3.blocked }}</template>
            <template v-else-if="h3?.enabled">{{ protocols.http3?.vhosts ?? 0 }} of {{ count(protocols.http3?.https_vhosts ?? 0, "app") }} with a certificate answer it, on port 443/udp.</template>
            <template v-else>Every app with a certificate would answer it over QUIC, on port 443/udp.</template>
            <template v-if="port === 'held' && holders"> Zero Trust keeps the web ports to {{ holders }}, so 443/udp {{ h3?.enabled ? "stays" : "would stay" }} closed with them.</template>
            <template v-else-if="h3?.enabled && port === 'unfiltered'"> No firewall is active on this server, so nothing here filters it.</template>
          </p>
          <p v-if="without.length" class="mt-1 text-xs text-muted-foreground">Left without it, because their nginx configuration was changed by hand: {{ without.join(", ") }}</p>
          <p v-if="h3?.enabled && port === 'closed'" class="mt-1 text-destructive">Port 443/udp is closed in the firewall, so nobody reaches it.</p>
        </div>
        <Button v-if="h3?.enabled && (port === 'closed' || without.length)" variant="outline" size="sm" :disabled="isBusy('firewall/protocols')" @click="set('http3', true, true)">Set it up again</Button>
        <Button variant="outline" size="sm" :disabled="isBusy('firewall/protocols') || (!h3?.enabled && !!h3?.blocked)" @click="set('http3', !h3?.enabled)">{{ h3?.enabled ? "Turn off" : "Turn on" }}</Button>
      </li>
    </ul>
    <template #note>A firewall of your provider has to let 443/udp through too. A domain behind Cloudflare gets both from Cloudflare, whatever is set here.</template>
  </Section>
  <InfoBanner v-if="unattended" variant="warning">The nightly update of nginx is off, so its next security fixes wait for someone to install them. Turn it on, on the server: sudo cipi autoupdate on nginx</InfoBanner>
</template>
