<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import type { RealIp } from "../../../lib/firewall";
import { ago, count } from "../../../lib/format";
import { isPort, networkProblem } from "../../../lib/rules";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import TagInput from "../../../ui/TagInput.vue";
import { useActions, useFormErrors } from "../../../useServer";

/** Behind a proxy every request comes from the proxy: here nginx is told whom
 *  to believe when they say who the visitor is. */
const props = defineProps<{ real: RealIp | null }>();
const { run, isBusy } = useActions();
const REFRESH = ["firewall"];
const FALLBACK = [{ id: "cloudflare", label: "Cloudflare", header: "CF-Connecting-IP" }];
const sources = computed(() => (props.real?.sources?.length ? props.real.sources : FALLBACK));
const HINT: Record<string, string> = {
  cloudflare: "Domains behind the orange cloud, or a Cloudflare Tunnel. Its published addresses, read again every night.",
  proxy: "The header is believed from its addresses only.",
  tunnel: "An agent on this very server hands the requests on: ngrok, Tailscale Funnel, frp.",
  url: "An https address that lists the ones to believe, one on each line. Read again every night.",
  "proxy-protocol": "It forwards TCP and says who connected. nginx listens for it on a port of its own.",
};
const NAME = computed(() => sources.value.find((s) => s.id === props.real?.provider)?.label ?? props.real?.provider ?? "Cloudflare");
const CDNS = ["fastly", "bunny", "cloudfront"];

const errors = useFormErrors(["addresses", "header", "url", "port"]);
const form = ref<{ source: string; addresses: string[]; header: string; url: string; port: string } | null>(null);
const needsAddresses = computed(() => ["proxy", "proxy-protocol"].includes(form.value?.source ?? ""));
const ready = computed(() => {
  const f = form.value;
  if (!f) return false;
  if (f.header.trim() && !/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(f.header.trim())) return false;
  if (needsAddresses.value && !f.addresses.length) return false;
  if (f.source === "proxy-protocol") return isPort(f.port) && Number(f.port) >= 1024;
  return f.source !== "url" || /^https:\/\/\S+$/.test(f.url.trim());
});
const turnOn = (): void => {
  const f = form.value;
  if (!f) return;
  const header = f.header.trim() ? { header: f.header.trim() } : {};
  const [path, body]: [string, Record<string, unknown> | undefined] = CDNS.includes(f.source)
    ? ["/cdn", { cdn: f.source }]
    : f.source === "proxy"
      ? ["/proxy", { addresses: f.addresses, ...header }]
      : f.source === "tunnel"
        ? ["/tunnel", header]
        : f.source === "url"
          ? ["/url", { url: f.url.trim(), ...header }]
          : f.source === "proxy-protocol"
            ? ["/proxy-protocol", { addresses: f.addresses, port: Number(f.port) }]
            : ["", undefined];
  void run("firewall/real-ip", (api) => api.put(`/firewall/real-ip${path}`, body), { label: "Take the visitor's address from the proxy", done: "nginx now sees the visitors", form: errors, refresh: REFRESH, accepted: () => (form.value = null) });
};
const refresh = (): void => void run("firewall/real-ip", (api) => api.post("/firewall/real-ip/refresh"), { label: "Read the addresses again", done: "Addresses read again", refresh: REFRESH });
const turnOff = (): void =>
  void run("firewall/real-ip", (api) => api.delete("/firewall/real-ip"), {
    label: "Stop taking the visitor's address from the proxy",
    confirm: {
      title: `Stop taking the visitor's address from ${NAME.value}?`,
      body: props.real?.bans_active ? "Every visitor then looks like the proxy, and fail2ban or CrowdSec could ban the proxy itself, which takes down every site behind it. Take the sites out of the proxy first." : "The logs and the apps then show the address of the proxy instead of the visitor.",
      action: "Turn off",
    },
    done: "nginx sees the address of each connection again",
    refresh: REFRESH,
  });
</script>

