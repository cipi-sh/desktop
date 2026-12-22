<script setup lang="ts">
import { computed, ref } from "vue";

import Input from "@/components/ui/Input.vue";

import { answerOf, segment } from "../../../api";
import { BACKUP_RULES, DESTINATION_RULES, freeName, isStorageBox, type Backups, type Destination } from "../../../lib/backups";
import { isPort } from "../../../lib/rules";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import { useActions, useFormErrors } from "../../../useServer";
import SendProfiles from "./SendProfiles.vue";

const props = defineProps<{ backups: Backups; destination: Destination | null }>();
const emit = defineEmits<{ close: []; added: [Destination, string] }>();
const { run, isBusy } = useActions();
const errors = useFormErrors(["name", "host", "port", "user", "path"]);
const taken = computed(() => (props.backups.destinations ?? []).map((d) => d.name));
const d = props.destination;
const f = ref({ name: d?.name ?? freeName("sftp", taken.value), host: d?.host ?? "", port: String(d?.port ?? 22), user: d?.user ?? "", path: d?.path ?? "", newKey: false, profiles: [] as string[] });
/** A Storage Box listens on 23, and is named after its user. */
const hostLeft = (): void => {
  if (!isStorageBox({ host: f.value.host.trim() })) return;
  if (f.value.port === "22") f.value.port = "23";
  f.value.user ||= f.value.host.trim().split(".")[0] ?? "";
};
const say = (v: string, rule: (v: string) => string | null): string | undefined => (v.trim() ? (rule(v.trim()) ?? undefined) : undefined);
const problems = computed(() => ({
  name: d ? undefined : (say(f.value.name, BACKUP_RULES.name) ?? (taken.value.includes(f.value.name) ? "There is a destination with this name already" : undefined)),
  host: say(f.value.host, DESTINATION_RULES.host),
  port: isPort(f.value.port) ? undefined : "1 to 65535",
  user: say(f.value.user, DESTINATION_RULES.user),
  path: say(f.value.path, DESTINATION_RULES.path),
}));
const ready = computed(() => Object.values(problems.value).every((p) => !p) && !!f.value.name && !!f.value.host.trim() && !!f.value.user.trim());
const save = (): void => {
  const v = f.value;
  const body = { host: v.host.trim(), port: Number(v.port), user: v.user.trim(), path: v.path.trim().replace(/\/+$/, "") };
  void run("backups/destinations", (api) => (d ? api.put(`/backups/destinations/${segment(d.name)}`, { ...body, ...(v.newKey ? { new_key: true } : {}) }) : api.post("/backups/destinations", { name: v.name, type: "sftp", ...body, ...(v.profiles.length ? { profiles: v.profiles } : {}) })), {
    label: d ? `Save ${v.name}` : `Add ${v.name}`,
    done: d ? `${v.name} saved` : `${v.name} added. It has to accept the key first`,
    form: errors,
    refresh: ["backups"],
    accepted: (reply) => {
      const key = answerOf<{ public_key?: string }>(reply).public_key;
      emit("close");
      if (key && (!d || v.newKey)) emit("added", { ...body, name: v.name, type: "sftp", profiles: v.profiles }, key);
    },
  });
};
</script>

<template>
  <FormDialog open :title="d ? `Edit ${d.name}` : 'Add an SFTP server'" :action="d ? 'Save server' : 'Add server'" width="lg" :busy="isBusy('backups/destinations')" :disabled="!ready" :errors="errors" @update:open="$emit('close')" @submit="save">
    <p class="text-[13px] leading-relaxed text-muted-foreground">Another server with a user for backups, a NAS, a Hetzner Storage Box. Cipi signs in with a key it makes for it, never with a password.</p>
    <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
      <Field v-slot="{ id, invalid }" label="Host" :error="errors.fields.value.host ?? problems.host"><Input :id="id" v-model="f.host" class="font-mono" placeholder="u1234.your-storagebox.de" autocomplete="off" spellcheck="false" :aria-invalid="invalid" @blur="hostLeft" /></Field>
      <Field v-slot="{ id, invalid }" label="Port" :error="errors.fields.value.port ?? problems.port"><Input :id="id" v-model="f.port" type="number" class="font-mono" :aria-invalid="invalid" /></Field>
    </div>
    <div class="grid gap-4 sm:grid-cols-2">
      <Field v-slot="{ id, invalid }" label="User" :error="errors.fields.value.user ?? problems.user"><Input :id="id" v-model="f.user" class="font-mono" placeholder="backup" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="Folder" optional hint="Empty: the home of the user." :error="errors.fields.value.path ?? problems.path"><Input :id="id" v-model="f.path" class="font-mono" placeholder="cipi" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-if="!d" v-slot="{ id, invalid }" label="Name" hint="How profiles call it." :error="errors.fields.value.name ?? problems.name"><Input :id="id" v-model="f.name" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
    </div>
    <Check v-if="d" v-model="f.newKey" label="Make a new key" hint="The old one stops working: the other side has to accept the new one." />
    <SendProfiles v-else v-model="f.profiles" :profiles="backups.profiles ?? []" />
  </FormDialog>
</template>
