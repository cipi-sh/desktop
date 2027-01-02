<script setup lang="ts">
import { Maximize, Minus, Plus } from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

import { bytes } from "@/areas/toolbox/lib/words";

import { AS_IT_IS, PLACE, type Box, type Edit, type Pixels } from "../lib/edit";
import { at as pointAt, back, frameOf, matrixOf, sizeOf, type Point } from "../lib/geometry";
import { maskSize, stroke } from "../lib/mask";
import { developed, put, shown, SMALL } from "../render";
import { useImages, type Picture } from "../store";
import { tools } from "../tools";
import CropBox from "./CropBox.vue";

/** The picture as it is now, with what the hand can do on it. */
const props = defineProps<{
  picture: Picture;
  /** As it was before everything that was done to its colours. */
  compare: boolean;
  ratio: number | null;
  /** The file as it would be saved, to see what its quality costs. */
  file: Pixels | null;
}>();
const emit = defineEmits<{ pick: [at: Point] }>();
const { beat, preview, keep, change } = useImages();

const room = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const space = ref({ width: 800, height: 600 });
const zoom = ref<number | "fit">("fit");

const cropping = computed(() => tools.tab === "crop");
/** What is drawn: the whole frame while it is being cropped. */
const edit = computed<Edit>(() => {
  void beat.value;
  const now = props.picture.edit;
  return props.compare ? { ...AS_IT_IS, ...Object.fromEntries(PLACE.map((k) => [k, now[k]])) } : now;
});
const size = computed(() => (cropping.value ? frameOf(props.picture.whole.size, edit.value) : sizeOf(props.picture.whole.size, edit.value)));
const scale = computed(() => {
  if (zoom.value !== "fit") return zoom.value;
  const fit = Math.min((space.value.width - 64) / size.value.width, (space.value.height - 64) / size.value.height);
  // A small icon is easier to see when it is not its real size.
  return Math.max(0.01, Math.min(fit, Math.max(1, Math.min(8, 320 / Math.max(size.value.width, size.value.height)))));
});
const css = computed(() => ({ width: size.value.width * scale.value, height: size.value.height * scale.value }));
const percent = computed(() => `${Math.round(scale.value * 100)}%`);

let frame = 0;
let later: ReturnType<typeof setTimeout> | undefined;
let turn = 0;
function draw(): void {
  cancelAnimationFrame(frame);
  clearTimeout(later);
  const mine = ++turn;
  frame = requestAnimationFrame(() => {
    if (!canvas.value) return;
    if (props.file && !props.compare && !cropping.value) return put(canvas.value, props.file);
    const wanted = Math.min(SMALL, Math.max(css.value.width, css.value.height) * (window.devicePixelRatio || 1));
    put(canvas.value, shown(props.picture.small, edit.value, { longest: Math.max(64, wanted), whole: cropping.value }));
    // Seen from near, a large picture is drawn again from all its pixels.
    const real = Math.max(size.value.width, size.value.height);
    const seen = Math.max(css.value.width, css.value.height) * (window.devicePixelRatio || 1);
    if (cropping.value || props.picture.whole === props.picture.small || seen < SMALL * 1.15 || real <= SMALL) return;
    later = setTimeout(async () => {
      const pixels = await developed(props.picture.whole, edit.value, seen).catch(() => null);
      if (pixels && mine === turn && canvas.value) put(canvas.value, pixels);
    }, 260);
  });
}
watch([edit, css, () => props.file, () => props.picture], draw);

let watcher: ResizeObserver | null = null;
onMounted(() => {
  const measure = (): void => {
    if (room.value?.clientWidth) space.value = { width: room.value.clientWidth, height: room.value.clientHeight };
  };
  measure();
  if (typeof ResizeObserver !== "undefined") {
    watcher = new ResizeObserver(measure);
    if (room.value) watcher.observe(room.value);
  }
  draw();
});
onBeforeUnmount(() => {
  watcher?.disconnect();
  clearTimeout(later);
  cancelAnimationFrame(frame);
  turn++;
});

// ── nearer and farther ──
function near(by: number, around?: { x: number; y: number }): void {
  const place = room.value;
  const before = scale.value;
  const next = Math.min(16, Math.max(0.02, before * by));
  zoom.value = next;
  if (!place) return;
  const box = place.getBoundingClientRect();
  const [x, y] = [around ? around.x - box.left : box.width / 2, around ? around.y - box.top : box.height / 2];
  const [left, top] = [(place.scrollLeft + x) * (next / before) - x, (place.scrollTop + y) * (next / before) - y];
  void nextTick(() => place.scrollTo(left, top));
}
function onWheel(event: WheelEvent): void {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  near(Math.exp(-event.deltaY / 180), { x: event.clientX, y: event.clientY });
}
watch([() => props.picture.id, cropping], () => (zoom.value = "fit"));

// ── the hand ──
const painting = computed(() => tools.tab === "cut" && (tools.hand === "erase" || tools.hand === "restore"));
const picking = computed(() => tools.tab === "cut" && tools.hand === "pick");
const radius = computed(() => (tools.size / 1000) * Math.max(props.picture.whole.size.width, props.picture.whole.size.height) * 0.5);
const pointer = ref<Point | null>(null);
/** The stroke, in the pixels of the picture. */
const line = shallowRef<Point[]>([]);

