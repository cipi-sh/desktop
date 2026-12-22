<script setup lang="ts">
import { computed, reactive, watch } from "vue";

import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import Check from "../../../../ui/Check.vue";
import Field from "../../../../ui/Field.vue";
import { daysProblem, MONTHS, type Kept } from "./read";

/** How long the counts are kept, and how much of a visitor. The same fields turn it on and change it. */
const props = defineProps<{ kept: Kept }>();
const emit = defineEmits<{ change: [{ retention: number; ip_days: number; returning_days: number; anonymize: boolean; changed: boolean; valid: boolean }] }>();

const start = (): { retention: string; ip: string; returning: string; anonymize: boolean } => ({
  retention: String(props.kept.retention_months),
  ip: String(props.kept.ip_days),
  returning: String(props.kept.returning_days),
  anonymize: props.kept.anonymize,
});
const form = reactive(start());
watch(() => JSON.stringify(props.kept), () => Object.assign(form, start()));

const months = computed(() => (MONTHS.some((m) => m.value === form.retention) ? MONTHS : [...MONTHS, { value: form.retention, label: `${form.retention} months` }]));
const ipProblem = computed(() => daysProblem(form.ip, 0));
const returningProblem = computed(() => daysProblem(form.returning, 1));
watch(
  form,
  () =>
    emit("change", {
      retention: Number(form.retention),
      ip_days: Number(form.ip),
      returning_days: Number(form.returning),
      anonymize: form.anonymize,
      changed: JSON.stringify(form) !== JSON.stringify(start()),
      valid: !ipProblem.value && !returningProblem.value,
    }),
  { immediate: true, deep: true },
);
</script>

<template>
  <div class="space-y-4">
    <div class="grid gap-4 md:grid-cols-3">
      <Field v-slot="{ id }" label="Keep the counts for" hint="Older days are deleted every night.">
        <Select :id="id" v-model="form.retention" :options="months" class="h-9 w-full" />
      </Field>
      <Field v-slot="{ id }" label="Keep addresses for (days)" :error="ipProblem" hint="After that only countries and counts remain. 0 keeps none.">
        <Input :id="id" v-model="form.ip" inputmode="numeric" />
      </Field>
      <Field v-slot="{ id }" label="Returning within (days)" :error="returningProblem" hint="Seen again later than this, a visitor counts as new.">
        <Input :id="id" v-model="form.returning" inputmode="numeric" />
      </Field>
    </div>
    <Check v-model="form.anonymize" label="Cut addresses to their network">
      <span class="font-mono">93.44.120.17</span> is kept as <span class="font-mono">93.44.120.0/24</span>, so nobody can be told apart from their neighbours. Visitors are still counted.
    </Check>
  </div>
</template>
