<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";

import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import { answerOf, segment, type Reply } from "../../api";
import { CHANNEL_TYPES, channelEvents, channelProblem, channelType, channelValues, isStored, PRIORITIES, URGENT, type Channel } from "../../lib/channels";
import Check from "../../ui/Check.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import { useActions, useFormErrors } from "../../useServer";

/** Adds a channel, or edits one: a secret left empty stays as it is. */
const props = defineProps<{ channel: Channel | null; channels: readonly Channel[]; categories: readonly { id: string; label: string; triggers?: number }[] }>();
const emit = defineEmits<{ close: []; tested: [id: string, outcome: { ok?: boolean; message?: string } | undefined] }>();

const { run, isBusy } = useActions();
const errors = useFormErrors(["id", "events", ...new Set(CHANNEL_TYPES.flatMap((t) => t.fields.map((f) => f.name)))]);
const taken = (type: string): boolean => type === "smtp" && props.channels.some((c) => c.type === "smtp");

const type = ref(props.channel?.type ?? "slack");
const kind = computed(() => channelType(type.value));
const id = ref(props.channel?.id ?? "");
const values = ref<Record<string, string>>({});
const tls = ref(props.channel?.tls !== false);
const enabled = ref(props.channel?.enabled !== false);
const sendTest = ref(!props.channel);
const unsign = ref(false);
const tried = ref(false);

/** A free name for a new channel: `ops`, or the type. */
function suggested(): string {
  const used = new Set(props.channels.map((c) => c.id));
  for (const name of ["ops", type.value]) if (!used.has(name)) return name;
  let n = 2;
  while (used.has(`${type.value}-${n}`)) n += 1;
  return `${type.value}-${n}`;
}
watch(
  type,
  () => {
    values.value = channelValues(type.value, props.channel);
    if (!props.channel) id.value = suggested();
    tried.value = false;
    errors.clear();
  },
  { immediate: true },
);

const known = computed(() => [{ id: URGENT, label: "Urgent", triggers: undefined, hint: "Failures and security" }, ...props.categories.map((c) => ({ ...c, hint: undefined }))]);
const before = channelEvents(props.channel);
const only = ref(before ? "some" : "all");
const picked = reactive(new Set<string>(before ?? []));
/** Single triggers chosen on the server, which this form keeps as they are. */
const extra = (before ?? []).filter((e) => e !== URGENT && !props.categories.some((c) => c.id === e));

const problems = computed(() => {
  const found: Record<string, string> = {};
  for (const field of kind.value?.fields ?? []) {
    const problem = channelProblem(type.value, field, values.value[field.name] ?? "", isStored(props.channel, field));
    if (problem) found[field.name] = problem;
  }
  if (!props.channel && type.value !== "smtp") {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id.value)) found.id = "Lowercase letters, digits and dashes, up to 32";
    else if (id.value === "smtp" || props.channels.some((c) => c.id === id.value)) found.id = "Another channel has this name";
  }
  if (only.value === "some" && !picked.size) found.events = "Choose at least one kind, or everything";
  return found;
});
const problem = (name: string): string | undefined => errors.fields.value[name] ?? (tried.value ? problems.value[name] : undefined);

function payload(): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const now = channelValues(type.value, props.channel);
  for (const field of kind.value?.fields ?? []) {
    const value = (values.value[field.name] ?? "").trim();
    if (!value || (props.channel && field.type !== "password" && value === now[field.name])) continue;
    body[field.name] = field.name === "port" ? Number(value) : value;
  }
  if (type.value === "smtp" && (!props.channel || tls.value !== (props.channel.tls !== false))) body.tls = tls.value;
  if (type.value === "webhook" && unsign.value) {
    delete body.secret;
    body.clear_secret = true;
  }
  if (!props.channel || enabled.value !== (props.channel.enabled !== false)) body.enabled = enabled.value;
  const events = only.value === "all" ? null : [...picked].sort();
  if (props.categories.length && JSON.stringify(events) !== JSON.stringify(before ? [...before].sort() : null)) body.events = events;
  if (sendTest.value) body.test = true;
  return body;
}

