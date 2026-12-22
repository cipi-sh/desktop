<script setup lang="ts">
import { Lock, Power, Send } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { ago } from "../../../lib/format";
import { mailEnv, type Mailer } from "../../../lib/mailer";
import { isDomain, isPort, networkProblem } from "../../../lib/rules";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import ListEditor from "../../../ui/ListEditor.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useFormErrors } from "../../../useServer";
import { useEdited } from "../../../useEdited";
import Readiness from "./Readiness.vue";

const props = defineProps<{ mailer: Mailer }>();
const { run, isBusy } = useActions();
const REFRESH = ["mailer"];
const state = computed((): { tone: Tone; word: string } => {
  if (!props.mailer.enabled) return { tone: "idle", word: "Off" };
  return props.mailer.running ? { tone: "ok", word: "On" } : { tone: "bad", word: "Postfix is stopped" };
});

const toggle = (): void => {
  const on = !props.mailer.enabled;
  void run("mailer/enabled", (api) => api.put("/mailer/enabled", { enabled: on }), {
    label: on ? "Turn the mailer on" : "Turn the mailer off",
    confirm: on ? undefined : { title: "Turn the mailer off?", body: "Its ports close, so apps get an error when they send. Domains and users are kept, and what waits is still delivered.", action: "Turn off", icon: Power },
    done: on ? "The mailer is on" : "The mailer is off",
    refresh: REFRESH,
  });
};
const certificate = (): void => void run("mailer/tls", (api) => api.post("/mailer/tls"), { label: `Get a certificate for ${props.mailer.hostname}`, refresh: ["mailer", "mailer/check"] });

const errors = useFormErrors(["port", "implicit"]);
const ports = ref<{ port: string; implicit: string } | null>(null);
const savePorts = (): void => {
  const p = ports.value;
  if (!p) return;
  void run("mailer/port", (api) => api.put("/mailer/port", { port: Number(p.port), implicit: p.implicit.trim() || "off" }), { label: "Change the ports of the mailer", done: "Ports changed", form: errors, refresh: REFRESH, accepted: () => (ports.value = null) });
};

const access = useEdited(() => props.mailer.access ?? []);
const saveAccess = (): void =>
  void run("mailer/access", (api) => (access.draft.value.length ? api.put("/mailer/access", { addresses: access.draft.value }) : api.delete("/mailer/access")), {
    label: "Change who may connect",
    done: access.draft.value.length ? "Only these addresses may connect" : "Any address may connect",
    refresh: REFRESH,
  });

const relayErrors = useFormErrors(["host", "port", "user", "password"]);
const relay = ref<{ host: string; port: string; user: string; password: string } | null>(null);
const saveRelay = (): void => {
  const r = relay.value;
  if (!r) return;
  void run("mailer/relay", (api) => api.put("/mailer/relay", { host: r.host.trim().toLowerCase(), port: Number(r.port), user: r.user.trim(), password: r.password }), { label: "Send through the relay", done: `Mail leaves through ${r.host.trim()}`, form: relayErrors, refresh: REFRESH, accepted: () => (relay.value = null) });
};
const relayOff = (): void =>
  void run("mailer/relay", (api) => api.delete("/mailer/relay"), { label: "Stop using the relay", confirm: { title: "Stop using the relay?", body: "Mail leaves from this server itself again, to port 25 of the recipients. Its password is deleted here.", action: "Stop using it" }, done: "Mail leaves from this server", refresh: REFRESH });
</script>

