<script setup lang="ts">
import { computed } from "vue";

import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { METHODS, NO_SPARE, type Balancer, type Config, type Health } from "../../../lib/balancer";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import Section from "../../../ui/Section.vue";

/** How requests are shared, the canary, and the checks. */
const props = defineProps<{ modelValue: Config; mode: Balancer["mode"] }>();
const emit = defineEmits<{ "update:modelValue": [Config] }>();
const set = (patch: Partial<Config>): void => emit("update:modelValue", { ...props.modelValue, ...patch });
function setHealth(patch: Partial<Health>): void {
  if (props.modelValue.health) set({ health: { ...props.modelValue.health, ...patch } });
}

const spare = computed(() => props.modelValue.backends.some((b) => b.backup));
const methods = computed(() => METHODS[props.mode].filter((m) => !spare.value || !NO_SPARE.includes(m.value)));
const inUse = computed(() => props.modelValue.backends.filter((b) => b.id !== undefined && !b.backup));
const lastId = computed(() => inUse.value[inUse.value.length - 1]?.id ?? 0);
const whole = (e: Event, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(Number((e.target as HTMLInputElement).value)) || min));
</script>

<template>
  <div class="grid items-start gap-6 lg:grid-cols-2">
    <Section title="How requests are shared">
      <div class="space-y-4">
        <Field v-slot="{ id }" label="Each request goes" :hint="spare ? 'With a spare server, not every way is possible.' : undefined"><Select :id="id" :model-value="modelValue.method" class="h-9 w-full text-[13px]" :options="methods" @update:model-value="set({ method: $event })" /></Field>
        <template v-if="mode === 'http'">
          <Check :model-value="modelValue.canary !== null" :disabled="inUse.length < 2" label="A canary" hint="A share of the visitors to one server, which gets the new release first. Everyone else goes to the others." @update:model-value="set({ canary: $event ? { backend: lastId, percent: 10 } : null })" />
          <div v-if="modelValue.canary" class="grid grid-cols-2 gap-4 pl-6">
            <Field v-slot="{ id }" label="Server"><Select :id="id" :model-value="String(modelValue.canary.backend)" class="h-9 w-full text-[13px]" :options="inUse.map((b) => ({ value: String(b.id), label: `${b.address}:${b.port}` }))" @update:model-value="set({ canary: { backend: Number($event), percent: modelValue.canary?.percent ?? 10 } })" /></Field>
            <Field v-slot="{ id }" label="Share, in %"><Input :id="id" :model-value="String(modelValue.canary.percent)" type="number" min="0" max="100" @change="set({ canary: { backend: modelValue.canary?.backend ?? lastId, percent: whole($event, 0, 100) } })" /></Field>
          </div>
        </template>
      </div>
    </Section>
    <Section title="Checks">
      <div class="space-y-4">
        <Check
          :model-value="modelValue.health !== null"
          :label="mode === 'http' ? 'Ask each server a path, and leave out those that fail' : 'Connect to each server, and leave out those that do not answer'"
          @update:model-value="set({ health: $event ? { path: mode === 'http' ? '/' : '', expect: '200-399', interval: 10, rise: 2, fall: 3, timeout: 3 } : null })"
        />
        <div v-if="modelValue.health" class="grid grid-cols-2 gap-4">
          <template v-if="mode === 'http'">
            <Field v-slot="{ id }" label="Path"><Input :id="id" :model-value="modelValue.health.path" class="font-mono" @update:model-value="setHealth({ path: String($event) })" /></Field>
            <Field v-slot="{ id }" label="Good answers"><Input :id="id" :model-value="modelValue.health.expect" class="font-mono" @update:model-value="setHealth({ expect: String($event) })" /></Field>
          </template>
          <Field v-slot="{ id }" label="Every, in seconds"><Input :id="id" :model-value="String(modelValue.health.interval)" type="number" min="1" @change="setHealth({ interval: whole($event, 1, 3600) })" /></Field>
          <Field v-slot="{ id }" label="Out after failures"><Input :id="id" :model-value="String(modelValue.health.fall)" type="number" min="1" @change="setHealth({ fall: whole($event, 1, 100) })" /></Field>
          <Field v-slot="{ id }" label="Back after successes"><Input :id="id" :model-value="String(modelValue.health.rise)" type="number" min="1" @change="setHealth({ rise: whole($event, 1, 100) })" /></Field>
        </div>
      </div>
    </Section>
  </div>
</template>
