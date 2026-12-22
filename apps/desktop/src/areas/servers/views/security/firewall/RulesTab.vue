<script setup lang="ts">
import { Plus, ShieldBan } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { familyOf, fromOf, keeperOf, portOf, portProblem, tooWide, type Firewall, type Rule } from "../../../lib/firewall";
import { networkProblem } from "../../../lib/rules";
import DataTable from "../../../ui/DataTable.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors } from "../../../useServer";

const props = defineProps<{ firewall: Firewall }>();
const { run, isBusy } = useActions();
const REFRESH = ["firewall"];
const rules = computed(() => (props.firewall.ufw.rules ?? []).filter((r) => r.kind !== "block"));
const blocks = computed(() => (props.firewall.ufw.rules ?? []).filter((r) => r.kind === "block"));

const errors = useFormErrors(["port", "from", "proto"]);
const opening = ref<{ port: string; proto: "tcp" | "udp"; from: string } | null>(null);
const problem = computed(() => {
  const o = opening.value;
  return { port: o?.port.trim() ? portProblem(o.port) : null, from: o?.from.trim() ? networkProblem(o.from.trim()) : null };
});
const open = (): void => {
  const o = opening.value;
  if (!o) return;
  const from = o.from.trim();
  void run("firewall/rules", (api) => api.post("/firewall/rules", { port: o.port.trim(), proto: o.proto, ...(from ? { from } : {}) }), {
    label: `Open port ${o.port.trim()}`,
    done: `Port ${o.port.trim()} is open to ${from || "everyone"}`,
    form: errors,
    refresh: REFRESH,
    accepted: () => (opening.value = null),
  });
};
const remove = (r: Rule): void =>
  void run("firewall/rules", (api) => api.delete("/firewall/rules", { body: { port: r.port, proto: r.proto || "tcp", action: r.action === "deny" ? "deny" : "allow", ...(r.from === "any" ? {} : { from: r.from }) } }), {
    label: `Remove the rule for ${portOf(r)}`,
    confirm: { title: `Remove the rule for ${portOf(r)}?`, body: r.action === "allow" ? `What connects to it from ${r.from === "any" ? "anywhere" : r.from} is cut off.` : `${r.from === "any" ? "Everyone" : r.from} may reach it again, if another rule allows it.`, action: "Remove rule" },
    done: "Rule removed",
    refresh: REFRESH,
  });

const blockErrors = useFormErrors(["address"]);
const blocking = ref<string | null>(null);
const blockProblem = computed(() => {
  const v = blocking.value?.trim() ?? "";
  return v ? (networkProblem(v) ?? (tooWide(v) ? "This network is too large to block" : null)) : null;
});
const block = (): void => {
  const address = blocking.value?.trim() ?? "";
  void run("firewall/blocks", (api) => api.post("/firewall/blocks", { address }), { label: `Block ${address}`, done: `${address} is blocked`, form: blockErrors, refresh: REFRESH, accepted: () => (blocking.value = null) });
};
const unblock = (r: Rule): void => void run("firewall/blocks", (api) => api.delete("/firewall/blocks", { body: { address: r.from } }), { label: `Unblock ${r.from}`, done: `${r.from} is no longer blocked`, refresh: REFRESH });
const ACTION: Record<string, string> = { allow: "Allowed", deny: "Refused", reject: "Refused", limit: "Limited" };
</script>

