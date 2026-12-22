<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import { useRouter } from "vue-router";

import Input from "@/components/ui/Input.vue";

import { segment } from "../../../api";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../../useServer";
import { appType, type App } from "../app";
import { branchProblem, domainProblem, ENVIRONMENTS, environmentProblem, nameProblem } from "../rules";
import { copyOf } from "./form";

/** Makes a copy of an app beside it, to try things on. */
const props = defineProps<{ open: boolean; app: App }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const { id, server } = useServer();
const router = useRouter();
const { run, isBusy } = useActions();
const apps = useServerData<App[]>("apps", (api) => api.get("/apps"), { immediate: false });
const errors = useFormErrors(["domain", "name", "env", "branch"]);
const form = reactive({ domain: "", name: "", env: "staging", branch: "", withDb: true });
const takesBranch = computed(() => appType(props.app) !== "custom");

/** Fills in what a person has not typed over. */
let suggested = { name: "", domain: "" };
function suggest(): void {
  const next = copyOf(props.app, apps.data.value ?? [props.app]);
  if (form.name === suggested.name && form.domain === suggested.domain) Object.assign(form, next);
  suggested = next;
}
watch(
  () => props.open,
  (open) => {
    if (!open) return;
    errors.clear();
    suggest();
    void apps.refresh().then(suggest);
  },
  { immediate: true },
);

const wrong = computed<Record<string, string | null>>(() => {
  const owners: Record<string, string> = {};
  for (const app of apps.data.value ?? [props.app]) for (const domain of [app.domain, ...(app.aliases ?? [])]) if (domain) owners[domain.toLowerCase()] = app.app;
  return {
    domain: domainProblem(form.domain, owners),
    name: nameProblem(form.name.trim(), (apps.data.value ?? []).map((app) => app.app)),
    env: environmentProblem(form.env),
    branch: takesBranch.value ? branchProblem(form.branch) : null,
  };
});
const ready = computed(() => Object.values(wrong.value).every((problem) => !problem));
const error = (field: string): string | null => wrong.value[field] ?? errors.fields.value[field] ?? null;

async function submit(): Promise<void> {
  if (!ready.value) return;
  const name = form.name.trim();
  const body: Record<string, unknown> = { domain: form.domain.trim().toLowerCase(), name, env: form.env.trim(), with_db: form.withDb };
  if (takesBranch.value && form.branch.trim()) body.branch = form.branch.trim();
  await run(`clone/${props.app.app}`, (api) => api.post(`/apps/${segment(props.app.app)}/clone`, body), {
    label: `Copy ${props.app.app} to ${name}`,
    done: `${name} is ready`,
    refresh: ["apps", "dbs"],
    show: true,
    form: errors,
    accepted: () => emit("update:open", false),
    after: () => {
      suggested = { name: "", domain: "" };
      Object.assign(form, { ...suggested, env: "staging", branch: "", withDb: true });
      const here = router.currentRoute.value;
      if (here.params.server === id && here.params.app === props.app.app) void router.push(`/servers/${id}/apps/${segment(name)}`);
    },
  });
}
</script>

<template>
  <FormDialog :open="open" :title="`Copy ${app.app}`" action="Make the copy" :busy="isBusy(`clone/${app.app}`)" :disabled="!ready" :errors="errors" @update:open="emit('update:open', $event)" @submit="submit">
    <p class="text-[13px] leading-relaxed text-muted-foreground">A second app on {{ server?.name }} with the same code and settings. {{ app.app }} keeps running, and nothing in the copy touches it.</p>
    <Field v-slot="{ id: field }" label="Domain" :error="error('domain')" :hint="server?.ip ? `Point its DNS at ${server.ip}.` : undefined">
      <Input :id="field" v-model="form.domain" class="font-mono text-[13px]" autofocus />
    </Field>
    <div class="grid grid-cols-2 gap-4">
      <Field v-slot="{ id: field }" label="Name" :error="error('name')">
        <Input :id="field" v-model="form.name" class="font-mono text-[13px]" maxlength="32" />
      </Field>
      <Field v-slot="{ id: field }" label="Environment" :error="error('env')">
        <Input :id="field" v-model="form.env" class="font-mono text-[13px]" list="clone-environments" maxlength="32" />
        <datalist id="clone-environments"><option v-for="env in ENVIRONMENTS" :key="env" :value="env" /></datalist>
      </Field>
    </div>
    <Field v-if="takesBranch" v-slot="{ id: field }" label="Branch" optional :error="error('branch')" :hint="`Empty to stay on ${app.branch || 'the same one'}.`">
      <Input :id="field" v-model="form.branch" class="font-mono text-[13px]" :placeholder="app.branch || 'main'" />
    </Field>
    <Check v-model="form.withDb" label="Copy the data too" :hint="form.withDb ? 'Real names, addresses and orders come along. Turn it off to start from an empty database.' : 'The copy starts with an empty database.'" />
  </FormDialog>
</template>