<template>
  <Section title="Service">
    <template #actions><Button variant="outline" size="sm" :disabled="isBusy('mailer/enabled')" @click="toggle"><Power /> {{ mailer.enabled ? "Turn off" : "Turn on" }}</Button></template>
    <Details>
      <DetailRow label="State"><Status :tone="state.tone">{{ state.word }}</Status></DetailRow>
      <DetailRow label="Host" :value="mailer.hostname" copy>
        <template #action><Button variant="ghost" size="sm" :disabled="isBusy('mailer/tls')" @click="certificate"><Lock /> Get a certificate</Button></template>
      </DetailRow>
      <DetailRow label="Sign-in port" :value="`${mailer.port} with STARTTLS${mailer.implicit ? `, ${mailer.implicit} with TLS` : ''}`">
        <template #action><Button variant="ghost" size="sm" @click="(errors.clear(), (ports = { port: String(mailer.port ?? 587), implicit: mailer.implicit ? String(mailer.implicit) : '' }))">Change</Button></template>
      </DetailRow>
      <DetailRow label="Mail leaves" :value="mailer.relay ? `Through ${mailer.relay.host}:${mailer.relay.port}${mailer.relay.user ? `, as ${mailer.relay.user}` : ''}` : 'From this server, to port 25 of the recipients'">
        <template #action>
          <Button v-if="mailer.relay" variant="ghost" size="sm" :disabled="isBusy('mailer/relay')" @click="relayOff">Stop using it</Button>
          <Button variant="ghost" size="sm" @click="(relayErrors.clear(), (relay = { host: mailer.relay?.host ?? '', port: String(mailer.relay?.port ?? 587), user: mailer.relay?.user ?? '', password: '' }))"><Send /> {{ mailer.relay ? "Change" : "Use a relay" }}</Button>
        </template>
      </DetailRow>
      <DetailRow label="On this server since" :value="ago(mailer.since)" />
      <DetailRow label="For a Laravel app"><CopyText :value="mailEnv(mailer.hostname ?? '', mailer.port ?? 587)" label=".env lines" block /></DetailRow>
    </Details>
    <template #note>
      <span class="flex flex-wrap items-center gap-x-1.5">It can be uninstalled on the server only: <CopyText value="sudo cipi mailer uninstall" label="command" /></span>
    </template>
  </Section>
  <Section title="Who may connect" description="Addresses and networks that reach the sign-in ports. A user and a password are always needed too.">
    <ListEditor v-model="access.draft.value" label="Address or network" placeholder="10.0.0.0/24" empty="Everyone." :check="networkProblem" />
    <div v-if="access.dirty.value" class="mt-4 flex gap-2">
      <Button size="sm" :disabled="isBusy('mailer/access')" @click="saveAccess">{{ access.draft.value.length ? "Allow only these" : "Allow everyone" }}</Button>
      <Button variant="ghost" size="sm" @click="access.discard()">Discard</Button>
    </div>
  </Section>
  <Readiness />

  <FormDialog :open="ports !== null" title="Sign-in ports" action="Change ports" :busy="isBusy('mailer/port')" :disabled="!isPort(ports?.port ?? '') || (!!ports?.implicit.trim() && !isPort(ports.implicit.trim()))" :errors="errors" @update:open="ports = null" @submit="savePorts">
    <template v-if="ports">
      <Field v-slot="{ id, invalid }" label="Sign-in port" hint="587, or another where a provider blocks it." :error="errors.fields.value.port"><Input :id="id" v-model="ports.port" type="number" min="26" max="65535" class="font-mono" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="TLS port" optional hint="465: encrypted from the first byte. Empty: none." :error="errors.fields.value.implicit"><Input :id="id" v-model="ports.implicit" type="number" min="26" max="65535" class="font-mono" placeholder="465" :aria-invalid="invalid" /></Field>
      <p class="text-xs text-muted-foreground">Apps that sign in on the old port cannot send until theirs is changed.</p>
    </template>
  </FormDialog>
  <FormDialog :open="relay !== null" title="Send through a relay" action="Send through it" :busy="isBusy('mailer/relay')" :disabled="!isDomain(relay?.host.trim() ?? '') || !relay?.user.trim() || !relay.password || !isPort(relay.port)" :errors="relayErrors" @update:open="relay = null" @submit="saveRelay">
    <template v-if="relay">
      <p class="text-[13px] leading-relaxed text-muted-foreground">When port 25 is closed, or the address of this server is new, mail leaves through the SMTP of a provider such as Amazon SES, Brevo, Mailgun or Postmark.</p>
      <div class="grid grid-cols-[minmax(0,1fr)_7rem] gap-4">
        <Field v-slot="{ id, invalid }" label="Host" :error="relayErrors.fields.value.host"><Input :id="id" v-model="relay.host" class="font-mono" placeholder="smtp.example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="Port" :error="relayErrors.fields.value.port"><Input :id="id" v-model="relay.port" type="number" class="font-mono" :aria-invalid="invalid" /></Field>
      </div>
      <Field v-slot="{ id, invalid }" label="User" :error="relayErrors.fields.value.user"><Input :id="id" v-model="relay.user" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="Password" hint="Kept on the server, where only root reads it, and never shown again." :error="relayErrors.fields.value.password"><Input :id="id" v-model="relay.password" type="password" autocomplete="new-password" :aria-invalid="invalid" /></Field>
    </template>
  </FormDialog>
</template>