<template>
  <Section title="Ports" :count="rules.length" flush>
    <template #description>In the order they are read. What no rule allows is {{ firewall.ufw.default_incoming === "allow" ? "let in" : "refused" }}. {{ firewall.protected_ports?.length ? `Ports ${firewall.protected_ports.join(", ")} always stay open, so the server can be reached.` : "" }}</template>
    <template #actions><Button size="sm" @click="(errors.clear(), (opening = { port: '', proto: 'tcp', from: '' }))"><Plus /> Open a port</Button></template>
    <DataTable
      label="Firewall rules"
      :rows="rules"
      :row-key="(r) => `${r.action}-${portOf(r)}-${fromOf(r)}-${r.family}-${r.direction}`"
      :empty="firewall.ufw.installed ? 'No rule: nothing comes in.' : 'ufw, the firewall, is not installed on this server.'"
      :columns="[
        { key: 'port', label: 'Port' },
        { key: 'action', label: 'Rule' },
        { key: 'from', label: 'From' },
        { key: 'family', label: 'IP', from: 'lg' },
        { key: 'actions', label: '', align: 'right', class: 'w-36' },
      ]"
    >
      <template #port="{ row }"><span class="font-mono text-[13px] font-medium">{{ portOf(row) }}</span><span v-if="row.app" class="ml-2 text-xs text-muted-foreground">{{ row.app }}</span></template>
      <template #action="{ row }"><Status :tone="row.action === 'allow' ? 'ok' : row.action === 'limit' ? 'warn' : 'bad'">{{ ACTION[row.action] ?? row.action }}{{ row.direction === "out" ? ", going out" : "" }}</Status></template>
      <template #from="{ row }"><span class="font-mono text-[12.5px]">{{ fromOf(row) }}</span></template>
      <template #family="{ row }"><span class="text-muted-foreground">{{ familyOf(row.family) }}</span></template>
      <template #actions="{ row }">
        <span v-if="keeperOf(row)" class="text-xs text-muted-foreground" :title="keeperOf(row)?.why">{{ keeperOf(row)?.label }}</span>
        <Button v-else-if="row.kind === 'port'" variant="ghost" size="sm" :disabled="isBusy('firewall/rules')" @click="remove(row)">Remove</Button>
      </template>
    </DataTable>
  </Section>
  <Section title="Blocked addresses" description="No port answers them, whatever the rules allow, until they are unblocked. A ban ends by itself." :count="blocks.length" flush>
    <template #actions><Button variant="outline" size="sm" @click="(blockErrors.clear(), (blocking = ''))"><ShieldBan /> Block an address</Button></template>
    <ul>
      <li v-for="b in blocks" :key="b.from" class="flex h-11 items-center gap-4 border-b px-5 text-[13px] last:border-b-0">
        <span class="font-mono text-[12.5px]">{{ b.from }}</span>
        <span class="flex-1 text-xs text-muted-foreground">{{ familyOf(b.family) }}</span>
        <Button v-if="b.removable" variant="ghost" size="sm" :disabled="isBusy('firewall/blocks')" @click="unblock(b)">Unblock</Button>
      </li>
      <li v-if="!blocks.length" class="px-5 py-5 text-[13px] text-muted-foreground">No address is blocked.</li>
    </ul>
  </Section>

  <FormDialog :open="opening !== null" title="Open a port" action="Open port" :busy="isBusy('firewall/rules')" :disabled="!opening?.port.trim() || !!problem.port || !!problem.from" :errors="errors" @update:open="opening = null" @submit="open">
    <template v-if="opening">
      <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-4">
        <Field v-slot="{ id, invalid }" label="Port or range" :error="errors.fields.value.port ?? problem.port"><Input :id="id" v-model="opening.port" class="font-mono" placeholder="8080" autocomplete="off" :aria-invalid="invalid" /></Field>
        <div>
          <p class="mb-1.5 text-[13px] font-medium">Protocol</p>
          <SegmentedControl v-model="opening.proto" variant="plain" size="md" aria-label="Protocol" :options="[{ value: 'tcp', label: 'TCP' }, { value: 'udp', label: 'UDP' }]" />
        </div>
      </div>
      <Field v-slot="{ id, invalid }" label="From" optional hint="An address or a network. Empty: everyone. Never leave a database or a cache open to everyone." :error="errors.fields.value.from ?? problem.from"><Input :id="id" v-model="opening.from" class="font-mono" placeholder="203.0.113.10 or 10.0.0.0/8" autocomplete="off" :aria-invalid="invalid" /></Field>
    </template>
  </FormDialog>
  <FormDialog :open="blocking !== null" title="Block an address" action="Block address" danger :busy="isBusy('firewall/blocks')" :disabled="!blocking?.trim() || !!blockProblem" :errors="blockErrors" @update:open="blocking = null" @submit="block">
    <Field v-slot="{ id, invalid }" label="Address or network" hint="The server refuses to block the address this app calls it from." :error="blockErrors.fields.value.address ?? blockProblem"><Input :id="id" :model-value="blocking ?? ''" class="font-mono" placeholder="198.51.100.23 or 198.51.100.0/24" autocomplete="off" :aria-invalid="invalid" @update:model-value="blocking = String($event)" /></Field>
  </FormDialog>
</template>
