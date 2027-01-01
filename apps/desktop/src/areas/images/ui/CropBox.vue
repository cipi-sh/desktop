<script setup lang="ts">
import { computed } from "vue";

import type { Box, Size } from "../lib/edit";
import { dragged, type Handle } from "../lib/geometry";

/** What is kept of the picture, to drag and to stretch. */
const props = defineProps<{ modelValue: Box; /** Of the picture on screen. */ size: Size; /** In parts of the frame, when it is fixed. */ ratio: number | null }>();
const emit = defineEmits<{ "update:modelValue": [Box]; settled: [] }>();

const HANDLES: { id: Handle; at: string; cursor: string }[] = [
  { id: "nw", at: "left-0 top-0", cursor: "nwse-resize" },
  { id: "n", at: "left-1/2 top-0", cursor: "ns-resize" },
  { id: "ne", at: "left-full top-0", cursor: "nesw-resize" },
  { id: "e", at: "left-full top-1/2", cursor: "ew-resize" },
  { id: "se", at: "left-full top-full", cursor: "nwse-resize" },
  { id: "s", at: "left-1/2 top-full", cursor: "ns-resize" },
  { id: "sw", at: "left-0 top-full", cursor: "nesw-resize" },
  { id: "w", at: "left-0 top-1/2", cursor: "ew-resize" },
];
const style = computed(() => ({ left: `${props.modelValue.x * 100}%`, top: `${props.modelValue.y * 100}%`, width: `${props.modelValue.width * 100}%`, height: `${props.modelValue.height * 100}%` }));
const least = computed(() => ({ width: Math.min(1, 16 / props.size.width), height: Math.min(1, 16 / props.size.height) }));

function grab(handle: Handle, event: PointerEvent): void {
  event.stopPropagation();
  const target = event.currentTarget as HTMLElement;
  const [x, y, from] = [event.clientX, event.clientY, props.modelValue];
  target.setPointerCapture(event.pointerId);
  const move = (e: PointerEvent): void => emit("update:modelValue", dragged(from, handle, (e.clientX - x) / props.size.width, (e.clientY - y) / props.size.height, props.ratio, least.value));
  const leave = (): void => {
    target.removeEventListener("pointermove", move);
    emit("settled");
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", leave, { once: true });
}
const STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
function nudge(event: KeyboardEvent): void {
  const step = STEPS[event.key];
  if (!step) return;
  event.preventDefault();
  const by = event.shiftKey ? 10 : 1;
  emit("update:modelValue", dragged(props.modelValue, event.altKey ? "se" : "move", (step[0] * by) / props.size.width, (step[1] * by) / props.size.height, event.altKey ? props.ratio : null, least.value));
  emit("settled");
}
</script>

<template>
  <div class="absolute inset-0 overflow-hidden"><div class="crop absolute cursor-move touch-none outline outline-1 outline-white focus-visible:outline-2 focus-visible:outline-live" :style="style" tabindex="0" role="group" aria-label="What is kept: arrows move it, with Alt they change its size" data-testid="crop" @pointerdown="grab('move', $event)" @keydown="nudge">
    <span v-for="n in 2" :key="`v${n}`" class="absolute inset-y-0 w-px bg-white/40" :style="{ left: `${n * 33.33}%` }" /><span v-for="n in 2" :key="`h${n}`" class="absolute inset-x-0 h-px bg-white/40" :style="{ top: `${n * 33.33}%` }" />
  </div></div>
  <span class="pointer-events-none absolute" :style="style"><span v-for="h in HANDLES" :key="h.id" class="pointer-events-auto absolute size-3.5 -translate-x-1/2 -translate-y-1/2 touch-none border border-black/60 bg-white" :class="h.at" :style="{ cursor: h.cursor }" :data-testid="`crop-${h.id}`" @pointerdown="grab(h.id, $event)" /></span>
</template>

<style scoped>
.crop {
  box-shadow: 0 0 0 9999px rgb(0 0 0 / 0.55);
}
</style>
