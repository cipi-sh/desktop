<script setup lang="ts">
import { computed, ref } from "vue";

import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../../api";
import { BACKUP_RULES, EVERY, formOf, formProblem, profileBody, typeOf, type Backups, type Profile, type Scope } from "../../../lib/backups";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import TagInput from "../../../ui/TagInput.vue";
import { useActions, useFormErrors } from "../../../useServer";

const props = defineProps<{ backups: Backups; profile: Profile | null }>();
const emit = defineEmits<{ close: [] }>();
const { run, isBusy } = useActions();
const errors = useFormErrors(["name"]);
const destinations = computed(() => props.backups.destinations ?? []);
const f = ref(formOf(props.profile, destinations.value));
/** Only a Cipi with a storage of its own says which buckets a profile keeps. */
const knowsBuckets = computed(() => (props.backups.profiles ?? []).some((p) => p.buckets !== undefined));
const taken = computed(() => (props.profile ? [] : (props.backups.profiles ?? []).map((p) => p.name)));
const problem = computed(() => formProblem(f.value, taken.value));
const files = computed(() => f.value.scope === "all" || f.value.scope === "files");
const dbs = computed(() => f.value.scope === "all" || f.value.scope === "db");
const out = ref(!!(f.value.excludePaths.length || f.value.excludeDatabases.length || f.value.excludeTables.length));
const SCOPES = computed((): { value: Scope; label: string }[] => [
  { value: "all", label: "Files and databases" },
  { value: "files", label: "Files only" },
  { value: "db", label: "Databases only" },
  ...(knowsBuckets.value ? [{ value: "storage" as const, label: "Buckets only" }] : []),
]);
const SAYS: Record<Scope, string> = {
  all: "Everything it takes to restore an app.",
  files: "The shared folder of Laravel apps, the whole site of the others.",
  db: "Light enough to run often.",
  storage: "The buckets of the storage of this server.",
};
const toggle = (name: string, on: boolean): void => {
  f.value.destinations = on ? [...f.value.destinations, name] : f.value.destinations.filter((d) => d !== name);
};
const save = (): void => {
  const body = profileBody(f.value, props.profile);
  void run("backups/profiles", (api) => (props.profile ? api.put(`/backups/profiles/${segment(props.profile.name)}`, body) : api.post("/backups/profiles", body)), {
    label: props.profile ? `Save ${f.value.name}` : `Create ${f.value.name}`,
    done: props.profile ? `${f.value.name} saved` : `${f.value.name} created. It runs on its schedule, or now if you start it`,
    form: errors,
    refresh: ["backups"],
    accepted: () => emit("close"),
  });
};
</script>

