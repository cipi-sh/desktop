<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { commandOf, describe, nextRuns, readCron, toLaravel } from "../lib/cron";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { ago } from "../lib/time";
import { errorText } from "../lib/words";
import Output from "../ui/Output.vue";

const USUAL = [
  { line: "*/5 * * * *", label: "Every 5 minutes" },
  { line: "0 * * * *", label: "Every hour" },
  { line: "0 3 * * *", label: "Every night at 3" },
  { line: "30 9 * * 1-5", label: "Working days at 9:30" },
  { line: "0 8 * * 1", label: "Mondays at 8" },
  { line: "0 0 1 * *", label: "The first of the month" },
];
const PARTS = ["Minute", "Hour", "Day", "Month", "Weekday"] as const;

const line = kept("cron.line", "*/5 * * * *");
const zone = kept<string>("cron.zone", "utc");
const now = ref(new Date());
const timer = setInterval(() => (now.value = new Date()), 15_000);
onUnmounted(() => clearInterval(timer));

const result = computed(() => {
  const nothing = { fields: [] as string[], words: "", laravel: "", runs: [] as Date[], problem: null as string | null };
  if (!line.value.trim()) return nothing;
  try {
    const cron = readCron(line.value);
    return { fields: [...cron.fields], words: describe(cron), laravel: toLaravel(cron, commandOf(line.value) ?? undefined), runs: nextRuns(cron, 10, zone.value === "utc", now.value), problem: null };
  } catch (error) {
    return { ...nothing, problem: errorText(error) };
  }
});
const shown = (date: Date): string => date.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zone.value === "utc" ? "UTC" : undefined });

useTool("cron", {
  take: (given) => void (line.value = given.trim()),
  example: () => void (line.value = "30 2 * * 1-5 cd /srv/shop && php artisan reports:send --daily >> /dev/null 2>&1"),
  clear: () => void (line.value = ""),
  empty: () => !line.value,
});
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-3">
      <Field v-slot="{ id }" label="Line of cron" :error="result.problem"><Input :id="id" v-model="line" class="h-11 bg-card font-mono text-[15px]" placeholder="*/5 * * * *, or a whole line of crontab" autofocus /></Field>
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Usual ones">
        <button v-for="u in USUAL" :key="u.line" type="button" class="h-7 border px-2.5 text-[12.5px] transition-colors hover:border-brand/60 hover:bg-selected" :class="line === u.line ? 'border-brand/60 bg-selected' : 'bg-card'" :title="u.line" @click="line = u.line">{{ u.label }}</button>
      </div>
    </div>
    <div class="grid items-start gap-x-5 gap-y-6 lg:grid-cols-2">
      <div class="min-w-0 space-y-5">
        <div class="border bg-card p-5">
          <p class="font-display text-[19px] font-semibold leading-snug" data-testid="cron-words">{{ result.words || (result.problem ? "It cannot be read yet" : "What it means appears here") }}</p>
          <dl class="mt-4 grid grid-cols-5 border-l border-t text-center">
            <div v-for="(part, i) in PARTS" :key="part" class="min-w-0 border-b border-r px-1 py-2">
              <dt class="text-[11px] text-muted-foreground">{{ part }}</dt>
              <dd class="mt-0.5 truncate font-mono text-[14px]" :title="result.fields[i]">{{ result.fields[i] ?? "·" }}</dd>
            </div>
          </dl>
        </div>
        <Output label="In routes/console.php" :value="result.laravel" placeholder="The same for Laravel's scheduler appears here." />
      </div>
      <Section title="Next times" flush>
        <template #actions><SegmentedControl v-model="zone" :options="[{ value: 'utc', label: 'UTC' }, { value: 'here', label: 'Local time' }]" variant="plain" aria-label="Clock" /></template>
        <ol v-if="result.runs.length" class="divide-y">
          <li v-for="run in result.runs" :key="run.getTime()" class="flex justify-between gap-4 px-5 py-2 text-[13px]"><span class="selectable">{{ shown(run) }}</span><span class="shrink-0 text-muted-foreground">{{ ago(run, now.getTime()) }}</span></li>
        </ol>
        <p v-else-if="result.fields.length" class="px-5 py-4 text-[13px] text-warning">It never runs: there is no such day.</p>
        <p v-else class="px-5 py-4 text-[13px] text-muted-foreground">The next ten times it runs appear here.</p>
      </Section>
    </div>
  </div>
</template>
