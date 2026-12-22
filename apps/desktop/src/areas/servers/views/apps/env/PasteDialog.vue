<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { count } from "../../../lib/format";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import TextArea from "../../../ui/TextArea.vue";
import { changesOf, duplicates, parse, put } from "./text";

/** A block of lines from a README or another .env, merged into the file. */
const open = defineModel<boolean>("open", { required: true });
const text = defineModel<string>({ required: true });

const block = ref("");
watch(open, (now) => now && (block.value = ""));
const parsed = computed(() => parse(block.value));
const merged = computed(() => parsed.value.entries.reduce((file, { key, value }) => put(file, key, value), text.value));
const says = computed(() => {
  if (!parsed.value.entries.length) return "Names that are in the file get the new value, others are added at the end. Nothing is removed.";
  const { list } = changesOf(text.value, merged.value);
  const added = list.filter(({ kind }) => kind === "added").length;
  const same = new Set(parsed.value.entries.map(({ key }) => key)).size - list.length;
  const parts = [added ? `${added} new` : "", list.length - added ? `${list.length - added} changed` : "", same ? `${same} the same` : ""].filter(Boolean);
  return `${count(parsed.value.entries.length, "variable")}: ${parts.join(", ")}.`;
});
const problem = computed(() => {
  const [first] = parsed.value.problems;
  if (first) return `Line ${first.line} ${first.text}`;
  const twice = duplicates(parsed.value.entries);
  return twice.length ? `${twice.join(", ")}: there twice, the last one counts.` : null;
});
function submit(): void {
  text.value = merged.value;
  open.value = false;
}
</script>

<template>
  <FormDialog v-model:open="open" title="Paste variables" action="Add to the list" width="lg" :disabled="parsed.entries.length === 0 || parsed.problems.length > 0" @submit="submit">
    <Field v-slot="{ id }" label="One per line" :hint="says" :error="problem">
      <TextArea :id="id" v-model="block" mono autofocus :rows="10" placeholder="MAIL_MAILER=smtp&#10;MAIL_HOST=smtp.example.com" />
    </Field>
    <template #footer-start>You see all of it again before it is saved.</template>
  </FormDialog>
</template>
