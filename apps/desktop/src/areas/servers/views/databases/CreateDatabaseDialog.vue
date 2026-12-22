<script setup lang="ts">
import { computed, reactive, watch } from "vue";

import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import Choices from "../../ui/Choices.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";
import { engineLabel, type App, type Engine } from "../apps/app";
import { nameProblem, type Database } from "./dbs";

const props = defineProps<{ open: boolean; engines: readonly Engine[]; standard: string; databases: readonly Database[]; links: boolean }>();
const emit = defineEmits<{ "update:open": [boolean] }>();
const { run, isBusy } = useActions();
const errors = useFormErrors(["name", "engine", "app"]);
const apps = useServerData<App[]>("apps", (api) => api.get("/apps"), { immediate: false });

const form = reactive({ name: "", engine: "", app: "" });
watch(
  () => props.open,
  (open) => {
    if (!open) return;
    Object.assign(form, { name: "", engine: props.standard || props.engines[0]?.engine || "", app: "" });
    errors.clear();
    if (props.links && !apps.data.value) void apps.refresh();
  },
  { immediate: true },
);
const wrong = computed(() => nameProblem(form.name.trim(), props.databases.filter((db) => (db.engine || "mariadb") === (form.engine || "mariadb")).map((db) => db.name)));
const names = computed(() => (apps.data.value ?? []).filter((app) => !app.preview).map((app) => app.app).sort());

async function create(): Promise<void> {
  const name = form.name.trim();
  if (!name || wrong.value) return;
  await run("dbs/new", (api) => api.post("/dbs", { name, engine: form.engine || undefined, app: form.app || undefined }), {
    label: `Create database ${name}`,
    done: `${name} is ready`,
    refresh: ["dbs", "apps"],
    form: errors,
    show: true,
    accepted: () => emit("update:open", false),
  });
}
</script>

<template>
  <FormDialog :open="open" title="New database" action="Create database" :busy="isBusy('dbs/new')" :disabled="!form.name.trim() || !!wrong" :errors="errors" @update:open="emit('update:open', $event)" @submit="create">
    <Field v-slot="{ id }" label="Name" :error="wrong || errors.fields.value.name" hint="Its user gets the same name. The password is shown once, when it is ready."><Input :id="id" v-model="form.name" class="font-mono text-[13px]" placeholder="analytics" autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
    <div v-if="engines.length > 1">
      <p class="mb-1.5 text-[13px] font-medium">Engine</p>
      <Choices v-model="form.engine" label="Engine" :options="engines.map((e) => ({ value: e.engine, label: engineLabel(e.engine, engines) || e.engine, hint: e.engine === standard ? 'The default of this server' : undefined }))" />
      <p v-if="errors.fields.value.engine" class="mt-1.5 text-xs text-destructive">{{ errors.fields.value.engine }}</p>
    </div>
    <Field v-if="links && names.length" v-slot="{ id }" label="App" optional :error="errors.fields.value.app" hint="Only a label, to find it with the app. The app's .env does not change.">
      <Select :id="id" v-model="form.app" class="w-full" :options="[{ value: '', label: 'None' }, ...names.map((app) => ({ value: app, label: app }))]" />
    </Field>
  </FormDialog>
</template>
