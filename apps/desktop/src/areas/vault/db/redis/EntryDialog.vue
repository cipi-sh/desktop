<script setup lang="ts">
import { computed, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";

import type { Cell, KeyEdit, KeyEntry, NewValue } from "../api";
import { inputOf, shown } from "../grid";
import StreamFields from "./StreamFields.vue";

/** A new entry of a key, or a change to one. */
const props = defineProps<{
  kind: string;
  name: string;
  /** Null for a new one. */
  entry: KeyEntry | null;
  value: Cell;
  save: (edit: KeyEdit, what: string) => Promise<string | null | undefined>;
}>();
const emit = defineEmits<{ close: [] }>();

const form = reactive({
  field: props.kind === "hash" && props.entry ? shown(props.entry.id) : "",
  value: props.value === null ? "" : shown(props.value),
  score: props.entry?.score ?? "0",
  front: false,
  fields: [["", ""]] as [string, string][],
});
const busy = ref(false);
const error = ref<string | null>(null);

const next = computed<NewValue | null>(() => {
  if (props.kind === "hash") return form.field ? { kind: "hash", field: form.field, value: form.value } : null;
  if (props.kind === "list") return { kind: "list", value: form.value, front: form.front };
  if (props.kind === "set") return form.value ? { kind: "set", member: form.value } : null;
  if (props.kind === "zset") return form.value && !Number.isNaN(Number(form.score)) && form.score.trim() ? { kind: "zset", member: form.value, score: form.score.trim() } : null;
  const fields = form.fields.filter(([f]) => f);
  return fields.length ? { kind: "stream", fields } : null;
});

async function submit(): Promise<void> {
  if (!next.value || busy.value) return;
  busy.value = true;
  error.value = null;
  const { entry } = props;
  const before = entry ? inputOf(props.value) : undefined;
  const edit: KeyEdit = entry
    ? { type: "replace", id: entry.id, ...(before !== undefined && props.kind === "list" ? { before } : {}), value: next.value }
    : { type: "put", value: next.value };
  const problem = await props.save(edit, `${entry ? "An entry" : "A new entry"} of ${props.name} is saved.`);
  busy.value = false;
  if (problem) error.value = problem;
  else if (problem === null) emit("close");
}
const LABEL = "mb-1.5 block text-[13px] font-medium";
const AREA = "block w-full resize-y border border-input bg-card px-2.5 py-2 font-mono text-[12.5px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-ring";
</script>

<template>
  <DialogFrame :open="true" :title="entry ? 'Change the entry' : 'New entry'" :locked="busy" @update:open="emit('close')">
    <form id="entry-form" class="space-y-4" @submit.prevent="submit">
      <div v-if="kind === 'hash'">
        <label :class="LABEL" for="entry-field">Field</label>
        <Input id="entry-field" v-model="form.field" :autofocus="!entry" class="font-mono text-[13px]" spellcheck="false" autocomplete="off" />
      </div>
      <div v-if="kind === 'zset'">
        <label :class="LABEL" for="entry-score">Score</label>
        <Input id="entry-score" v-model="form.score" class="w-[180px] font-mono text-[13px]" inputmode="decimal" autocomplete="off" />
      </div>
      <SegmentedControl
        v-if="kind === 'list' && !entry"
        :model-value="form.front ? 'front' : 'back'"
        :options="[{ value: 'back', label: 'At the end' }, { value: 'front', label: 'At the start' }]"
        variant="plain"
        size="md"
        aria-label="Where"
        @update:model-value="form.front = $event === 'front'"
      />
      <StreamFields v-if="kind === 'stream'" v-model="form.fields" />
      <div v-else>
        <label :class="LABEL" for="entry-value">{{ kind === "set" || kind === "zset" ? "Member" : "Value" }}</label>
        <textarea id="entry-value" v-model="form.value" rows="8" :class="AREA" spellcheck="false" @keydown.enter.meta.prevent="submit" @keydown.enter.ctrl.prevent="submit" />
      </div>
      <p v-if="error" role="alert" class="selectable border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="outline" :disabled="busy" @click="emit('close')">Cancel</Button>
      <Button type="submit" form="entry-form" :disabled="!next || busy"><Spinner v-if="busy" class="!size-3.5 text-current" /> {{ entry ? "Save the entry" : "Add the entry" }}</Button>
    </template>
  </DialogFrame>
</template>
