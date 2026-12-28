<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { describe, nextRuns, readCron, toLaravel } from "../lib/cron";
import { kept } from "../lib/kept";
import { ago } from "../lib/time";
import { errorText } from "../lib/words";
import Output from "../ui/Output.vue";

const EXAMPLES = ["*/5 * * * *", "0 3 * * *", "30 9 * * 1-5", "0 0 1 * *"];
const line = kept("cron.line", "*/5 * * * *");
const zone = kept<string>("cron.zone", "utc");
const now = ref(new Date());
const timer = setInterval(() => (now.value = new Date()), 15_000);
onUnmounted(() => clearInterval(timer));

const result = computed(() => {
  try {
    const cron = readCron(line.value);
    return { words: describe(cron), laravel: toLaravel(cron), runs: nextRuns(cron, 8, zone.value === "utc", now.value), problem: null };
  } catch (error) {
    return { words: "", laravel: "", runs: [], problem: errorText(error) };
  }
});
const shown = (date: Date): string => date.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zone.value === "utc" ? "UTC" : undefined });
</script>

<template>
  <div class="space-y-5">
    <Field v-slot="{ id }" label="Line of cron" :error="result.problem"><Input :id="id" v-model="line" class="bg-card font-mono text-[15px]" autofocus /></Field>
    <div class="flex flex-wrap gap-2"><Button v-for="e in EXAMPLES" :key="e" variant="outline" size="sm" class="font-mono" @click="line = e">{{ e }}</Button></div>
    <template v-if="!result.problem">
      <p class="font-display text-[19px] font-semibold" data-testid="cron-words">{{ result.words }}</p>
      <Output label="In routes/console.php" :value="result.laravel" />
      <Section title="Next times" flush>
        <template #actions><SegmentedControl v-model="zone" :options="[{ value: 'utc', label: 'UTC' }, { value: 'here', label: 'Local time' }]" variant="plain" aria-label="Clock" /></template>
        <ol v-if="result.runs.length" class="divide-y">
          <li v-for="run in result.runs" :key="run.getTime()" class="flex justify-between gap-4 px-5 py-2 text-[13px]"><span class="tabular-nums">{{ shown(run) }}</span><span class="text-muted-foreground">{{ ago(run, now.getTime()) }}</span></li>
        </ol>
        <p v-else class="px-5 py-4 text-[13px] text-warning">It never runs: there is no such day.</p>
      </Section>
    </template>
  </div>
</template>
