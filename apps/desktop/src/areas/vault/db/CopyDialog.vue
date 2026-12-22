<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import { useVault } from "../useVault";
import { dbDatabases, type DatabaseEntry } from "./api";
import { ask } from "./ask";
import CheckRow from "./CheckRow.vue";
import type { WorkspaceDialog } from "./dialogs";
import { environmentLabel, family } from "./engines";
import { useJobs } from "./jobs";
import { useLocalDatabases } from "./local";
import TablePicker from "./TablePicker.vue";
import type { Workspace } from "./workspace";

/** Tables from this database into another one, on any connection of the same
 *  family: production into a local copy, most often. */
const props = defineProps<{ ws: Workspace; dialog: Extract<WorkspaceDialog, { type: "copy" }> }>();
const emit = defineEmits<{ close: [] }>();
const jobs = useJobs();
const { items, projects } = useVault();
const { services } = useLocalDatabases();

const form = reactive({ to: "", database: "", structure: true, data: true, drop: true, tables: [...props.dialog.tables] });

interface Target {
  value: string;
  label: string;
  name: string;
  production: boolean;
}
const targets = computed<Target[]>(() => {
  const mine = family(props.ws.opened!.engine);
  const local = services.value
    .filter((s) => family(s.engine) === mine)
    .map((s) => ({ value: s.id, label: `${s.label} on this computer`, name: s.label, production: false }));
  const saved = items.value
    .filter((i) => i.kind === "database" && i.engine && family(i.engine) === mine)
    .map((i) => {
      const project = projects.value.find((p) => p.id === i.project_id)?.name;
      const where = i.environment === "none" ? "" : ` (${environmentLabel(i.environment).toLowerCase()})`;
      return { value: i.id, label: `${project ? `${project} / ` : ""}${i.name}${where}`, name: i.name, production: i.environment === "production" };
    });
  return [...local, ...saved];
});
const target = computed(() => targets.value.find((t) => t.value === form.to) ?? null);

const databases = ref<DatabaseEntry[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);
watch(
  () => form.to,
  async (to) => {
    databases.value = [];
    error.value = null;
    form.database = "";
    if (!to) return;
    loading.value = true;
    try {
      const list = (await dbDatabases(to, false)).filter((d) => !d.system);
      if (form.to !== to) return;
      databases.value = list;
      form.database = list.find((d) => d.name === props.dialog.database && to !== props.ws.id)?.name ?? "";
    } catch (e) {
      if (form.to === to) error.value = (e as IpcError).message;
    } finally {
      if (form.to === to) loading.value = false;
    }
  },
);
const itself = computed(() => form.to === props.ws.id && form.database === props.dialog.database);

async function start(): Promise<void> {
  const { tables, structure, data, drop } = form;
  const production = target.value!.production;
  if (production || (drop && structure)) {
    const yes = await ask({
      title: production ? `Copy into ${target.value!.name}, in production?` : `Copy into ${form.database} on ${target.value!.name}?`,
      body: drop && structure ? `Tables of the same name in ${form.database} are dropped first, with their rows.` : `The rows are added to those of ${form.database}.`,
      confirmLabel: "Copy it",
      tone: "danger",
      ...(production ? { typeName: target.value!.name } : {}),
    });
    if (!yes) return;
  }
  if (await jobs.start(props.ws.id, props.dialog.database, { type: "copy", options: { tables, structure, data, drop }, to: form.to, to_database: form.database })) emit("close");
}
const LABEL = "mb-1.5 block text-[13px] font-medium";
</script>

<template>
  <DialogFrame :open="true" :title="`Copy ${dialog.database} to another database`" @update:open="emit('close')">
    <div class="space-y-5">
      <TablePicker v-model="form.tables" :ws="ws" :database="dialog.database" />
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label :class="LABEL" for="copy-to">To the connection</label>
          <Select id="copy-to" v-model="form.to" :options="[{ value: '', label: 'Choose a connection' }, ...targets.map((t) => ({ value: t.value, label: t.label }))]" class="h-9 w-full" />
        </div>
        <div>
          <label :class="LABEL" for="copy-database">Into the database</label>
          <Select
            id="copy-database"
            v-model="form.database"
            :disabled="!databases.length"
            :options="[{ value: '', label: loading ? 'Reading the list' : 'Choose a database' }, ...databases.map((d) => ({ value: d.name, label: d.name }))]"
            class="h-9 w-full font-mono text-[13px]"
          />
        </div>
      </div>
      <InfoBanner v-if="error" variant="destructive">{{ error }}</InfoBanner>
      <InfoBanner v-else-if="itself" variant="warning">This is the database itself. Choose another one.</InfoBanner>
      <div class="space-y-2.5">
        <CheckRow v-model="form.structure" label="The tables themselves" />
        <CheckRow v-model="form.data" label="Their rows" />
        <CheckRow v-model="form.drop" :disabled="!form.structure" label="Drop tables of the same name first" hint="Without it, a table that is already there stops the copy." />
      </div>
    </div>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button :disabled="!form.to || !form.database || itself || loading || (!form.structure && !form.data)" @click="start"><Spinner v-if="loading" class="!size-3.5 text-current" /> Copy</Button>
    </template>
  </DialogFrame>
</template>
