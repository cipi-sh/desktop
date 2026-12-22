<script setup lang="ts">
import { LifeBuoy, LogIn, LogOut, Trash2 } from "lucide-vue-next";
import { computed } from "vue";

import Input from "@/components/ui/Input.vue";

import { backendState, lastCheck, NO_SPARE, parseBackends, without, type Backend, type Balancer, type Config } from "../../../lib/balancer";
import { backendProblem } from "../../../lib/rules";
import DataTable from "../../../ui/DataTable.vue";
import ListEditor from "../../../ui/ListEditor.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions } from "../../../useServer";

const props = defineProps<{ modelValue: Config; live: Balancer; busy: boolean; base: string; cache: string }>();
const emit = defineEmits<{ "update:modelValue": [Config] }>();
const { run } = useActions();

const rows = computed(() => props.modelValue.backends.map((b, index) => ({ ...b, index, now: props.live.backends.find((x) => b.id !== undefined && x.id === b.id) })));
type Row = (typeof rows.value)[number];
const set = (index: number, patch: Partial<Backend>): void => emit("update:modelValue", { ...props.modelValue, backends: props.modelValue.backends.map((b, i) => (i === index ? { ...b, ...patch } : b)) });
const noSpare = computed(() => NO_SPARE.includes(props.modelValue.method));

function add(typed: string[]): void {
  const port = props.live.mode === "http" ? 80 : (props.modelValue.backends[0]?.port ?? 80);
  const fresh = parseBackends(typed, port).filter((n) => !props.modelValue.backends.some((b) => b.address === n.address && b.port === n.port));
  if (fresh.length) emit("update:modelValue", { ...props.modelValue, backends: [...props.modelValue.backends, ...fresh] });
}
function drain(row: Row): void {
  const out = !row.drain;
  const name = `${row.address}:${row.port}`;
  void run(props.cache, (api) => api.post(`${props.base}/backends/${row.id}/${out ? "drain" : "undrain"}`), {
    label: out ? `Drain ${name}` : `Put ${name} back`,
    confirm: out ? { title: `Drain ${name}?`, body: "It gets no new request, and the ones it has can end. Then update or restart it without anyone noticing.", action: "Drain", calm: true, icon: LogOut } : undefined,
    done: out ? `${name} gets no new request` : `${name} serves again`,
    refresh: [props.cache, "balancers"],
  });
}
const summary = computed(() => {
  const h = props.live.health;
  return h ? `Checked every ${h.interval} seconds${h.path ? ` at ${h.path}` : ""}. One that fails is left out until it passes again.` : "Not checked: nginx leaves alone for a while a server that fails requests.";
});
</script>

<template>
  <Section title="Servers" :description="summary" :count="rows.length" flush>
    <DataTable
      label="Servers behind the balancer"
      :rows="rows"
      :row-key="(r) => r.id ?? `${r.address}:${r.port}`"
      :columns="[
        { key: 'address', label: 'Server' },
        { key: 'state', label: 'State' },
        { key: 'check', label: 'Last check', from: 'md' },
        { key: 'weight', label: 'Weight', align: 'right', class: 'w-28' },
        { key: 'actions', label: '', align: 'right', class: 'w-14' },
      ]"
    >
      <template #address="{ row }">
        <span class="font-mono text-[12.5px]">{{ row.address }}:{{ row.port }}</span>
        <span v-if="row.label || row.backup || (row.id !== undefined && modelValue.canary?.backend === row.id)" class="block text-xs text-muted-foreground">
          {{ [row.label, row.backup && "spare", row.id !== undefined && modelValue.canary?.backend === row.id && `canary, ${modelValue.canary?.percent}%`].filter(Boolean).join(", ") }}
        </span>
      </template>
      <template #state="{ row }"><Status :tone="backendState(row.now).tone">{{ backendState(row.now).word }}</Status></template>
      <template #check="{ row }"><span class="text-muted-foreground">{{ lastCheck(row.now) }}</span></template>
      <template #weight="{ row }"><Input :model-value="String(row.weight)" type="number" min="1" max="100" class="ml-auto h-8 w-20 text-right font-mono text-[12.5px]" :aria-label="`Weight of ${row.address}`" @change="set(row.index, { weight: Math.max(1, Math.min(100, Number(($event.target as HTMLInputElement).value) || 1)) })" /></template>
      <template #actions="{ row }">
        <RowMenu
          :name="`${row.address}:${row.port}`"
          :busy="busy"
          :actions="[
            !!row.now && { label: row.drain ? 'Put back' : 'Drain', icon: row.drain ? LogIn : LogOut, run: () => drain(row) },
            { label: row.backup ? 'Use all the time' : 'Keep as a spare', icon: LifeBuoy, blocked: !row.backup && noSpare ? 'Not with this way of sharing' : null, run: () => set(row.index, { backup: !row.backup }) },
            { label: 'Remove', icon: Trash2, danger: true, blocked: rows.length < 2 ? 'A balancer needs one server' : null, run: () => emit('update:modelValue', without(modelValue, row.index)) },
          ]"
        />
      </template>
    </DataTable>
    <div class="border-t p-5"><ListEditor :model-value="[]" label="Add servers" :placeholder="live.mode === 'http' ? '10.0.0.14  10.0.0.15:8080' : '10.0.1.23:3306'" :check="backendProblem" @update:model-value="add" /></div>
  </Section>
</template>
