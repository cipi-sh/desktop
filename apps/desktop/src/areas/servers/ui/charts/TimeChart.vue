<script setup lang="ts">
import { ChartNoAxesColumn, Table2 } from "lucide-vue-next";
import { computed, ref, useId } from "vue";

import "./charts.css";
import { useCrosshair } from "./crosshair";
import { highest, INK, moments, momentText, runs, stepOf, tickText, timeTicks, valueTicks, type Marker, type Point, type Series, type Steps } from "./scale";
import { useWidth } from "./useWidth";

/**
 * Values over time: lines, areas and bars on one axis that starts at nought.
 * Pointing at it, or the arrow keys, read out the exact values of a moment;
 * the button beside the title shows the same numbers as a table. A missing or
 * `null` point stays a gap.
 */
const props = withDefaults(
  defineProps<{
    title: string;
    series: readonly Series[];
    /** Unix seconds. Without them the axis runs from the first point to the last. */
    from?: number;
    to?: number;
    /** Seconds of one point. */
    step?: number;
    format?: (value: number) => string;
    /** The axis, where `format` is too long for it. */
    tick?: (value: number) => string;
    steps?: Steps;
    /** Where the axis ends as long as nothing is higher: 100 for a percentage. */
    yMax?: number;
    threshold?: { value: number; label: string } | null;
    markers?: readonly Marker[];
    height?: number;
    /** Buckets a server counted by UTC days. */
    utc?: boolean;
    /** What stands beside the title when nothing is pointed at. By default the last and the highest value. */
    summary?: string;
    /** New values are on their way: the old ones stay, dimmed. */
    stale?: boolean;
  }>(),
  { from: undefined, to: undefined, step: undefined, format: (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 }), tick: undefined, steps: "tens", yMax: undefined, threshold: null, markers: () => [], height: 168, summary: undefined },
);

const AXIS = 22;
const HEAD = 10;

const id = useId();
const box = ref<HTMLElement | null>(null);
const width = useWidth(box);
const asTable = ref(false);
const pointed = useCrosshair();

const step = computed(() => props.step ?? stepOf(props.series));
const bars = computed(() => props.series.filter((s) => s.as === "bar"));
const lines = computed(() => props.series.filter((s) => s.as !== "bar"));
const times = computed(() => moments(props.series));
const from = computed(() => props.from ?? times.value[0] ?? 0);
const to = computed(() => {
  const last = (times.value[times.value.length - 1] ?? 0) + (bars.value.length ? step.value : 0);
  return Math.max(props.to ?? 0, last, from.value + step.value);
});

const ticks = computed(() => valueTicks(Math.max(highest(props.series), props.threshold?.value ?? 0), props.steps, props.yMax));
const tickLabel = (value: number): string => (props.tick ?? props.format)(value);
const gutter = computed(() => Math.max(24, ...ticks.value.map((t) => tickLabel(t).length * 6.9 + 12)));
const right = 8;
const floor = computed(() => props.height - AXIS);

const x = (time: number): number => gutter.value + ((time - from.value) / (to.value - from.value)) * Math.max(1, width.value - gutter.value - right);
const y = (value: number): number => floor.value - (value / (ticks.value[ticks.value.length - 1])) * (floor.value - HEAD);

const timeAxis = computed(() => {
  const most = Math.max(2, Math.min(8, Math.floor((width.value - gutter.value) / 84)));
  const daily = bars.value.length > 0 && step.value >= 86400;
  return timeTicks(from.value, to.value, most, props.utc)
    .filter((time) => !daily || time < to.value)
    .map((time) => ({ time, x: daily ? middle(time) : x(time), text: tickText(time, to.value - from.value, props.utc) }));
});

