<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

/** A small line over time, as wide as its place. The value under the pointer
 *  is told. */
const props = withDefaults(
  defineProps<{
    points: readonly { at: number; value: number }[];
    /** What is at the top. Without it, the highest. */
    most?: number;
    height?: number;
    say: (value: number) => string;
    label: string;
  }>(),
  { height: 40 },
);

const box = ref<HTMLElement | null>(null);
const width = ref(160);
let watcher: ResizeObserver | null = null;
onMounted(() => {
  const measure = (): void => void (box.value?.clientWidth && (width.value = box.value.clientWidth));
  measure();
  if (typeof ResizeObserver === "undefined" || !box.value) return;
  watcher = new ResizeObserver(measure);
  watcher.observe(box.value);
});
onBeforeUnmount(() => watcher?.disconnect());

const shape = computed(() => {
  const all = props.points;
  const first = all[0]?.at ?? 0;
  const span = Math.max((all[all.length - 1]?.at ?? 0) - first, 1);
  const top = Math.max(props.most ?? Math.max(...all.map((p) => p.value), 0), Number.EPSILON);
  const inside = props.height - 4;
  return all.map((p) => ({ ...p, x: all.length < 2 ? width.value : ((p.at - first) / span) * width.value, y: 2 + inside - (Math.min(p.value, top) / top) * inside }));
});
const line = computed(() => shape.value.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(""));
const area = computed(() => (shape.value.length ? `${line.value}L${shape.value[shape.value.length - 1]!.x.toFixed(1)} ${props.height}L${shape.value[0]!.x.toFixed(1)} ${props.height}Z` : ""));

const over = ref<number | null>(null);
function move(e: PointerEvent): void {
  const x = e.clientX - (box.value?.getBoundingClientRect().left ?? 0);
  let best = 0;
  shape.value.forEach((p, i) => void (Math.abs(p.x - x) < Math.abs(shape.value[best]!.x - x) && (best = i)));
  over.value = shape.value.length ? best : null;
}
const told = computed(() => (over.value === null ? null : (shape.value[over.value] ?? null)));
const time = (at: number): string => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
</script>

<template>
  <div ref="box" class="relative w-full" :style="{ height: `${height}px` }" @pointermove="move" @pointerleave="over = null">
    <svg :width="width" :height="height" class="block overflow-visible" role="img" :aria-label="label">
      <path v-if="points.length > 1" :d="area" class="fill-brand/10" />
      <path v-if="points.length > 1" :d="line" class="fill-none stroke-brand" stroke-width="1.5" stroke-linejoin="round" />
      <circle v-else-if="shape[0]" :cx="shape[0].x - 3" :cy="shape[0].y" r="2.5" class="fill-brand" />
      <template v-if="told"><line :x1="told.x" :x2="told.x" y1="0" :y2="height" class="stroke-border" /><circle :cx="told.x" :cy="told.y" r="3.5" class="fill-brand stroke-card" stroke-width="2" /></template>
    </svg>
    <p v-if="told" class="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap border bg-popover px-2 py-1 text-[12px] shadow-sm" :class="told.x > width / 2 ? 'right-0' : 'left-0'">{{ say(told.value) }} <span class="text-muted-foreground">{{ time(told.at) }}</span></p>
  </div>
</template>
