<script setup lang="ts">
import { computed, ref } from "vue";

import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../../api";
import { BACKUP_RULES, DESTINATION_RULES, freeName, providerOf, S3_PROVIDERS, type Backups, type Destination } from "../../../lib/backups";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import { useActions, useFormErrors } from "../../../useServer";
import SendProfiles from "./SendProfiles.vue";

const props = defineProps<{ backups: Backups; destination: Destination | null }>();
const emit = defineEmits<{ close: [] }>();
const { run, isBusy } = useActions();
const errors = useFormErrors(["name", "bucket", "key", "secret", "region", "endpoint"]);
const taken = computed(() => (props.backups.destinations ?? []).map((d) => d.name));
const d = props.destination;
const f = ref({ name: d?.name ?? freeName("s3", taken.value), provider: d ? providerOf(d.endpoint) : "aws", bucket: d?.bucket ?? "", region: d?.region ?? "eu-central-1", endpoint: d?.endpoint ?? "", key: "", secret: "", profiles: [] as string[] });
const provider = computed(() => S3_PROVIDERS.find((p) => p.value === f.value.provider));
const choose = (value: string): void => {
  const next = S3_PROVIDERS.find((p) => p.value === value);
  f.value = { ...f.value, provider: value, endpoint: next?.endpoint ?? "", region: next?.region ?? "" };
};
const say = (v: string, rule: (v: string) => string | null): string | undefined => (v.trim() ? (rule(v.trim()) ?? undefined) : undefined);
const problems = computed(() => ({
  name: d ? undefined : (say(f.value.name, BACKUP_RULES.name) ?? (taken.value.includes(f.value.name) ? "There is a destination with this name already" : undefined)),
  bucket: say(f.value.bucket, DESTINATION_RULES.bucket),
  region: say(f.value.region, DESTINATION_RULES.region),
  endpoint: say(f.value.endpoint, DESTINATION_RULES.endpoint),
  key: say(f.value.key, DESTINATION_RULES.credential),
  secret: say(f.value.secret, DESTINATION_RULES.credential),
}));
const ready = computed(() => Object.values(problems.value).every((p) => !p) && !!f.value.name && !!f.value.bucket.trim() && (!!d || (!!f.value.key.trim() && !!f.value.secret.trim())) && (f.value.provider === "aws" || !!f.value.endpoint.trim()));
const save = (): void => {
  const v = f.value;
  const body = {
    bucket: v.bucket.trim(),
    ...(v.region.trim() ? { region: v.region.trim() } : {}),
    ...(v.endpoint.trim() ? { endpoint: v.endpoint.trim() } : d?.endpoint ? { endpoint: "none" } : {}),
    ...(v.key.trim() ? { key: v.key.trim() } : {}),
    ...(v.secret.trim() ? { secret: v.secret.trim() } : {}),
  };
  void run("backups/destinations", (api) => (d ? api.put(`/backups/destinations/${segment(d.name)}`, body, { timeout: 120 }) : api.post("/backups/destinations", { name: v.name, type: "s3", ...body, ...(v.profiles.length ? { profiles: v.profiles } : {}) }, { timeout: 120 })), {
    label: d ? `Save ${v.name}` : `Add ${v.name}`,
    done: d ? `${v.name} saved` : `${v.name} added. The server reached the bucket`,
    form: errors,
    refresh: ["backups"],
    accepted: () => emit("close"),
  });
};
</script>

<template>
  <FormDialog open :title="d ? `Edit ${d.name}` : 'Add a bucket'" :action="d ? 'Save bucket' : 'Add bucket'" width="lg" :busy="isBusy('backups/destinations')" :disabled="!ready" :errors="errors" @update:open="$emit('close')" @submit="save">
    <div class="grid gap-4 sm:grid-cols-2">
      <Field v-slot="{ id }" label="Service" :hint="provider?.hint"><Select :id="id" :model-value="f.provider" class="h-9 w-full" aria-label="Service" :options="S3_PROVIDERS.map((p) => ({ value: p.value, label: p.label }))" @update:model-value="choose" /></Field>
      <Field v-if="!d" v-slot="{ id, invalid }" label="Name" hint="How profiles call it." :error="errors.fields.value.name ?? problems.name"><Input :id="id" v-model="f.name" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
    </div>
    <Field v-if="f.provider !== 'aws'" v-slot="{ id, invalid }" label="Endpoint" :error="errors.fields.value.endpoint ?? problems.endpoint"><Input :id="id" v-model="f.endpoint" class="font-mono" placeholder="https://s3.example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
    <div class="grid gap-4 sm:grid-cols-2">
      <Field v-slot="{ id, invalid }" label="Bucket" :error="errors.fields.value.bucket ?? problems.bucket"><Input :id="id" v-model="f.bucket" class="font-mono" placeholder="example-backups" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="Region" :error="errors.fields.value.region ?? problems.region"><Input :id="id" v-model="f.region" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="Access key ID" :hint="d ? 'Empty: it stays as it is.' : undefined" :error="errors.fields.value.key ?? problems.key"><Input :id="id" v-model="f.key" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="Secret access key" :hint="d ? 'Empty: it stays as it is.' : undefined" :error="errors.fields.value.secret ?? problems.secret"><Input :id="id" v-model="f.secret" type="password" class="font-mono" autocomplete="new-password" spellcheck="false" :aria-invalid="invalid" /></Field>
    </div>
    <SendProfiles v-if="!d" v-model="f.profiles" :profiles="backups.profiles ?? []" />
    <p class="text-xs leading-relaxed text-muted-foreground">{{ isBusy("backups/destinations") ? "The server is reaching the bucket." : "The server reaches the bucket before it saves anything, so a wrong key changes nothing. Use a key that can touch this bucket only. This app does not keep it." }}</p>
  </FormDialog>
</template>