const line = (points: readonly Point[], at: (p: Point) => number): string => points.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(at(p)).toFixed(1)}`).join("");
const average = (p: Point): number => p[1] ?? 0;
const peak = (p: Point): number => Math.max(p[2] ?? 0, average(p));
const topOf = (s: Series, p: Point): number => (s.peak ? peak(p) : average(p));

const drawn = computed(() =>
  lines.value.map((s) => ({
    ...s,
    parts: runs(s.points, step.value).map((run) => ({
      run,
      stroke: line(run, average),
      wash: s.as === "line" ? null : `${line(run, average)}L${x(run[run.length - 1][0]).toFixed(1)} ${floor.value}L${x(run[0][0]).toFixed(1)} ${floor.value}Z`,
      band: s.peak && run.some((p) => p[2] != null) ? `${line(run, peak)}${line([...run].reverse(), average).replace("M", "L")}Z` : null,
    })),
  })),
);

const slot = computed(() => (step.value / (to.value - from.value)) * (width.value - gutter.value - right));
const columns = computed(() => {
  const gap = Math.min(2, slot.value * 0.3);
  const wide = Math.max(1, Math.min(slot.value - gap, 24));
  const heights = new Map<number, number>();
  return bars.value.flatMap((s) =>
    s.points.flatMap(([time, value]) => {
      if (!value) return [];
      const under = heights.get(time) ?? 0;
      heights.set(time, under + value);
      const top = y(under + value);
      const height = y(under) - top;
      const seam = under > 0 && height > 3 ? 1 : 0;
      return [{ key: `${s.key}-${time}`, ink: INK[s.ink], x: x(time) + (slot.value - wide) / 2, y: Math.min(top, y(under) - 1.5), width: wide, height: Math.max(1.5, height - seam) }];
    }),
  );
});

/** Where the middle of a moment stands: a bar covers its whole bucket. */
const middle = (time: number): number => x(time) + (bars.value.length ? slot.value / 2 : 0);

const index = computed(() => {
  const time = pointed.value?.time;
  if (time === undefined || !times.value.length) return -1;
  let best = 0;
  times.value.forEach((t, i) => {
    if (Math.abs(t - time) < Math.abs(times.value[best] - time)) best = i;
  });
  return Math.abs(times.value[best] - time) <= step.value * 1.5 ? best : -1;
});
const mine = computed(() => pointed.value?.by === id);
const now = computed(() => times.value[index.value] ?? null);

const valueAt = (s: Series, time: number): Point | null => s.points.find((p) => p[0] === time) ?? null;
const readout = computed(() => {
  const time = now.value;
  if (time === null) return null;
  const near = Math.max(6, slot.value / 2);
  return {
    time,
    title: momentText(time, step.value, props.utc),
    x: middle(time),
    rows: props.series.map((s) => {
      const point = valueAt(s, time);
      return { key: s.key, label: s.label, ink: INK[s.ink], point, text: point?.[1] == null ? "no data" : props.format(point[1]), peak: s.peak && point?.[2] != null ? `${s.peak} ${props.format(point[2])}` : null };
    }),
    marks: props.markers.filter((m) => Math.abs(x(m.t) - middle(time)) <= near),
  };
});
const spoken = computed(() => {
  const r = readout.value;
  if (!r || !mine.value) return "";
  return [r.title, ...r.rows.map((row) => `${row.label} ${row.text}${row.peak ? `, ${row.peak}` : ""}`), ...r.marks.map((m) => m.label)].join(". ");
});

const aside = computed(() => {
  if (readout.value && !mine.value) return readout.value.rows.map((r) => r.text).join(" · ");
  if (props.summary !== undefined) return props.summary;
  if (props.series.length !== 1) return "";
  const known = props.series[0].points.filter((p) => p[1] !== null);
  if (!known.length) return "";
  const top = props.format(Math.max(...known.map((p) => topOf(props.series[0], p))));
  return bars.value.length ? `highest ${top}` : `latest ${props.format(average(known[known.length - 1]))}, highest ${top}`;
});

function point(event: PointerEvent): void {
  const left = event.clientX - (box.value?.getBoundingClientRect().left ?? 0);
  const time = from.value + ((left - gutter.value) / Math.max(1, width.value - gutter.value - right)) * (to.value - from.value) - (bars.value.length ? step.value / 2 : 0);
  pointed.value = { time: Math.min(to.value, Math.max(from.value, time)), by: id };
}
function leave(): void {
  if (mine.value) pointed.value = null;
}
function move(event: KeyboardEvent): void {
  const last = times.value.length - 1;
  if (last < 0) return;
  const at = index.value;
  const by = event.shiftKey ? 10 : 1;
  const next = { ArrowLeft: at < 0 ? last : at - by, ArrowRight: at < 0 ? 0 : at + by, Home: 0, End: last }[event.key];
  if (next !== undefined) {
    event.preventDefault();
    pointed.value = { time: times.value[Math.min(last, Math.max(0, next))], by: id };
  } else if (event.key === "Escape" && mine.value) {
    event.stopPropagation();
    pointed.value = null;
  }
}

const MARK: Record<Marker["kind"], string> = { deploy: "var(--chart-blue)", ok: "var(--chart-green)", warn: "hsl(var(--warning))", crit: "var(--chart-bad)" };
const marks = computed(() => props.markers.filter((m) => m.t >= from.value && m.t <= to.value));
/** The newest first, as in every other list. */
const table = computed(() => (asTable.value ? [...times.value].reverse() : []));
</script>

<template>
  <figure class="min-w-0" :aria-label="title">
    <figcaption class="mb-2 flex min-h-6 items-center gap-x-4 gap-y-1">
      <span class="shrink-0 text-[13px] font-semibold">{{ title }}</span>
      <span v-if="series.length > 1" class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span v-for="s in series" :key="s.key" class="inline-flex items-center gap-1.5">
          <span :class="s.as === 'bar' ? 'size-2' : 'h-0.5 w-3'" :style="{ background: INK[s.ink] }" aria-hidden="true" />{{ s.label }}
        </span>
      </span>
      <span class="tnum ml-auto truncate text-xs text-muted-foreground" data-testid="chart-aside">{{ aside }}</span>
      <button
        type="button"
        class="-mr-1 grid size-6 shrink-0 place-items-center text-faint transition-colors hover:bg-muted hover:text-foreground"
        :aria-pressed="asTable"
        :aria-label="asTable ? `Show ${title} as a chart` : `Show ${title} as a table`"
        :title="asTable ? 'Show the chart' : 'Show the numbers'"
        @click="asTable = !asTable"
      >
        <component :is="asTable ? ChartNoAxesColumn : Table2" class="size-3.5" aria-hidden="true" />
      </button>
    </figcaption>

    <div v-if="asTable" class="overflow-y-auto border-t" :style="{ height: `${height}px` }">
      <table class="w-full border-collapse text-xs">
        <thead class="sticky top-0 bg-card">
          <tr class="border-b text-left text-muted-foreground">
            <th scope="col" class="py-1.5 pr-4 font-medium">Time</th>
            <template v-for="s in series" :key="s.key">
              <th scope="col" class="py-1.5 pl-4 text-right font-medium">{{ s.label }}</th>
              <th v-if="s.peak" scope="col" class="py-1.5 pl-4 text-right font-medium first-letter:uppercase">{{ s.peak }}</th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-for="time in table" :key="time" class="border-b last:border-b-0">
            <td class="whitespace-nowrap py-1 pr-4">{{ momentText(time, step, utc) }}</td>
            <template v-for="s in series" :key="s.key">
              <td class="tnum py-1 pl-4 text-right font-mono">{{ valueAt(s, time)?.[1] == null ? "-" : format(valueAt(s, time)?.[1] as number) }}</td>
              <td v-if="s.peak" class="tnum py-1 pl-4 text-right font-mono">{{ valueAt(s, time)?.[2] == null ? "-" : format(valueAt(s, time)?.[2] as number) }}</td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-show="!asTable"
      ref="box"
      class="relative transition-opacity"
      :class="stale ? 'opacity-50' : ''"
      :style="{ height: `${height}px` }"
      tabindex="0"
      role="group"
      aria-roledescription="chart"
      :aria-label="`${title}. Use the left and right arrows to read the values.`"
      data-testid="chart"
      @pointermove="point"
      @pointerleave="leave"
      @blur="leave"
      @keydown="move"
    >
      <svg :width="width" :height="height" class="absolute left-0 top-0" aria-hidden="true">
        <g class="text-[11px]">
          <template v-for="tick in ticks" :key="tick">
            <line :x1="gutter" :x2="width - right" :y1="Math.round(y(tick)) + 0.5" :y2="Math.round(y(tick)) + 0.5" :stroke="tick === 0 ? 'hsl(var(--input))' : 'hsl(var(--border))'" />
            <text :x="gutter - 8" :y="y(tick) + 3.5" text-anchor="end" class="tnum fill-muted-foreground">{{ tickLabel(tick) }}</text>
          </template>
          <text v-for="tick in timeAxis" :key="tick.time" :x="Math.min(Math.max(tick.x, gutter + 12), width - 20)" :y="height - 5" text-anchor="middle" class="tnum fill-muted-foreground">{{ tick.text }}</text>
        </g>

        <rect v-if="readout && bars.length" :x="x(readout.time)" :y="HEAD" :width="slot" :height="floor - HEAD" fill="hsl(var(--muted))" />
        <g v-if="marks.length">
          <line v-for="(m, i) in marks" :key="i" :x1="x(m.t)" :x2="x(m.t)" :y1="HEAD - 2" :y2="floor" :stroke="MARK[m.kind]" stroke-width="1" stroke-opacity="0.45" />
        </g>
        <rect v-for="bar in columns" :key="bar.key" :x="bar.x" :y="bar.y" :width="bar.width" :height="bar.height" :fill="bar.ink" />
        <g v-if="threshold">
          <line :x1="gutter" :x2="width - right" :y1="y(threshold.value)" :y2="y(threshold.value)" stroke="hsl(var(--muted-foreground))" stroke-width="1.5" stroke-dasharray="6 4" />
          <text :x="width - right" :y="y(threshold.value) - 5 < 9 ? y(threshold.value) + 13 : y(threshold.value) - 5" text-anchor="end" class="fill-muted-foreground text-[11px]">{{ threshold.label }} {{ format(threshold.value) }}</text>
        </g>
        <g v-for="s in drawn" :key="s.key">
          <template v-for="(part, i) in s.parts" :key="i">
            <path v-if="part.band" :d="part.band" :fill="INK[s.ink]" fill-opacity="0.18" />
            <path v-if="part.wash" :d="part.wash" :fill="INK[s.ink]" fill-opacity="0.1" />
            <circle v-if="part.run.length === 1" :cx="x(part.run[0][0])" :cy="y(average(part.run[0]))" r="2" :fill="INK[s.ink]" />
            <path v-else :d="part.stroke" fill="none" :stroke="INK[s.ink]" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" />
          </template>
        </g>
        <rect v-for="(m, i) in marks" :key="`mark-${i}`" :x="x(m.t) - 3" :y="HEAD - 8" width="6" height="6" :fill="MARK[m.kind]" stroke="hsl(var(--card))" :transform="m.kind === 'deploy' ? `rotate(45 ${x(m.t)} ${HEAD - 5})` : undefined" />

        <g v-if="readout">
          <line v-if="!bars.length" :x1="readout.x" :x2="readout.x" :y1="HEAD" :y2="floor" stroke="hsl(var(--faint))" />
          <template v-for="s in lines" :key="s.key">
            <circle v-if="valueAt(s, readout.time)?.[1] != null" :cx="x(readout.time)" :cy="y(valueAt(s, readout.time)?.[1] as number)" r="4" :fill="INK[s.ink]" stroke="hsl(var(--card))" stroke-width="2" />
          </template>
        </g>
      </svg>

      <div
        v-if="readout && mine"
        class="pointer-events-none absolute top-1 z-10 w-max max-w-[260px] border bg-popover px-2.5 py-2 text-xs text-popover-foreground"
        :style="readout.x > width / 2 ? { right: `${width - readout.x + 10}px` } : { left: `${readout.x + 10}px` }"
        data-testid="chart-readout"
      >
        <p class="mb-1 text-muted-foreground">{{ readout.title }}</p>
        <p v-for="row in readout.rows" :key="row.key" class="flex items-center gap-2 leading-5">
          <span class="h-0.5 w-3 shrink-0" :style="{ background: row.ink }" aria-hidden="true" />
          <span class="tnum font-semibold">{{ row.text }}</span>
          <span class="text-muted-foreground">{{ row.label }}<template v-if="row.peak">, {{ row.peak }}</template></span>
        </p>
        <p v-if="threshold" class="leading-5 text-muted-foreground">{{ threshold.label }} {{ format(threshold.value) }}</p>
        <p v-for="(m, i) in readout.marks.slice(0, 4)" :key="i" class="mt-1 flex gap-2 border-t pt-1 leading-4">
          <span class="mt-1 size-1.5 shrink-0" :style="{ background: MARK[m.kind] }" aria-hidden="true" />{{ m.label }}
        </p>
      </div>
      <p v-if="!times.length" class="absolute inset-0 grid place-items-center text-[13px] text-muted-foreground">Nothing was measured in this time.</p>
      <span class="sr-only" aria-live="polite">{{ spoken }}</span>
    </div>
  </figure>
</template>