function save(): void {
  tried.value = true;
  if (Object.keys(problems.value).length) return;
  const body = payload();
  if (props.channel && !Object.keys(body).length) return emit("close");
  const name = props.channel?.id ?? (type.value === "smtp" ? "smtp" : id.value);
  void run(
    "channel/form",
    (api) => (props.channel ? api.put(`/notifications/channels/${segment(name)}`, body) : api.post("/notifications/channels", { type: type.value, ...(type.value === "smtp" ? {} : { id: name }), ...body })),
    {
      label: props.channel ? `Save ${name}` : `Add ${name}`,
      done: `${name} saved`,
      form: errors,
      refresh: ["notifications"],
      accepted: (reply: Reply) => {
        emit("tested", name, answerOf<{ test?: { ok?: boolean; message?: string } }>(reply).test);
        emit("close");
      },
    },
  );
}
</script>

<template>
  <FormDialog open width="lg" :title="channel ? `Edit ${channel.id}` : 'Add a channel'" :action="channel ? 'Save' : 'Add channel'" :busy="isBusy('channel/form')" :errors="errors" @update:open="emit('close')" @submit="save">
    <Field v-if="!channel" v-slot="{ id: control }" label="Send through" :hint="kind?.about">
      <Select :id="control" v-model="type" class="h-9 w-full text-[13px]" :options="CHANNEL_TYPES.filter((t) => !taken(t.type)).map((t) => ({ value: t.type, label: t.label }))" />
    </Field>
    <div class="grid gap-4 sm:grid-cols-2">
      <template v-for="field in kind?.fields ?? []" :key="`${type}-${field.name}`">
        <Field
          v-slot="{ id: control, invalid }"
          :class="field.name === 'url' || field.name === 'token' ? 'sm:col-span-2' : ''"
          :label="field.label"
          :hint="field.hint"
          :optional="field.optional"
          :error="problem(field.name)"
        >
          <Select v-if="field.type === 'select'" :id="control" v-model="values[field.name] as string" class="h-9 w-full text-[13px]" :options="PRIORITIES.map((p) => ({ value: p, label: p }))" />
          <Input
            v-else
            :id="control"
            v-model="values[field.name]"
            :type="field.type ?? 'text'"
            :placeholder="isStored(channel, field) ? 'Stored: type to replace it' : field.placeholder"
            :autocomplete="field.type === 'password' ? 'new-password' : 'off'"
            spellcheck="false"
            :aria-invalid="invalid"
          />
        </Field>
      </template>
      <Field v-if="!channel && type !== 'smtp'" v-slot="{ id: control, invalid }" class="sm:col-span-2" label="Name on the server" hint="What the server's own commands call it." :error="problem('id')">
        <Input :id="control" v-model="id" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" />
      </Field>
    </div>
    <div v-if="categories.length">
      <p class="mb-1.5 text-[13px] font-medium">Receives</p>
      <SegmentedControl
        v-model="only"
        variant="plain"
        size="md"
        aria-label="What it receives"
        :options="[
          { value: 'all', label: 'Everything' },
          { value: 'some', label: 'Only some events' },
        ]"
      />
      <div v-if="only === 'some'" class="mt-3 grid gap-2.5 border p-3.5 sm:grid-cols-2">
        <Check v-for="k in known" :key="k.id" :model-value="picked.has(k.id)" :label="k.label" :hint="k.hint" @update:model-value="$event ? picked.add(k.id) : picked.delete(k.id)" />
        <p v-if="extra.length" class="text-xs text-muted-foreground sm:col-span-2">Also, chosen on the server and kept: <span class="font-mono">{{ extra.join(", ") }}</span></p>
      </div>
      <p v-if="problem('events')" class="mt-1.5 text-xs text-destructive" role="alert">{{ problem("events") }}</p>
      <p v-else class="mt-1.5 text-xs text-muted-foreground">Only events that are on in the list below the channels are sent.</p>
    </div>
    <div class="grid gap-2.5 sm:grid-cols-2">
      <Check v-if="type === 'smtp'" v-model="tls" label="Encrypted (STARTTLS or TLS)" />
      <Check v-if="type === 'webhook' && channel?.secret_set" v-model="unsign" label="Stop signing and delete the secret" />
      <Check v-model="enabled" label="On" />
      <Check v-model="sendTest" label="Send a test when saved" />
    </div>
  </FormDialog>
</template>
