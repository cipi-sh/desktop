<script setup lang="ts">
import { computed, ref } from "vue";

import "./charts.css";
import { dayText, percentText, uptimeTone, type UptimeDay, type UptimeTone } from "./uptime";

/**
 * A square bar per UTC day. The days that were not perfect are named below it,
 * so nothing has to be hovered to know when it was down; pointing at a bar or
 * the arrow keys read out any other day.
 */
const props = withDefaults(defineProps<{ days: readonly UptimeDay[]; label?: string; height?: number }>(), { label: "Uptime by day", height: 36 });

const LOOK: Record<UptimeTone, string> = { ok: "background: var(--chart-green)", warn: "background: hsl(var(--warning))", bad: "background: var(--chart-bad)", none: "background: hsl(var(--secondary))" };
const at = ref(-1);

const worst = computed(() => props.days.filter(([, pct]) => pct !== null && pct < 100));
const known = computed(() => props.days.filter(([, pct]) => pct !== null).length);
const text = ([time, pct]: UptimeDay): string => `${dayText(time)}: ${percentText(pct)}`;
const below = computed(() => {
  if (at.value >= 0) return text(props.days[at.value]);
  if (!known.value) return "Nothing was measured yet";
  if (!worst.value.length) return "No downtime";
  const shown = [...worst.value].reverse().slice(0, 3).map(([time, pct]) => `${dayText(time)} ${percentText(pct)}`);
  const more = worst.value.length - shown.length;
  return shown.join(", ") + (more > 0 ? ` and ${more} more` : "");
});

function move(event: KeyboardEvent): void {
  const last = props.days.length - 1;
  const next = { ArrowLeft: at.value < 0 ? last : at.value - 1, ArrowRight: at.value < 0 ? 0 : at.value + 1, Home: 0, End: last }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  at.value = Math.min(last, Math.max(0, next));
}
</script>

<template>
  <div>
    <div
      class="flex gap-[2px]"
      :style="{ height: `${height}px` }"
      tabindex="0"
      role="group"
      aria-roledescription="chart"
      :aria-label="`${label}. Use the left and right arrows to read a day.`"
      data-testid="uptime"
      @pointerleave="at = -1"
      @blur="at = -1"
      @keydown="move"
    >
      <span v-for="(day, i) in days" :key="day[0]" class="min-w-0 flex-1 transition-opacity" :style="LOOK[uptimeTone(day[1])]" :class="at >= 0 && at !== i ? 'opacity-45' : ''" @pointerenter="at = i" />
    </div>
    <p class="mt-2 flex items-baseline gap-3 text-xs text-muted-foreground">
      <span class="shrink-0">{{ days.length ? dayText(days[0][0]) : "" }}</span>
      <span class="tnum min-w-0 flex-1 truncate text-center" :class="at >= 0 || worst.length ? 'text-foreground' : ''" aria-live="polite">{{ below }}</span>
      <span class="shrink-0">{{ days.length ? dayText(days[days.length - 1][0]) : "" }}</span>
    </p>
  </div>
</template>