/** Where the pointer is on the picture, before it was turned and cropped. */
function under(event: PointerEvent): Point {
  const box = canvas.value!.getBoundingClientRect();
  const seen = { x: ((event.clientX - box.left) / box.width) * size.value.width, y: ((event.clientY - box.top) / box.height) * size.value.height };
  return pointAt(back(matrixOf(props.picture.whole.size, props.picture.edit, cropping.value)), seen);
}
const follow = (event: PointerEvent): void => {
  const box = canvas.value?.getBoundingClientRect();
  if (box) pointer.value = { x: event.clientX - box.left, y: event.clientY - box.top };
};
function onDown(event: PointerEvent): void {
  if (event.button !== 0 || cropping.value) return;
  const target = event.currentTarget as HTMLElement;
  if (picking.value) {
    const { x, y } = under(event);
    const { width, height } = props.picture.whole.size;
    if (x >= 0 && y >= 0 && x < width && y < height) emit("pick", { x: x / width, y: y / height });
    return;
  }
  target.setPointerCapture(event.pointerId);
  if (painting.value) {
    const which = tools.hand === "restore";
    line.value = [under(event)];
    const move = (e: PointerEvent): void => {
      line.value = [...line.value, under(e)];
    };
    const end = (): void => {
      target.removeEventListener("pointermove", move);
      const whole = props.picture.whole.size;
      const to = maskSize(whole);
      const by = to.width / whole.width;
      change(props.picture, { mask: stroke(props.picture.edit.mask, to, line.value.map((p) => ({ x: p.x * by, y: p.y * by })), Math.max(0.5, radius.value * by), tools.softness / 100, which) });
      line.value = [];
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", end, { once: true });
    target.addEventListener("lostpointercapture", () => target.removeEventListener("pointermove", move), { once: true });
    return;
  }
  const place = room.value!;
  const [x, y, left, top] = [event.clientX, event.clientY, place.scrollLeft, place.scrollTop];
  const move = (e: PointerEvent): void => place.scrollTo(left - (e.clientX - x), top - (e.clientY - y));
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", () => target.removeEventListener("pointermove", move), { once: true });
}
/** The stroke as it is seen, until it is part of the mask. */
const path = computed(() => {
  const m = matrixOf(props.picture.whole.size, props.picture.edit);
  const points = line.value.map((p) => pointAt(m, p));
  return points.map((p, i) => `${i ? "L" : "M"}${(p.x * scale.value).toFixed(1)} ${(p.y * scale.value).toFixed(1)}`).join(" ") + (points.length === 1 ? "h0.01" : "");
});
const cursor = computed(() => (picking.value ? "crosshair" : painting.value ? "none" : zoom.value === "fit" ? "default" : "grab"));

// ── the crop ──
const WHOLE: Box = { x: 0, y: 0, width: 1, height: 1 };
let cropFrom: Edit | null = null;
function crop(box: Box): void {
  cropFrom ??= props.picture.edit;
  preview(props.picture, { crop: box });
}
function cropped(): void {
  if (cropFrom) keep(props.picture, cropFrom);
  cropFrom = null;
}
defineExpose({ near, fit: () => (zoom.value = "fit") });
</script>

<template>
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-muted/40">
    <div ref="room" class="scrollbar-slim flex min-h-0 flex-1 overflow-auto" data-testid="stage" @wheel="onWheel">
      <div class="relative m-auto shrink-0 touch-none select-none p-8" :style="{ cursor }" @pointerdown="onDown" @pointermove="follow" @pointerleave="pointer = null">
        <div class="checks relative" :style="{ width: `${css.width}px`, height: `${css.height}px` }">
          <canvas ref="canvas" class="absolute inset-0 size-full" :style="{ imageRendering: scale > 3 ? 'pixelated' : 'auto' }" :aria-label="picture.name" role="img" />
          <CropBox v-if="cropping && !compare" :model-value="picture.edit.crop ?? WHOLE" :size="css" :ratio="ratio" @update:model-value="crop" @settled="cropped" />
          <svg v-if="line.length" class="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true"><path :d="path" fill="none" stroke-linecap="round" stroke-linejoin="round" :stroke="tools.hand === 'erase' ? '#ef4444' : '#84cc16'" stroke-opacity="0.45" :stroke-width="radius * 2 * scale" /></svg>
          <span v-if="painting && pointer" class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" :style="{ left: `${pointer.x}px`, top: `${pointer.y}px`, width: `${radius * 2 * scale}px`, height: `${radius * 2 * scale}px` }" />
        </div>
      </div>
    </div>
    <footer class="flex h-10 shrink-0 items-center gap-4 whitespace-nowrap border-t bg-background px-4 font-mono text-[12px] text-muted-foreground">
      <span data-testid="sides">{{ Math.round(size.width) }} × {{ Math.round(size.height) }}</span><span>{{ bytes(picture.weight) }}</span><slot name="status" />
      <span class="flex-1" />
      <span class="flex items-center"><button type="button" class="grid size-7 place-items-center hover:text-foreground" aria-label="Farther" @click="near(0.8)"><Minus class="size-3.5" /></button><button type="button" class="w-12 text-center hover:text-foreground" title="Its real size" @click="zoom = 1">{{ percent }}</button><button type="button" class="grid size-7 place-items-center hover:text-foreground" aria-label="Nearer" @click="near(1.25)"><Plus class="size-3.5" /></button><button type="button" class="grid size-7 place-items-center hover:text-foreground" aria-label="All of it" title="All of it" @click="zoom = 'fit'"><Maximize class="size-3.5" /></button></span>
    </footer>
  </div>
</template>

<style scoped>
.checks {
  background-color: #fff;
  background-image: conic-gradient(#d9dcd8 25%, transparent 0 50%, #d9dcd8 0 75%, transparent 0);
  background-size: 16px 16px;
}
.dark .checks {
  background-color: #2b312d;
  background-image: conic-gradient(#3b423d 25%, transparent 0 50%, #3b423d 0 75%, transparent 0);
}
</style>