<template>
  <Section title="The visitor's address" description="Behind a CDN, a proxy or a tunnel, every request seems to come from it. Here nginx learns whom to believe when they say who the visitor is, so that logs, bans and apps see the visitor.">
    <template #actions>
      <Button v-if="real && !real.enabled && real.kept_by !== 'other'" variant="outline" size="sm" @click="(errors.clear(), (form = { source: sources[0]?.id ?? 'cloudflare', addresses: [], header: '', url: '', port: '8443' }))">Set up</Button>
      <template v-else-if="real?.enabled">
        <Button v-if="real.nightly_refresh || !real.provider || real.provider === 'cloudflare'" variant="outline" size="sm" :disabled="isBusy('firewall/real-ip')" @click="refresh"><RefreshCw /> Read the addresses again</Button>
        <Button v-if="real.can_disable !== false" variant="outline" size="sm" :disabled="isBusy('firewall/real-ip')" @click="turnOff">Turn off</Button>
      </template>
    </template>
    <p v-if="!real" class="text-[13px] text-muted-foreground">The Cipi on this server cannot do it from here yet. Update it, or on the server: <CopyText value="sudo cipi nginx real-ip cloudflare" label="command" /></p>
    <p v-else-if="real.kept_by === 'other'" class="text-[13px] text-muted-foreground">nginx already has a real_ip configuration that Cipi did not write (set_real_ip_from in /etc/nginx). It is changed on the server.</p>
    <Details v-else-if="real.enabled">
      <DetailRow label="State"><Status tone="ok">On, behind {{ NAME }}</Status></DetailRow>
      <DetailRow label="Header" :value="real.header" mono />
      <DetailRow v-if="real.url" label="List" :value="real.url" copy />
      <DetailRow v-if="real.port" label="Port" :value="real.port" mono />
      <DetailRow label="Believed from" :value="`${count(real.ranges ?? 0, 'address or network', 'addresses and networks')}${real.refreshed_at ? `, read ${ago(real.refreshed_at)}` : ''}`" />
      <DetailRow v-if="real.addresses?.length" label="Addresses" :value="real.addresses.join('  ')" mono />
      <DetailRow v-if="real.kept_by === 'zero-trust' || real.kept_by === 'both'" label="Kept by" value="Zero Trust, which needs it: it stays on until that is turned off" />
    </Details>
    <Status v-else tone="idle">Off. nginx sees the address of each connection.</Status>
    <template v-if="real?.enabled" #note>A visitor who comes through the proxy cannot be stopped by the firewall here: block them at the proxy.</template>
  </Section>

  <FormDialog :open="form !== null" title="Take the visitor's address" action="Turn on" :busy="isBusy('firewall/real-ip')" :disabled="!ready" :errors="errors" @update:open="form = null" @submit="turnOn">
    <template v-if="form">
      <Field v-slot="{ id }" label="What it is behind" :hint="HINT[form.source] ?? 'Its published addresses, read again every night.'"><Select :id="id" v-model="form.source" class="h-9 w-full" aria-label="What it is behind" :options="sources.map((s) => ({ value: s.id, label: s.label }))" /></Field>
      <Field v-if="needsAddresses" v-slot="{ id }" label="Its addresses" hint="Addresses or networks. Only these are believed." :error="errors.fields.value.addresses"><TagInput :id="id" v-model="form.addresses" label="Its addresses" placeholder="10.0.0.5" :check="networkProblem" /></Field>
      <Field v-if="form.source === 'url'" v-slot="{ id, invalid }" label="Address of the list" :error="errors.fields.value.url"><Input :id="id" v-model="form.url" class="font-mono" placeholder="https://example.com/proxies.txt" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-if="form.source === 'proxy-protocol'" v-slot="{ id, invalid }" label="Port nginx listens on for it" hint="1024 to 65535, opened in the firewall to those addresses only." :error="errors.fields.value.port"><Input :id="id" v-model="form.port" type="number" class="font-mono" :aria-invalid="invalid" /></Field>
      <Field v-if="['proxy', 'tunnel', 'url'].includes(form.source)" v-slot="{ id, invalid }" label="Header" optional :error="errors.fields.value.header"><Input :id="id" v-model="form.header" class="font-mono" :placeholder="sources.find((s) => s.id === form?.source)?.header ?? 'X-Forwarded-For'" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
    </template>
  </FormDialog>
</template>
