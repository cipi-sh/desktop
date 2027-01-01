<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { forms, readMoment, wall } from "../lib/time";
import { errorText } from "../lib/words";
import CopyRows from "../ui/CopyRows.vue";

const text = kept("time.text", "");
const zone = kept<string>("time.zone", "utc");
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onUnmounted(() => clearInterval(timer));

const utc = computed(() => zone.value === "utc");
const live = computed(() => !text.value.trim() || /^now$/i.test(text.value.trim()));
const result = computed(() => {
  try {
    const moment = readMoment(text.value, utc.value, now.value);
    return { moment, rows: forms(moment, now.value), problem: null };
  } catch (error) {
    return { moment: null, rows: [], problem: errorText(error) };
  }
});
const said = computed(() => result.value.moment?.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: utc.value ? "UTC" : undefined }));

/** Days from today at midnight, by the clock that is chosen. */
function midnight(days: number): Date {
  const today = new Date();
  return utc.value ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days)) : new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
}
const QUICK: readonly { label: string; make: () => string }[] = [
  { label: "Now", make: () => "" },
  { label: "Today at midnight", make: () => wall(midnight(0), utc.value) },
  { label: "Tomorrow at midnight", make: () => wall(midnight(1), utc.value) },
  { label: "In 30 days", make: () => wall(new Date(Date.now() + 30 * 86_400_000), utc.value) },
];

useTool("time", {
  take: (given) => void (text.value = given.trim()),
  example: () => void (text.value = "1776704400"),
  clear: () => void (text.value = ""),
  empty: () => !text.value,
});
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-start gap-x-4 gap-y-3">
      <Field v-slot="{ id }" label="A timestamp or a date" :error="result.problem" class="min-w-72 flex-1"><Input :id="id" v-model="text" placeholder="1776704400, 2026-04-20 17:00, 20/04/2026" class="bg-card font-mono text-[13px]" autofocus /></Field>
      <Field label="A date without a zone is" class="shrink-0"><SegmentedControl v-model="zone" :options="[{ value: 'utc', label: 'UTC' }, { value: 'here', label: 'Local time' }]" aria-label="Time zone" size="md" /></Field>
    </div>
    <div class="flex flex-wrap gap-1.5" role="group" aria-label="Usual moments">
      <button v-for="q in QUICK" :key="q.label" type="button" class="h-7 border bg-card px-2.5 text-[12.5px] transition-colors hover:border-brand/60 hover:bg-selected" @click="text = q.make()">{{ q.label }}</button>
    </div>
    <section v-if="result.rows.length">
      <h3 class="mb-3 font-display text-[17px] font-semibold" data-testid="moment">{{ live ? "Now: " : "" }}{{ said }} <span class="text-[13px] font-normal text-muted-foreground">{{ utc ? "UTC" : "local time" }}</span></h3>
      <CopyRows :rows="result.rows" label="The date in every form" />
    </section>
  </div>
</template>
