<script setup lang="ts">
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import Check from "../../../../ui/Check.vue";
import Field from "../../../../ui/Field.vue";
import { DAYS, DEPTHS, NOTIFY, SCHEDULES, sentence, SEVERITIES, timeProblem, type Settings } from "./read";

/** When it scans, how deep, and whom it tells. */
const props = defineProps<{ modelValue: Settings }>();
const emit = defineEmits<{ "update:modelValue": [Settings] }>();
const set = (patch: Partial<Settings>): void => emit("update:modelValue", { ...props.modelValue, ...patch });
const FROM = [...SEVERITIES].reverse().map((value) => ({ value, label: value === "critical" ? "Critical only" : `${sentence(value)} and up` }));
</script>

<template>
  <div class="space-y-4">
    <div class="grid gap-4 md:grid-cols-2">
      <Field v-slot="{ id }" label="Depth"><Select :id="id" :model-value="modelValue.profile" :options="DEPTHS" class="h-9 w-full text-[13px]" @update:model-value="set({ profile: $event })" /></Field>
      <Field v-slot="{ id }" label="How often"><Select :id="id" :model-value="modelValue.schedule" :options="SCHEDULES" class="h-9 w-full text-[13px]" @update:model-value="set({ schedule: $event })" /></Field>
      <Field v-if="modelValue.schedule === 'weekly'" v-slot="{ id }" label="Day"><Select :id="id" :model-value="modelValue.day" :options="DAYS" class="h-9 w-full text-[13px]" @update:model-value="set({ day: $event })" /></Field>
      <Field v-if="modelValue.schedule !== 'off'" v-slot="{ id, invalid }" label="At" hint="The server's time." :error="timeProblem(modelValue.at)">
        <Input :id="id" type="time" :model-value="modelValue.at" :aria-invalid="invalid" @update:model-value="set({ at: $event.slice(0, 5) })" />
      </Field>
      <Field v-slot="{ id }" label="Tell me" hint="Through the server's notification channels."><Select :id="id" :model-value="modelValue.notify" :options="NOTIFY" class="h-9 w-full text-[13px]" @update:model-value="set({ notify: $event })" /></Field>
      <Field v-if="modelValue.notify !== 'off'" v-slot="{ id }" label="About issues that are"><Select :id="id" :model-value="modelValue.min_severity" :options="FROM" class="h-9 w-full text-[13px]" @update:model-value="set({ min_severity: $event })" /></Field>
    </div>
    <Check :model-value="modelValue.errors === 'on'" label="Read the app's own errors too" hint="Each kind of exception in its logs becomes an issue, with how often it happens." @update:model-value="set({ errors: $event ? 'on' : 'off' })" />
  </div>
</template>
