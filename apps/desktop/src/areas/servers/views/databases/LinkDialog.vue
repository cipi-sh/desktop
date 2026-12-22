<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../api";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";
import type { App } from "../apps/app";
import { keyOf, type Database } from "./dbs";

/** Says which app a database is of. A label: nothing else changes. */
const props = defineProps<{ database: Database | null }>();
const emit = defineEmits<{ close: [] }>();
const { run, isBusy } = useActions();
const errors = useFormErrors(["app"]);
const apps = useServerData<App[]>("apps", (api) => api.get("/apps"), { immediate: false });
const names = computed(() => (apps.data.value ?? []).map((app) => app.app).sort());
const linked = computed(() => (props.database?.link === "linked" ? (props.database.app ?? "") : ""));
const chosen = ref("");
watch(
  () => props.database,
  (database) => {
    if (!database) return;
    chosen.value = linked.value;
    errors.clear();
    if (!apps.data.value) void apps.refresh();
  },
  { immediate: true },
);
const key = computed(() => (props.database ? `dbs/${keyOf(props.database)}` : ""));

function save(app: string): void {
  const database = props.database;
  if (!database) return;
  const path = `/dbs/${segment(database.name)}/link`;
  const engine = database.engine || undefined;
  void run(key.value, (api) => (app ? api.post(path, { app, engine }) : api.delete(path, { query: { engine } })), {
    label: app ? "Link the database" : "Remove the link",
    done: app ? `${database.name} is shown with ${app}` : `${database.name} stands on its own`,
    refresh: ["dbs", "apps"],
    form: errors,
    after: () => emit("close"),
  });
}
</script>

<template>
  <FormDialog :open="!!database" :title="`Link ${database?.name} to an app`" action="Link" :busy="isBusy(key)" :disabled="!chosen || chosen === linked" :errors="errors" @update:open="!$event && emit('close')" @submit="save(chosen)">
    <Field v-slot="{ id }" label="App" :error="errors.fields.value.app" hint="It is then listed with that app. The database keeps its user and its password, and stays when the app is deleted.">
      <Select :id="id" v-model="chosen" class="w-full" :options="[{ value: '', label: names.length ? 'Choose an app' : 'No apps on this server' }, ...names.map((app) => ({ value: app, label: app }))]" />
    </Field>
    <template v-if="linked" #footer-start><Button variant="ghost" class="text-destructive hover:text-destructive" :disabled="isBusy(key)" @click="save('')">Remove the link</Button></template>
  </FormDialog>
</template>
