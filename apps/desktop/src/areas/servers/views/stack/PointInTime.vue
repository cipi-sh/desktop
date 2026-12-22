<script setup lang="ts">
import { History, Power, Save } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../api";
import { ago, count, moment, size } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import DataTable from "../../ui/DataTable.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status from "../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";

interface Recoverable {
  name: string;
  app?: string | null;
  bases: number;
  bytes: number;
  last_base_at?: string | null;
  from: string | null;
}
interface Pitr {
  enabled: boolean;
  installed: boolean;
  days: number | null;
  since: string | null;
  binlog_format?: string | null;
  restart_needed?: boolean;
  binlogs?: { count: number; bytes: number };
  bases_bytes?: number;
  databases?: Recoverable[];
}

/** MariaDB and MySQL back as they were at a chosen second, into a new database. */
const pitr = useServerData("dbs/pitr", (api) => api.get<Pitr>("/dbs/pitr"));
const { run, isBusy } = useActions();
const errors = useFormErrors(["to", "ago", "as"]);
const busy = computed(() => isBusy("pitr"));

const picked = ref("");
const days = computed({ get: () => picked.value || String(pitr.data.value?.days ?? 7), set: (v) => (picked.value = v) });
const changed = computed(() => pitr.data.value?.enabled && days.value !== String(pitr.data.value.days));

const turnOn = (): void =>
  void run("pitr", (api) => api.post("/dbs/pitr", { days: Number(days.value) }), {
    label: pitr.data.value?.enabled ? `Keep ${count(Number(days.value), "day")}` : "Turn on point-in-time recovery",
    confirm: pitr.data.value?.enabled
      ? undefined
      : { title: "Turn on point-in-time recovery?", body: "The database server restarts once, for a few seconds, and a first copy of every database is taken.", action: "Turn on", calm: true, icon: Power },
    refresh: ["dbs/pitr"],
  });
const turnOff = (): void =>
  void run("pitr", (api) => api.delete("/dbs/pitr"), {
    label: "Turn off point-in-time recovery",
    confirm: { title: "Turn off point-in-time recovery?", body: "From the next restart of the database server nothing new is kept. What is kept now stays until it is too old.", action: "Turn off", icon: Power },
    refresh: ["dbs/pitr"],
  });
const takeBase = (): void => void run("pitr", (api) => api.post("/dbs/pitr/base"), { label: "Copy every database now", done: "Copied", refresh: ["dbs/pitr"] });

const recovering = ref<Recoverable | null>(null);
const mode = ref("ago");
const back = ref("15m");
const at = ref("");
const as = ref("");
const valid = computed(() => (mode.value === "ago" ? /^[1-9]\d*[smhd]$/.test(back.value.trim()) : at.value !== ""));

function open(db: Recoverable): void {
  errors.clear();
  mode.value = "ago";
  back.value = "15m";
  at.value = "";
  as.value = "";
  recovering.value = db;
}
function recover(): void {
  const db = recovering.value;
  if (!db) return;
  const body = { ...(mode.value === "ago" ? { ago: back.value.trim() } : { to: at.value.replace("T", " ") }), ...(as.value.trim() ? { as: as.value.trim() } : {}) };
  void run("pitr", (api) => api.post(`/dbs/${segment(db.name)}/pitr/recover`, body), {
    label: `Recover ${db.name}`,
    show: true,
    form: errors,
    refresh: ["dbs", "dbs/pitr"],
    accepted: () => (recovering.value = null),
  });
}
</script>

