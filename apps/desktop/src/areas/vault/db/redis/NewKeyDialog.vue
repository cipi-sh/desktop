<script setup lang="ts">
import { computed, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";

import type { NewValue } from "../api";
import type { Workspace } from "../workspace";
import { changeKey, KEY_KINDS, parseLifetime } from "./store";
import StreamFields from "./StreamFields.vue";

/** A new key with its first value. */
const props = defineProps<{ ws: Workspace }>();
const emit = defineEmits<{ close: [] }>();

const form = reactive({ name: "", kind: "string", field: "", value: "", score: "0", ttl: "", fields: [["", ""]] as [string, string][] });
const busy = ref(false);
const error = ref<string | null>(null);

const value = computed<NewValue | null>(() => {
  switch (form.kind) {
    case "string":
      return { kind: "string", value: form.value };
    case "hash":
      return form.field ? { kind: "hash", field: form.field, value: form.value } : null;
    case "list":
      return { kind: "list", value: form.value, front: false };
    case "set":
      return form.value ? { kind: "set", member: form.value } : null;
    case "zset":
      return form.value && form.score.trim() && !Number.isNaN(Number(form.score)) ? { kind: "zset", member: form.value, score: form.score.trim() } : null;
    default: {
      const fields = form.fields.filter(([f]) => f);
      return fields.length ? { kind: "stream", fields } : null;
    }
  }
});
const ttl = computed(() => (form.ttl.trim() ? parseLifetime(form.ttl) : null));
const ttlProblem = computed(() => form.ttl.trim() !== "" && ttl.value === null);
const ready = computed(() => form.name.trim() !== "" && value.value !== null && !ttlProblem.value);

async function submit(): Promise<void> {
  if (!ready.value || busy.value) return;
  busy.value = true;
  error.value = null;
  const problem = await changeKey(props.ws, form.name.trim(), { type: "create", value: value.value!, ttl_ms: ttl.value }, `The key ${form.name.trim()} is created.`);
  busy.value = false;
  if (problem) error.value = problem;
  else if (problem === null) emit("close");
}
const LABEL = "mb-1.5 block text-[13px] font-medium";
</script>

<template>
  <DialogFrame :open="true" title="New key" :locked="busy" @update:open="emit('close')">
    <form id="new-key" class="space-y-4" @submit.prevent="submit">
      <div class="grid grid-cols-[minmax(0,1fr)_160px] gap-3">
        <div>
          <label :class="LABEL" for="key-name">Name</label>
          <Input id="key-name" v-model="form.name" autofocus class="font-mono text-[13px]" placeholder="cache:products:42" spellcheck="false" autocomplete="off" />
        </div>
        <div>
          <label :class="LABEL" for="key-ttl">Expires in <span class="font-normal text-faint">optional</span></label>
          <Input id="key-ttl" v-model="form.ttl" class="font-mono text-[13px]" placeholder="90, 15m, 2h, 7d" :aria-invalid="ttlProblem" autocomplete="off" />
        </div>
      </div>
      <div>
        <span :class="LABEL">Type</span>
        <SegmentedControl v-model="form.kind" :options="KEY_KINDS.map((k) => ({ value: k, label: k }))" variant="plain" size="md" aria-label="Type" />
      </div>
      <div v-if="form.kind === 'hash'">
        <label :class="LABEL" for="key-field">First field</label>
        <Input id="key-field" v-model="form.field" class="font-mono text-[13px]" spellcheck="false" autocomplete="off" />
      </div>
      <div v-if="form.kind === 'zset'">
        <label :class="LABEL" for="key-score">Score</label>
        <Input id="key-score" v-model="form.score" class="w-[180px] font-mono text-[13px]" inputmode="decimal" autocomplete="off" />
      </div>
      <div v-if="form.kind === 'stream'"><span :class="LABEL">First entry</span><StreamFields v-model="form.fields" /></div>
      <div v-else>
        <label :class="LABEL" for="key-value">{{ form.kind === "string" || form.kind === "hash" ? "Value" : form.kind === "list" ? "First entry" : "First member" }}</label>
        <textarea id="key-value" v-model="form.value" rows="5" class="block w-full resize-y border border-input bg-card px-2.5 py-2 font-mono text-[12.5px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-ring" spellcheck="false" />
      </div>
      <p v-if="error" role="alert" class="selectable border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="outline" :disabled="busy" @click="emit('close')">Cancel</Button>
      <Button type="submit" form="new-key" :disabled="!ready || busy"><Spinner v-if="busy" class="!size-3.5 text-current" /> Create the key</Button>
    </template>
  </DialogFrame>
</template>