<template>
  <FormDialog open :title="profile ? `Edit ${profile.name}` : 'New backup profile'" :action="profile ? 'Save profile' : 'Create profile'" width="xl" :busy="isBusy('backups/profiles')" :disabled="!!problem" :errors="errors" @update:open="$emit('close')" @submit="save">
    <Field v-if="!profile" v-slot="{ id, invalid }" label="Name" :error="errors.fields.value.name ?? (f.name ? BACKUP_RULES.name(f.name) : undefined)"><Input :id="id" v-model="f.name" class="font-mono" placeholder="nightly" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
    <div>
      <p class="mb-1.5 text-[13px] font-medium">Takes</p>
      <SegmentedControl v-model="f.scope" variant="plain" size="md" aria-label="Takes" :options="SCOPES" />
      <p class="mt-1.5 text-xs text-muted-foreground">{{ SAYS[f.scope] }}</p>
    </div>
    <div class="grid gap-4 sm:grid-cols-2">
      <Field v-if="files" v-slot="{ id }" label="Apps" hint="Names or patterns. * is every app, also those made later."><TagInput :id="id" v-model="f.apps" label="Apps" placeholder="shop, api-*" :check="BACKUP_RULES.glob" /></Field>
      <Field v-if="dbs" v-slot="{ id }" label="Databases" hint="Names or patterns, such as tenant_*. * is every one."><TagInput :id="id" v-model="f.databases" label="Databases" placeholder="shop, tenant_*" :check="BACKUP_RULES.glob" /></Field>
      <Field v-if="knowsBuckets && (f.scope === 'all' || f.scope === 'storage')" v-slot="{ id }" label="Buckets" :optional="f.scope === 'all'" hint="None until you name them: a bucket can be larger than all the rest."><TagInput :id="id" v-model="f.buckets" label="Buckets" placeholder="media, docs-*" :check="BACKUP_RULES.bucket" /></Field>
    </div>
    <template v-if="f.scope !== 'storage'">
      <button type="button" class="text-[13px] text-brand underline-offset-4 hover:underline" :aria-expanded="out" @click="out = !out">{{ out ? "Hide what to leave out" : "Leave something out" }}</button>
      <div v-if="out" class="grid gap-4 sm:grid-cols-2">
        <Field v-if="files" v-slot="{ id }" label="Folders and files" hint="Inside the app. Put shop: in front for one app only."><TagInput :id="id" v-model="f.excludePaths" label="Folders and files to leave out" placeholder="storage/app/uploads, *.mp4" :check="BACKUP_RULES.path" /></Field>
        <Field v-if="dbs" v-slot="{ id }" label="Databases to leave out"><TagInput :id="id" v-model="f.excludeDatabases" label="Databases to leave out" placeholder="tmp_*" :check="BACKUP_RULES.glob" /></Field>
        <Field v-if="dbs" v-slot="{ id }" label="Tables to leave out" hint="database.table, with * for any."><TagInput :id="id" v-model="f.excludeTables" label="Tables to leave out" placeholder="*.jobs, *.telescope_*" :check="BACKUP_RULES.glob" /></Field>
      </div>
    </template>
    <div class="grid gap-4 border-t pt-4 sm:grid-cols-2">
      <Field v-slot="{ id }" label="When"><Select :id="id" v-model="f.every" class="h-9 w-full" aria-label="When" :options="[...EVERY.map((e) => ({ value: e.value, label: e.label })), { value: 'cron', label: 'On a schedule of my own' }]" /></Field>
      <Field v-if="f.every === 'cron'" v-slot="{ id, invalid }" label="Cron expression" hint="Minute, hour, day, month, weekday, in the time of the server." :error="BACKUP_RULES.cron(f.cron) ?? undefined"><Input :id="id" v-model="f.cron" class="font-mono" autocomplete="off" :aria-invalid="invalid" /></Field>
    </div>
    <div>
      <p class="mb-2 text-[13px] font-medium">Goes to</p>
      <div class="grid gap-2.5 sm:grid-cols-2">
        <Check v-for="d in destinations" :key="d.name" :model-value="f.destinations.includes(d.name)" :label="d.name" :hint="d.type === 'local' ? 'This server. Lost with it if it is the only one.' : typeOf(d)" @update:model-value="toggle(d.name, $event)" />
      </div>
    </div>
    <div>
      <p class="mb-2 text-[13px] font-medium">Is kept for</p>
      <div class="grid grid-cols-3 gap-4">
        <Field v-slot="{ id }" label="Last runs"><Input :id="id" v-model="f.keep" type="number" min="0" class="font-mono" /></Field>
        <Field v-slot="{ id }" label="Days"><Input :id="id" v-model="f.days" type="number" min="0" class="font-mono" /></Field>
        <Field v-slot="{ id }" label="Weeks"><Input :id="id" v-model="f.weeks" type="number" min="0" class="font-mono" /></Field>
      </div>
      <p class="mt-1.5 text-xs text-muted-foreground">0 turns a rule off. A run is kept while any rule still wants it.</p>
    </div>
    <Check v-model="f.encrypt" label="Encrypt the archives" hint="With AES-256, before they leave the server. Without the key nobody can read them: keep a copy of it off the server, from Destinations." />
    <p v-if="problem && f.name" class="text-[13px] text-muted-foreground">{{ problem }}.</p>
  </FormDialog>
</template>
