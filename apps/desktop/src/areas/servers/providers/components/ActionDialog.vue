<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import { useFormErrors } from "../../useServer";
import { askDefaults, askOptions, type Action, type Place } from "../api";
import { inputOf, problemsIn, startValues, type Values } from "../lib/form";
import { problemOf } from "../lib/problem";
import { showRefusal } from "../lib/showRefusal";
import { useChoices } from "../lib/useChoices";
import ProviderField from "./ProviderField.vue";

/**
 * The form of an action. It is mounted when it opens: its first values come
 * from the connector, which knows the row. `run` does it, and answers with
 * what went wrong, so the form stays with what was typed.
 */
const props = defineProps<{
  account: string;
  place: Place;
  action: Action;
  /** The row it is about, by name. */
  about: string;
  /** What to type first, when it cannot be undone. */
  typeName: string | null;
  run: (input: Record<string, unknown>) => Promise<string | null>;
}>();
const emit = defineEmits<{ close: [] }>();

const errors = useFormErrors();
const values = ref<Values | null>(null);
const busy = ref(false);
const typed = ref("");
const choices = useChoices((field) => askOptions(props.account, props.place, field.name));
/** "Edit" opens the form; what the button does is save it. */
const button = computed(() => (props.action.label === "Edit" ? "Save" : props.action.label));
const sure = computed(() => props.typeName === null || typed.value.trim() === props.typeName);

onMounted(async () => {
  choices.load(props.action.fields);
  try {
    values.value = startValues(props.action.fields, await askDefaults(props.account, props.place));
  } catch (e) {
    values.value = startValues(props.action.fields);
    errors.message.value = problemOf(e).message;
  }
});

function change(field: string, value: Values[string]): void {
  values.value = { ...values.value, [field]: value };
  if (!errors.fields.value[field]) return;
  const { [field]: _, ...others } = errors.fields.value;
  errors.fields.value = others;
}

async function submit(): Promise<void> {
  if (!values.value) return;
  errors.clear();
  errors.fields.value = problemsIn(props.action.fields, values.value);
  if (Object.keys(errors.fields.value).length) return showRefusal();
  busy.value = true;
  errors.message.value = await props.run(inputOf(props.action.fields, values.value));
  busy.value = false;
  if (errors.message.value === null) emit("close");
  else await showRefusal();
}
</script>

<template>
  <FormDialog
    open
    :title="about ? `${action.label}: ${about}` : action.label"
    :action="button"
    :busy="busy"
    :disabled="values === null || !sure"
    :danger="action.danger"
    :errors="errors"
    :width="action.fields.length > 3 ? 'lg' : 'md'"
    @update:open="emit('close')"
    @submit="submit"
  >
    <InfoBanner v-if="action.confirm" :variant="action.danger ? 'warning' : 'info'">{{ action.confirm }}</InfoBanner>
    <div v-if="values === null" class="grid h-24 place-items-center"><Spinner class="size-5" /></div>
    <template v-else>
      <ProviderField
        v-for="field in action.fields"
        :key="field.name"
        :field="field"
        :model-value="values[field.name] ?? ''"
        :choices="choices.of(field)"
        :error="errors.fields.value[field.name]"
        @update:model-value="change(field.name, $event)"
        @again="choices.again(field)"
      />
    </template>
    <Field v-if="typeName !== null" :label="`Type ${typeName} to confirm`">
      <template #default="{ id }"><Input :id="id" v-model="typed" class="font-mono" autocomplete="off" spellcheck="false" :placeholder="typeName" /></template>
    </Field>
  </FormDialog>
</template>
