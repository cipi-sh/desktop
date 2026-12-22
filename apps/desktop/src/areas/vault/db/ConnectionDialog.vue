<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import { vaultItem, vaultSaveItem, type DatabaseData, type ItemDraft } from "../api";
import { useSaveKey } from "../useSaveKey";
import { useVault } from "../useVault";
import { dbTestDraft, type Report } from "./api";
import DatabaseForm from "./DatabaseForm.vue";
import { emptyDatabase, ENGINES } from "./engines";
import TestReport from "./TestReport.vue";

/** A new connection, or a change to one. It can be tried before it is saved. */
const props = defineProps<{
  /** Null for a new one. */
  itemId: string | null;
  projectId?: string | null;
}>();
const emit = defineEmits<{ close: []; saved: [id: string, open: boolean] }>();
const { items, projects } = useVault();
const router = useRouter();

const draft = ref<ItemDraft | null>(null);
const data = computed(() => draft.value?.data as DatabaseData);
const form = ref<HTMLFormElement | null>(null);
let loaded = "";
const changed = computed(() => JSON.stringify(draft.value) !== loaded);
const loadError = ref<string | null>(null);
const error = ref<string | null>(null);
const saving = ref<"save" | "open" | null>(null);

async function load(): Promise<void> {
  loadError.value = null;
  if (!props.itemId) {
    draft.value = { id: null, project_id: props.projectId ?? null, folder: "", name: "", favorite: false, tags: [], notes: "", data: emptyDatabase() };
    return;
  }
  try {
    const { id, project_id, folder, name, favorite, tags, notes, data: found } = await vaultItem(props.itemId);
    draft.value = { id, project_id, folder, name, favorite, tags, notes, data: found };
    loaded = JSON.stringify(draft.value);
  } catch (e) {
    loadError.value = (e as IpcError).message;
  }
}
onMounted(async () => {
  await load();
  await nextTick();
  if (!props.itemId) form.value?.querySelector("input")?.focus();
});

const project = computed({ get: () => draft.value?.project_id ?? "", set: (id: string) => (draft.value!.project_id = id || null) });
const projectOptions = computed(() => [{ value: "", label: "No project" }, ...projects.value.map((p) => ({ value: p.id, label: p.name }))]);

const complete = computed(() => {
  const d = data.value;
  if (!d) return false;
  return d.engine === "sqlite" ? d.path.trim() !== "" : d.host.trim() !== "";
});
/** The name it gets when none is typed. Behind a server the host is mostly
 *  127.0.0.1, so that server names it. */
const usual = computed(() => {
  const d = data.value;
  if (!d) return "";
  if (d.engine === "sqlite") return d.path.split(/[\\/]/).pop() || "SQLite";
  const server = items.value.find((i) => i.id === d.ssh_id)?.name ?? d.host;
  return `${(d.engine !== "redis" && d.database) || ENGINES[d.engine].label} on ${server}`;
});

const report = ref<Report | null>(null);
const testing = ref(false);
let run = 0;
/** A result is about the form as it was: a change makes it old. */
watch(
  () => JSON.stringify(data.value ? { ...data.value, environment: null, read_only: null } : null),
  () => {
    run += 1;
    report.value = null;
    testing.value = false;
  },
);
async function test(): Promise<void> {
  run += 1;
  const mine = run;
  testing.value = true;
  report.value = null;
  error.value = null;
  try {
    const found = await dbTestDraft(data.value);
    if (mine === run) report.value = found;
  } catch (e) {
    if (mine === run) error.value = (e as IpcError).message;
  } finally {
    if (mine === run) testing.value = false;
  }
}

async function save(open: boolean): Promise<boolean> {
  if (!draft.value || !complete.value || saving.value) return false;
  saving.value = open ? "open" : "save";
  error.value = null;
  try {
    const id = await vaultSaveItem({ ...draft.value, name: draft.value.name.trim() || usual.value });
    emit("saved", id, open);
    emit("close");
    return true;
  } catch (e) {
    error.value = (e as IpcError).message;
    return false;
  } finally {
    saving.value = null;
  }
}
/** The SSH server has its own page, so what was typed is saved on the way out. */
async function goToSsh(path: string): Promise<void> {
  if (changed.value && !(await save(false))) return;
  emit("close");
  await router.push(path);
}
const saveHint = useSaveKey(() => save(false));
const LABEL = "mb-1.5 block text-[13px] font-medium";
</script>

<template>
  <DialogFrame :open="true" :title="itemId ? 'Edit the connection' : 'New database connection'" :locked="saving !== null" @update:open="emit('close')">
    <AsyncState :loading="!draft && !loadError" :error="loadError" @retry="load">
      <form v-if="draft" id="connection-form" ref="form" class="space-y-5" @submit.prevent="save(!itemId)">
        <DatabaseForm v-model="draft.data as DatabaseData" @name="draft.name ||= $event" />
        <div class="grid grid-cols-2 gap-3 border-t pt-5">
          <div>
            <label :class="LABEL" for="connection-name">Name</label>
            <Input id="connection-name" v-model="draft.name" :placeholder="complete ? usual : 'Shop, production'" autocomplete="off" />
          </div>
          <div>
            <label :class="LABEL" for="connection-project">Project</label>
            <Select id="connection-project" v-model="project" :options="projectOptions" class="h-9 w-full" />
          </div>
        </div>
        <TestReport v-if="testing || report" :report="report" :busy="testing" :sqlite="data.engine === 'sqlite'" :ssh-id="data.ssh_id" :unsaved="changed" @go-to-ssh="goToSsh" />
        <p v-if="error" role="alert" class="selectable border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{{ error }}</p>
      </form>
    </AsyncState>
    <template #footer-start>
      <Button variant="outline" class="text-foreground" :disabled="!complete || testing" @click="test"><Spinner v-if="testing" class="!size-3.5" /> Test connection</Button>
    </template>
    <template #footer>
      <Button v-if="!itemId" variant="outline" :title="saveHint" :disabled="!complete || saving !== null" @click="save(false)">Save</Button>
      <Button type="submit" form="connection-form" :title="itemId ? saveHint : undefined" :disabled="!complete || saving !== null">
        <Spinner v-if="saving" class="!size-3.5 text-current" /> {{ itemId ? "Save the connection" : "Save and open" }}
      </Button>
    </template>
  </DialogFrame>
</template>
