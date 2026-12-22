<script setup lang="ts">
import { BookOpen, ExternalLink } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import SecretsNote from "@/components/SecretsNote.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import { openInBrowser } from "@/ipc/client";

import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import { useFormErrors } from "../../useServer";
import { accountValues, type Account, type Connector } from "../api";
import { inputOf, isBlank, problemsIn, startValues, type Values } from "../lib/form";
import { problemOf } from "../lib/problem";
import { showRefusal } from "../lib/showRefusal";
import type { Choices } from "../lib/useChoices";
import { useProviders } from "../store";
import ProviderField from "./ProviderField.vue";

/**
 * Connects an account at a provider, or changes one. The provider is asked
 * with the credentials first, so a wrong token is found out here.
 */
const props = defineProps<{ open: boolean; connector: Connector; account: Account | null }>();
const emit = defineEmits<{ "update:open": [boolean]; saved: [Account] }>();

const { accounts, save } = useProviders();
const errors = useFormErrors();
const name = ref("");
const values = ref<Values>({});
const stored = ref<string[]>([]);
const forgotten = ref<string[]>([]);
const busy = ref(false);
/** The values of an account that is changed are being read. */
const reading = ref(false);

/** "Cloudflare", then "Cloudflare 2": two accounts of one provider need names
 *  that tell them apart. */
function freeName(): string {
  const taken = new Set(accounts.value.map((a) => a.name.toLowerCase()));
  for (let n = 1; ; n += 1) {
    const next = n === 1 ? props.connector.label : `${props.connector.label} ${n}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

async function start(): Promise<void> {
  errors.clear();
  stored.value = [];
  forgotten.value = [];
  name.value = props.account?.name ?? freeName();
  values.value = startValues(props.connector.fields);
  if (!props.account) return;
  reading.value = true;
  try {
    const known = await accountValues(props.account.id);
    values.value = startValues(props.connector.fields, known.values);
    stored.value = known.stored;
  } catch (e) {
    errors.message.value = problemOf(e).message;
  } finally {
    reading.value = false;
  }
}
watch(
  () => props.open,
  (open) => {
    if (open) void start();
  },
  { immediate: true },
);

const kept = computed(() => stored.value.filter((s) => !forgotten.value.includes(s)));
const choicesOf = (field: Connector["fields"][number]): Choices => ({ options: field.options ?? [], loading: false, problem: null });

function change(field: string, value: Values[string]): void {
  values.value = { ...values.value, [field]: value };
  if (!errors.fields.value[field]) return;
  const { [field]: _, ...others } = errors.fields.value;
  errors.fields.value = others;
}

function forget(field: string, yes: boolean): void {
  forgotten.value = yes ? [...forgotten.value, field] : forgotten.value.filter((f) => f !== field);
  if (yes) change(field, "");
}

async function submit(): Promise<void> {
  errors.clear();
  const found = problemsIn(props.connector.fields, values.value, kept.value);
  if (name.value.trim() === "") found[""] = "Give the account a name";
  errors.fields.value = found;
  if (Object.keys(found).length) return showRefusal();
  busy.value = true;
  try {
    const input = inputOf(props.connector.fields, values.value);
    for (const field of forgotten.value) if (isBlank(values.value[field])) input[field] = null;
    const account = await save({ id: props.account?.id ?? null, connector: props.connector.key, name: name.value.trim(), values: input });
    emit("update:open", false);
    emit("saved", account);
  } catch (e) {
    errors.message.value = problemOf(e).message;
  } finally {
    busy.value = false;
  }
  if (errors.message.value) await showRefusal();
}
</script>

<template>
  <FormDialog
    :open="open"
    :title="account ? `Edit ${account.name}` : `Connect ${connector.label}`"
    :action="busy ? `Asking ${connector.short}` : account ? 'Check and save' : 'Connect'"
    :busy="busy"
    :disabled="reading"
    :errors="errors"
    width="lg"
    @update:open="emit('update:open', $event)"
    @submit="submit"
  >
    <details v-if="connector.instructions.length" class="group border bg-background" :open="!account">
      <summary class="cursor-pointer px-4 py-2.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">Where to find what is asked</summary>
      <ol class="selectable list-decimal space-y-1.5 px-4 pb-3 pl-8 text-xs leading-relaxed text-muted-foreground">
        <li v-for="line in connector.instructions" :key="line" class="break-words pl-1">{{ line }}</li>
      </ol>
      <div class="flex flex-wrap gap-2 border-t px-4 py-2.5">
        <Button type="button" variant="outline" size="sm" @click="openInBrowser(connector.docs)"><ExternalLink /> {{ connector.short }} documentation</Button>
        <Button type="button" variant="ghost" size="sm" @click="openInBrowser(connector.guide)"><BookOpen /> Guide</Button>
      </div>
    </details>

    <Field label="Name" hint="Only for you, to tell accounts apart." :error="errors.fields.value['']">
      <template #default="{ id, invalid }"><Input :id="id" v-model="name" :aria-invalid="invalid" autocomplete="off" /></template>
    </Field>
    <ProviderField
      v-for="field in connector.fields"
      :key="field.name"
      :field="field"
      :model-value="values[field.name] ?? ''"
      :choices="choicesOf(field)"
      :error="errors.fields.value[field.name]"
      :stored="stored.includes(field.name)"
      :forgotten="forgotten.includes(field.name)"
      @update:model-value="change(field.name, $event)"
      @forget="forget(field.name, $event)"
    />
    <SecretsNote v-if="connector.fields.length" what="What you enter" />
    <template #footer-start>Checked with {{ connector.short }} before it is saved</template>
  </FormDialog>
</template>
