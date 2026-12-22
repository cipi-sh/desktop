<script setup lang="ts">
import { Check as CheckIcon, Plus } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { segment } from "../../../api";
import { ago, moment } from "../../../lib/format";
import CopyText from "../../../ui/CopyText.vue";
import DataTable from "../../../ui/DataTable.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../../useServer";

interface Key {
  id: number;
  type?: string;
  comment?: string;
  fingerprint?: string;
  current_session?: boolean;
}
interface Port {
  port: number;
  default?: boolean;
  pending?: { port: number; previous: number; until?: string } | null;
  firewall_open?: boolean | null;
  changed_at?: string | null;
}

const { server } = useServer();
const { run, isBusy } = useActions();
const host = computed(() => server.value?.ip ?? server.value?.hostname ?? new URL(server.value?.url ?? "https://server").hostname);

const keys = useServerData("ssh/keys", (api) => api.get<Key[]>("/ssh/keys"));
const errors = useFormErrors(["key"]);
const adding = ref<string | null>(null);
const problem = computed(() => {
  const v = adding.value?.trim() ?? "";
  if (!v) return undefined;
  if (v.includes("PRIVATE KEY")) return "This is a private key. Paste the public one, from the file that ends in .pub";
  return /^(ssh-(ed25519|rsa)|ecdsa-sha2-\S+|sk-\S+) \S+/.test(v) ? undefined : "A public key starts with ssh-ed25519 or ssh-rsa";
});
const add = (): void => void run("ssh/keys", (api) => api.post("/ssh/keys", { key: adding.value?.trim() }), { label: "Add the SSH key", done: "Key added: whoever has it can sign in as cipi", form: errors, refresh: ["ssh/keys"], accepted: () => (adding.value = null) });
const remove = (k: Key): void =>
  void run("ssh/keys", (api) => api.delete(`/ssh/keys/${segment(k.id)}`), { label: `Remove the key ${k.comment || k.id}`, confirm: { title: `Remove the key ${k.comment || `number ${k.id}`}?`, body: "Whoever has it can no longer sign in as cipi on this server.", action: "Remove key" }, done: "Key removed", refresh: ["ssh/keys"] });

const port = useServerData("ssh/port", (api) => api.get<Port>("/ssh/port"));
const portErrors = useFormErrors(["port"]);
const moving = ref<string | null>(null);
const valid = computed(() => {
  const n = Number(moving.value);
  return (n === 22 || (n >= 1024 && n <= 65535)) && n !== port.data.value?.port;
});
const move = (): void =>
  void run("ssh/port", (api) => api.put("/ssh/port", { port: Number(moving.value) }), { label: `Open SSH on port ${moving.value}`, form: portErrors, refresh: ["ssh/port", "firewall"], accepted: () => (moving.value = null) });
const confirmPort = (p: NonNullable<Port["pending"]>): void =>
  void run("ssh/port", (api) => api.post("/ssh/port/confirm"), {
    label: `Close SSH on port ${p.previous}`,
    confirm: { title: `Did you sign in through port ${p.port}?`, body: `Port ${p.previous} is closed, in SSH and in the firewall. If ${p.port} does not work for you, you are locked out.`, action: "I signed in, close the old one", icon: CheckIcon },
    refresh: ["ssh/port", "firewall"],
  });
const revert = (p: NonNullable<Port["pending"]>): void => void run("ssh/port", (api) => api.post("/ssh/port/revert"), { label: `Go back to port ${p.previous}`, refresh: ["ssh/port", "firewall"] });
</script>

