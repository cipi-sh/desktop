<script setup lang="ts">
import type { Profile } from "../../../lib/backups";
import Check from "../../../ui/Check.vue";

/** Profiles that will send their runs to a new destination too. Those with no
 *  copy anywhere else start ticked. */
const props = defineProps<{ modelValue: string[]; profiles: Profile[] }>();
const emit = defineEmits<{ "update:modelValue": [string[]] }>();
const alone = props.profiles.filter((p) => (p.destinations ?? []).join() === "local").map((p) => p.name);
if (alone.length) emit("update:modelValue", alone);
const toggle = (name: string, on: boolean): void => emit("update:modelValue", on ? [...props.modelValue, name] : props.modelValue.filter((n) => n !== name));
</script>

<template>
  <div v-if="profiles.length">
    <p class="mb-2 text-[13px] font-medium">Send these profiles there too</p>
    <div class="grid gap-2.5 sm:grid-cols-2">
      <Check v-for="p in profiles" :key="p.name" :model-value="modelValue.includes(p.name)" :label="p.name" :hint="`Now: ${(p.destinations ?? []).join(', ')}`" @update:model-value="toggle(p.name, $event)" />
    </div>
  </div>
</template>