<template>
  <Remote v-slot="{ data }" :from="pitr" what="Point-in-time recovery" optional>
    <Section
      v-if="data.installed"
      title="Point-in-time recovery"
      description="A MariaDB or MySQL database as it was at any second of the last days, for instance just before a mistake. It takes a copy every night and keeps every change since."
      flush
    >
      <template #actions>
        <Select v-model="days" :disabled="busy" :options="[1, 3, 7, 14, 30].map((d) => ({ value: String(d), label: `Keep ${count(d, 'day')}` }))" aria-label="How long to keep changes" />
        <Button v-if="!data.enabled || changed" variant="outline" size="sm" :disabled="busy" @click="turnOn"><component :is="data.enabled ? Save : Power" /> {{ data.enabled ? "Save" : "Turn on" }}</Button>
        <template v-if="data.enabled && !changed">
          <Button variant="outline" size="sm" :disabled="busy" @click="takeBase">Copy now</Button>
          <Button variant="ghost" size="sm" :disabled="busy" @click="turnOff">Turn off</Button>
        </template>
      </template>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 text-[13px]">
        <Status :tone="data.enabled ? 'ok' : 'idle'">{{ data.enabled ? "On" : "Off" }}</Status>
        <template v-if="data.enabled">
          <span class="text-muted-foreground">Since {{ ago(data.since) }}</span>
          <span class="text-muted-foreground">Changes <span class="font-mono text-[12.5px]">{{ size(data.binlogs?.bytes ?? 0) }}</span></span>
          <span class="text-muted-foreground">Copies <span class="font-mono text-[12.5px]">{{ size(data.bases_bytes ?? 0) }}</span></span>
        </template>
        <span v-else class="text-muted-foreground">Turning it on uses a little more disk and restarts the database server once.</span>
      </div>
      <InfoBanner v-if="data.restart_needed" variant="warning" class="mx-5 mb-4">Restart the database server from Services for this change to take effect.</InfoBanner>
      <div v-if="data.enabled" class="border-t">
        <DataTable
          label="Databases that can be recovered"
          :rows="data.databases ?? []"
          :row-key="(d) => d.name"
          empty="No database is copied yet."
          :columns="[
            { key: 'name', label: 'Database', mono: true },
            { key: 'app', label: 'App', from: 'md' },
            { key: 'from', label: 'Any second since' },
            { key: 'bytes', label: 'Copies', align: 'right', from: 'lg' },
            { key: 'actions', label: '', align: 'right' },
          ]"
        >
          <template #app="{ row }"><AppLink v-if="row.app" :app="row.app" /><span v-else class="text-faint">None</span></template>
          <template #from="{ row }"><span :class="row.from ? '' : 'text-faint'">{{ row.from ? moment(row.from) : "No copy yet" }}</span></template>
          <template #bytes="{ row }"><span class="text-muted-foreground">{{ row.bases }} of <span class="font-mono text-[12.5px]">{{ size(row.bytes) }}</span></span></template>
          <template #actions="{ row }"><Button variant="ghost" size="sm" :disabled="busy || !row.from" @click="open(row)"><History /> Recover</Button></template>
        </DataTable>
      </div>
    </Section>
  </Remote>

  <FormDialog
    :open="recovering !== null"
    :title="`Recover ${recovering?.name ?? ''}`"
    action="Recover into a new database"
    :disabled="!valid"
    :busy="busy"
    :errors="errors"
    @update:open="recovering = null"
    @submit="recover"
  >
    <p class="text-[13px] leading-relaxed text-muted-foreground">It is rebuilt beside the one in use, which is not touched. Compare the two, then copy back what you need. Any second from {{ moment(recovering?.from) }} to now.</p>
    <SegmentedControl
      v-model="mode"
      variant="plain"
      size="md"
      aria-label="Which moment"
      :options="[
        { value: 'ago', label: 'Some time ago' },
        { value: 'to', label: 'At a date and time' },
      ]"
    />
    <Field v-if="mode === 'ago'" v-slot="{ id, invalid }" label="How long ago" hint="90s, 15m, 2h or 1d: just before the mistake." :error="errors.fields.value.ago">
      <Input :id="id" v-model="back" class="font-mono" :aria-invalid="invalid" />
    </Field>
    <Field v-else v-slot="{ id, invalid }" label="At" hint="In the server's time, which is UTC." :error="errors.fields.value.to">
      <Input :id="id" v-model="at" type="datetime-local" step="1" :aria-invalid="invalid" />
    </Field>
    <Field v-slot="{ id, invalid }" label="Name of the new database" optional :hint="`${recovering?.name}_ and the moment, when empty. Its password is shown when the recovery ends.`" :error="errors.fields.value.as">
      <Input :id="id" v-model="as" class="font-mono" :placeholder="`${recovering?.name}_recovered`" :aria-invalid="invalid" />
    </Field>
  </FormDialog>
</template>