<template>
  <Section title="Keys of the cipi user" description="Whoever has one of these keys signs in as cipi, who can do everything on the server. Apps have users and keys of their own." :count="keys.data.value?.length" flush>
    <template #actions><Button size="sm" @click="(errors.clear(), (adding = ''))"><Plus /> Add key</Button></template>
    <Remote v-slot="{ data }" :from="keys" what="SSH keys" height="180px" bare>
      <DataTable
        label="SSH keys"
        :rows="data"
        :row-key="(k) => k.id"
        empty="No key: nobody signs in with one."
        :columns="[
          { key: 'comment', label: 'Key' },
          { key: 'fingerprint', label: 'Fingerprint' },
          { key: 'actions', label: '', align: 'right', class: 'w-36' },
        ]"
      >
        <template #comment="{ row }"><span class="font-medium">{{ row.comment || "No name" }}</span><span class="block font-mono text-xs text-muted-foreground">{{ row.type }}</span></template>
        <template #fingerprint="{ row }"><span class="selectable break-all font-mono text-[12px] text-muted-foreground">{{ row.fingerprint }}</span></template>
        <template #actions="{ row }">
          <span v-if="row.current_session" class="text-xs text-muted-foreground" title="Used by an SSH session that is open now, so it cannot be removed from here">In use now</span>
          <Button v-else variant="ghost" size="sm" :disabled="isBusy('ssh/keys')" @click="remove(row)">Remove</Button>
        </template>
      </DataTable>
    </Remote>
    <template #note><span class="flex flex-wrap items-center gap-x-1.5">Sign in with <CopyText :value="`ssh ${port.data.value && port.data.value.port !== 22 ? `-p ${port.data.value.port} ` : ''}cipi@${host}`" label="command" /></span></template>
  </Section>
  <Remote v-slot="{ data }" :from="port" what="SSH port" optional>
    <Section title="SSH port" description="Another port is not safer by itself, keys and bans are. It does take away most of the noise of the bots that knock on 22.">
      <template v-if="!data.pending" #actions><Button variant="outline" size="sm" :disabled="isBusy('ssh/port')" @click="(portErrors.clear(), (moving = ''))">Move it</Button></template>
      <template v-if="data.pending">
        <InfoBanner variant="warning">
          Port {{ data.pending.port }} waits to be confirmed. SSH answers on both {{ data.pending.previous }} and {{ data.pending.port }}{{ data.pending.until ? ` until ${moment(data.pending.until)}` : "" }}. Sign in through the new one now, in a terminal; if nobody confirms, it goes back to {{ data.pending.previous }} by itself.
        </InfoBanner>
        <div class="mt-4 space-y-4">
          <CopyText :value="`ssh -p ${data.pending.port} cipi@${host}`" label="command" block />
          <div class="flex gap-2">
            <Button size="sm" :disabled="isBusy('ssh/port')" @click="confirmPort(data.pending)">Confirm port {{ data.pending.port }}</Button>
            <Button variant="outline" size="sm" :disabled="isBusy('ssh/port')" @click="revert(data.pending)">Go back to {{ data.pending.previous }}</Button>
          </div>
        </div>
      </template>
      <Details v-else>
        <DetailRow label="Port" :value="`${data.port}${data.default ? ', the usual one' : ''}`" />
        <DetailRow label="Firewall"><Status :tone="data.firewall_open === false ? 'warn' : 'ok'">{{ data.firewall_open === null ? "Not active" : data.firewall_open ? "Open for it" : "Closed to the world" }}</Status></DetailRow>
        <DetailRow v-if="data.changed_at" label="Changed" :value="ago(data.changed_at)" />
      </Details>
    </Section>
  </Remote>

  <FormDialog :open="adding !== null" title="Add an SSH key" action="Add key" width="lg" :busy="isBusy('ssh/keys')" :disabled="!adding?.trim() || !!problem" :errors="errors" @update:open="adding = null" @submit="add">
    <Field v-slot="{ id }" label="Public key" hint="The content of a file such as ~/.ssh/id_ed25519.pub" :error="errors.fields.value.key ?? problem"><TextArea :id="id" :model-value="adding ?? ''" :rows="4" mono placeholder="ssh-ed25519 AAAA… you@laptop" @update:model-value="adding = $event" /></Field>
  </FormDialog>
  <FormDialog :open="moving !== null" title="Move SSH to another port" action="Open the new port" :busy="isBusy('ssh/port')" :disabled="!valid" :errors="portErrors" @update:open="moving = null" @submit="move">
    <Field v-slot="{ id, invalid }" label="New port" hint="22, or 1024 to 65535." :error="portErrors.fields.value.port"><Input :id="id" :model-value="moving ?? ''" type="number" min="22" max="65535" class="font-mono" placeholder="2222" :aria-invalid="invalid" @update:model-value="moving = String($event)" /></Field>
    <p class="text-[13px] leading-relaxed text-muted-foreground">Nothing is closed yet. Port {{ port.data.value?.port }} keeps answering until you confirm the new one after signing in through it. Without a confirmation within 30 minutes, it goes back by itself.</p>
  </FormDialog>
</template>
