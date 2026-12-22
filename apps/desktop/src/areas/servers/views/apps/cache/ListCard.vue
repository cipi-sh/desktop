<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import Field from "../../../ui/Field.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors, type Actions } from "../../../useServer";

/** A list of the app's own, one per line: checked while one types, sent whole. */
const props = defineProps<{
  label: string;
  hint: string;
  placeholder: string;
  items: readonly string[];
  parse: (text: string) => string[];
  problem: (items: string[]) => string | null;
  /** Marks it as busy, and names it for the toast. */
  name: string;
  call: (items: string[]) => Parameters<Actions["run"]>[1];
  refresh?: string[];
}>();
const emit = defineEmits<{ saved: [unknown] }>();

const { run, isBusy } = useActions();
const errors = useFormErrors();
const text = ref("");
watch(
  () => props.items.join("\n"),
  (now, before) => {
    if (before === undefined || props.parse(text.value).join("\n") === before) text.value = now;
  },
  { immediate: true },
);
const list = computed(() => props.parse(text.value));
const wrong = computed(() => props.problem(list.value));
const changed = computed(() => list.value.join("\n") !== props.items.join("\n"));

async function save(): Promise<void> {
  if (wrong.value || !changed.value) return;
  await run(props.name, props.call(list.value), { label: `Save ${props.label.toLowerCase()}`, done: `${props.label} saved`, form: errors, refresh: props.refresh, after: (reply) => emit("saved", reply.data) });
}
</script>

<template>
  <form class="flex flex-col" @submit.prevent="save">
    <Field v-slot="{ id }" :label="label" :hint="hint" :error="wrong || errors.message.value">
      <TextArea :id="id" v-model="text" mono :rows="4" :placeholder="placeholder" />
    </Field>
    <div class="mt-3 flex gap-2">
      <Button type="submit" variant="outline" size="sm" :disabled="!changed || !!wrong || isBusy(name)"><Spinner v-if="isBusy(name)" class="size-3.5" />Save</Button>
      <Button v-if="changed" variant="ghost" size="sm" @click="text = items.join('\n')">Discard</Button>
    </div>
  </form>
</template>
