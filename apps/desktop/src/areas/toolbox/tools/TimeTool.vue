<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";

import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { kept } from "../lib/kept";
import { forms, readMoment } from "../lib/time";
import { errorText } from "../lib/words";

const text = kept("time.text", "");
const zone = kept<string>("time.zone", "utc");
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onUnmounted(() => clearInterval(timer));

const result = computed(() => {
  try {
    return { rows: forms(readMoment(text.value, zone.value === "utc", now.value), now.value), problem: null };
  } catch (error) {
    return { rows: [], problem: errorText(error) };
  }
});
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-end gap-3">
      <Field v-slot="{ id }" label="Date" :error="result.problem" class="min-w-72 flex-1"><Input :id="id" v-model="text" placeholder="now, 1776704400, 2026-04-20 17:00" class="bg-card font-mono text-[13px]" autofocus /></Field>
      <Field label="A date without a zone is" class="shrink-0"><SegmentedControl v-model="zone" :options="[{ value: 'utc', label: 'UTC' }, { value: 'here', label: 'Local time' }]" aria-label="Time zone" size="md" /></Field>
    </div>
    <Section v-if="result.rows.length"><Details><DetailRow v-for="row in result.rows" :key="row.label" :label="row.label" :value="row.value" copy /></Details></Section>
  </div>
</template>
