<script setup lang="ts">
import { Check, CloudOff } from "lucide-vue-next";
import { computed } from "vue";

import Spinner from "@/components/ui/Spinner.vue";

import { STAGES, type Finding, type Running, type Stage, type StageReport } from "../backend";
import { inStage, STAGE_NAMES, worst } from "../lib/summary";
import SeverityTag from "./SeverityTag.vue";

/** The five stages of a scan: how they went, or how they are going. Each one
 *  shows only what it found. */
const props = defineProps<{ stages: StageReport[]; findings: Finding[]; running: Running | null; waiting: boolean; selected: Stage | null }>();
const emit = defineEmits<{ select: [stage: Stage | null] }>();

const cells = computed(() =>
  STAGES.map((id) => {
    const now = props.running;
    const at = now ? STAGES.indexOf(now.stage) : -1;
    const mine = STAGES.indexOf(id);
    const report = now ? now.done.find((s) => s.stage === id) : props.stages.find((s) => s.stage === id);
    const found = inStage(props.findings, id);
    const state = now ? (report ? "done" : mine === at ? "going" : "next") : report ? "done" : "next";
    return { id, ...STAGE_NAMES[id], state, report, found, worst: worst(found) };
  }),
);
function line(c: (typeof cells.value)[number]): string {
  if (c.state === "going") return props.running?.note ?? "Looking";
  if (c.state === "next") return props.waiting || props.running ? "Waiting" : "Not looked at yet";
  return c.report?.problem ? "Not all of it" : (c.report?.looked ?? "");
}
</script>

<template>
  <ol class="grid grid-cols-5 border bg-card" aria-label="What a scan looks at">
    <li v-for="(c, i) in cells" :key="c.id" class="relative min-w-0" :class="{ 'border-l': i }">
      <button type="button" class="flex h-full w-full flex-col gap-2 px-4 py-3.5 text-left transition-colors hover:bg-accent/50 aria-pressed:bg-selected" :aria-pressed="selected === c.id" :title="c.report?.problem ?? c.text" :data-testid="`stage-${c.id}`" @click="emit('select', selected === c.id ? null : c.id)">
        <span class="flex w-full items-center gap-2 text-[13px] font-medium"><span class="min-w-0 flex-1 truncate">{{ c.title }}</span>
          <Spinner v-if="c.state === 'going'" class="size-3.5 text-brand" />
          <CloudOff v-else-if="c.report?.problem" class="size-3.5 text-warning" aria-label="Something could not be looked at" />
          <Check v-else-if="c.state === 'done' && !c.found.length" class="size-3.5 text-success" aria-hidden="true" />
        </span>
        <span class="flex h-6 items-center gap-2" :class="(c.state !== 'done' || running) && 'opacity-50'"><span class="font-display text-[22px] font-semibold leading-none" :class="!c.found.length && 'text-faint'">{{ c.state === "next" && !c.found.length ? "–" : c.found.length }}</span><SeverityTag v-if="c.worst" :severity="c.worst" /></span>
        <span class="w-full truncate text-[12px] text-muted-foreground">{{ line(c) }}&nbsp;</span>
      </button>
      <span v-if="c.state === 'going'" class="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden" aria-hidden="true"><span class="going block h-full w-1/3 bg-live" /></span>
      <span v-else-if="running && c.state === 'done'" class="absolute inset-x-0 bottom-0 h-0.5 bg-live" aria-hidden="true" />
    </li>
  </ol>
</template>

<style scoped>
.going {
  animation: going 1.4s ease-in-out infinite;
}
@keyframes going {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(300%);
  }
}
</style>
