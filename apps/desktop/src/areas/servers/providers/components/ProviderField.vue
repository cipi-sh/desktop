<script setup lang="ts">
import { computed } from "vue";

import Combobox from "@/components/ui/Combobox.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import Check from "../../ui/Check.vue";
import Field from "../../ui/Field.vue";
import TagInput from "../../ui/TagInput.vue";
import TextArea from "../../ui/TextArea.vue";
import type { Field as ProviderField } from "../api";
import type { Value } from "../lib/form";
import type { Choices } from "../lib/useChoices";
import ManyChoices from "./ManyChoices.vue";
import ServerNameInput from "./ServerNameInput.vue";

/**
 * One field as its connector describes it. When a provider does not give the
 * choices of a list, the value can be typed instead: it may be known.
 */
const props = defineProps<{
  field: ProviderField;
  modelValue: Value;
  choices: Choices;
  error?: string;
  /** A secret that is stored: empty keeps it. */
  stored?: boolean;
  /** The stored secret is to go. */
  forgotten?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [Value]; again: []; forget: [boolean] }>();

/** From here on one searches rather than reads. */
const LONG = 14;

const text = computed(() => (typeof props.modelValue === "string" ? props.modelValue : ""));
const many = computed(() => (Array.isArray(props.modelValue) ? props.modelValue : []));
const failed = computed(() => props.choices.problem !== null);
const choosing = computed(() => (props.field.type === "select" || props.field.type === "multiselect") && !failed.value);

const options = computed(() => {
  const given = [...props.choices.options];
  if (text.value && !given.some((o) => o.value === text.value)) given.unshift({ value: text.value, label: text.value });
  if (given.some((o) => o.value === "")) return given;
  if (props.field.required && text.value) return given;
  return [{ value: "", label: props.field.required ? "Choose one" : "Not set" }, ...given];
});
const long = computed(() => options.value.length > LONG);

/** An empty value means something here, and nothing to the search box. */
const keyed = computed(() => options.value.map((o) => ({ value: `=${o.value}`, label: o.label })));

const hint = computed(() => {
  const said = [props.field.help ?? ""];
  if (props.stored && !props.forgotten) said.push("Leave it empty to keep the stored one.");
  if (props.forgotten) said.push("The stored one will be removed.");
  return said.filter(Boolean).join(" ") || undefined;
});
const placeholder = computed(() => {
  if (props.stored && !props.forgotten) return "Stored";
  return props.field.placeholder ?? undefined;
});
</script>

<template>
  <div v-if="field.type === 'checkbox'">
    <Check :model-value="modelValue === true" :label="field.label" :hint="field.help ?? undefined" @update:model-value="emit('update:modelValue', $event)" />
    <p v-if="error" class="mt-1.5 text-xs text-destructive" role="alert">{{ error }}</p>
  </div>

  <Field v-else :label="field.label" :hint="hint" :error="error" :optional="!field.required">
    <template v-if="stored && !field.required" #aside>
      <button type="button" class="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" @click="emit('forget', !forgotten)">
        {{ forgotten ? "Keep the stored one" : "Remove the stored one" }}
      </button>
    </template>
    <template #default="{ id, invalid, describedBy }">
      <Select v-if="choosing && choices.loading" :id="id" model-value="" disabled class="h-9 w-full" :options="[{ value: '', label: 'Asking the provider…' }]" />
      <ManyChoices v-else-if="choosing && field.type === 'multiselect'" :model-value="many" :options="choices.options" :label="field.label" @update:model-value="emit('update:modelValue', $event)" />
      <Combobox v-else-if="choosing && long" :model-value="`=${text}`" :options="keyed" :aria-label="field.label" search-placeholder="Find" empty-text="Nothing matches." @update:model-value="emit('update:modelValue', $event?.slice(1) ?? '')" />
      <Select v-else-if="choosing" :id="id" :model-value="text" class="h-9 w-full" :options="options" :aria-invalid="invalid" :aria-describedby="describedBy" @update:model-value="emit('update:modelValue', $event)" />
      <TagInput v-else-if="field.type === 'multiselect'" :id="id" :model-value="many" :label="field.label" placeholder="Type the values" @update:model-value="emit('update:modelValue', $event)" />
      <ServerNameInput v-else-if="field.type === 'suggest'" :id="id" :model-value="text" :options="choices.options" :placeholder="placeholder" @update:model-value="emit('update:modelValue', $event)" />
      <TextArea v-else-if="field.type === 'textarea'" :id="id" :model-value="text" mono :rows="field.secret ? 5 : 4" :placeholder="placeholder" :disabled="forgotten" :aria-invalid="invalid" :aria-describedby="describedBy" @update:model-value="emit('update:modelValue', $event)" />
      <Input
        v-else
        :id="id"
        :type="field.type === 'password' || field.secret ? 'password' : 'text'"
        :inputmode="field.type === 'number' ? 'numeric' : undefined"
        :model-value="text"
        :placeholder="placeholder"
        :disabled="forgotten"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        :aria-invalid="invalid"
        :aria-describedby="describedBy"
        @update:model-value="emit('update:modelValue', $event)"
      />
      <p v-if="failed && field.type !== 'suggest'" class="mt-1.5 text-xs leading-relaxed text-warning">
        The choices could not be read: {{ choices.problem }} Type the value, or
        <button type="button" class="font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" @click="emit('again')">ask again</button>.
      </p>
    </template>
  </Field>
</template>
