<script setup lang="ts">
import {
  AppWindow, Database, Diamond, Maximize, Minus, MousePointer2, MoveUpRight, PenLine, Plus, Redo2, Square, SquareDashed, StickyNote, Trash2, Type, Undo2, User,
} from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch, type Component } from "vue";

import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import { NAMES, NIGHT, PAPER } from "./colours";
import {
  aligned, around, beside, boundsOf, curve, fontOf, grown, holds, inside, LINE, linesOf, middle, outline, sidePoint, SIDES, snap, strokePath, textArea, thinned, touch,
  wayOf, withContents, wrapped, type Box, type Point, type Side,
} from "./geometry";
import { COLOURS, copyOf, freeId, isEmpty, join, newShape, SIZES, type Arrow, type Drawing, type Kind, type Shape } from "./model";
import { boxOf, moved, pulled, useDrawing, type Corner } from "./useDrawing";

/** Draws. Double-click for a box, pull its dots to join it to another: it is
 *  all there is to know, the rest is in the bar below. */
const props = defineProps<{ drawing: Drawing }>();
const emit = defineEmits<{ change: [Drawing] }>();

let mine: Drawing = props.drawing;
const store = useDrawing(props.drawing, (d) => {
  mine = d;
  emit("change", d);
});
const { now, picked } = store;
watch(() => props.drawing, (d) => {
  if (d !== mine) {
    mine = d;
    store.replace(d);
  }
});

// ── the theme ──
const dark = ref(document.documentElement.classList.contains("dark"));
const theme = new MutationObserver(() => (dark.value = document.documentElement.classList.contains("dark")));
const ink = computed(() => (dark.value ? NIGHT : PAPER));

// ── where we are looking ──
const host = ref<HTMLElement | null>(null);
const size = reactive({ w: 0, h: 0 });
const view = reactive({ x: 0, y: 0, zoom: 1 });
const at = (e: { clientX: number; clientY: number }): Point => {
  const box = host.value!.getBoundingClientRect();
  return { x: (e.clientX - box.left - view.x) / view.zoom, y: (e.clientY - box.top - view.y) / view.zoom };
};
function zoomTo(zoom: number, x = size.w / 2, y = size.h / 2): void {
  const next = Math.min(4, Math.max(0.15, zoom));
  view.x = x - ((x - view.x) / view.zoom) * next;
  view.y = y - ((y - view.y) / view.zoom) * next;
  view.zoom = next;
}
function fit(): void {
  const box = boundsOf([...now.value.shapes, ...now.value.strokes].map(boxOf));
  if (!box || !size.w) return void Object.assign(view, { x: size.w / 2, y: size.h / 2, zoom: 1 });
  // The bar below covers something.
  const [w, h] = [size.w - 80, size.h - 150];
  const zoom = Math.min(1, w / box.w, h / box.h);
  Object.assign(view, { zoom, x: size.w / 2 - (box.x + box.w / 2) * zoom, y: (size.h - 70) / 2 - (box.y + box.h / 2) * zoom });
}
function onWheel(e: WheelEvent): void {
  if (e.ctrlKey || e.metaKey) {
    const box = host.value!.getBoundingClientRect();
    zoomTo(view.zoom * Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 20 ? 0.01 : 0.002)), e.clientX - box.left, e.clientY - box.top);
    return;
  }
  view.x -= e.shiftKey ? e.deltaY : e.deltaX;
  view.y -= e.shiftKey ? 0 : e.deltaY;
}

// ── tools ──
type Tool = "pick" | "arrow" | "pen" | Kind;
const TOOLS: { id: Tool; name: string; key: string; icon: Component }[] = [
  { id: "pick", name: "Select", key: "V", icon: MousePointer2 },
  { id: "box", name: "Box", key: "B", icon: Square },
  { id: "screen", name: "Screen", key: "S", icon: AppWindow },
  { id: "person", name: "Person", key: "P", icon: User },
  { id: "database", name: "Data", key: "D", icon: Database },
  { id: "decision", name: "Choice", key: "C", icon: Diamond },
  { id: "note", name: "Note", key: "N", icon: StickyNote },
  { id: "text", name: "Text", key: "T", icon: Type },
  { id: "area", name: "Area", key: "A", icon: SquareDashed },
  { id: "arrow", name: "Arrow", key: "R", icon: MoveUpRight },
  { id: "pen", name: "Pen", key: "F", icon: PenLine },
];
const tool = ref<Tool>("pick");
const space = ref(false);
const isShape = (t: Tool): t is Kind => !["pick", "arrow", "pen"].includes(t);
const named = computed(() => size.w > 720);

// ── what the pointer is doing ──
type Doing =
  | { what: "look"; from: Point; x: number; y: number }
  | { what: "move"; from: Point; before: Drawing; ids: Set<string>; box: Box; others: Box[]; gone: boolean }
  | { what: "size"; before: Drawing; id: string; corner: Corner }
  | { what: "frame"; from: Point; to: Point; kept: Set<string> }
  | { what: "make"; kind: Kind; from: Point; to: Point }
  | { what: "join"; from: Shape; side: Side | null; to: Point; over: Shape | null; gone: boolean }
  | { what: "draw"; points: [number, number][] };
const doing = shallowRef<Doing | null>(null);
const guides = shallowRef<{ x?: number; y?: number; from: number; to: number }[]>([]);
const near = ref<string | null>(null);

const shapeAt = (p: Point): Shape | null => [...now.value.shapes].reverse().find((s) => s.kind !== "area" && holds(s, p)) ?? null;
const pullable = computed(() => {
  if (doing.value || editing.value || tool.value !== "pick") return null;
  const one = store.shapes.value.length === 1 && picked.value.size === 1 ? store.shapes.value[0]! : null;
  const s = now.value.shapes.find((o) => o.id === near.value) ?? one;
  return s && s.kind !== "area" ? s : null;
});
const DOT = 16;
const dotAt = (s: Shape, side: Side): Point => {
  const p = sidePoint(s, side);
  const by = DOT / view.zoom;
  return { x: p.x + (side === "left" ? -by : side === "right" ? by : 0), y: p.y + (side === "top" ? -by : side === "bottom" ? by : 0) };
};
const facingSide = (s: Shape, p: Point): Side => {
  const c = middle(s);
  const [dx, dy] = [(p.x - c.x) / s.w, (p.y - c.y) / s.h];
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "bottom" : "top";
};

function onDown(e: PointerEvent): void {
  if (e.button === 2) return;
  finishText();
  host.value?.focus({ preventScroll: true });
  const p = at(e);
  const on = (e.target as Element).closest<SVGElement>("[data-part]")?.dataset;
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  if (e.button === 1 || space.value) return void (doing.value = { what: "look", from: { x: e.clientX, y: e.clientY }, x: view.x, y: view.y });
  if (tool.value === "pen") return void (doing.value = { what: "draw", points: [[p.x, p.y]] });
  if (isShape(tool.value)) return void (doing.value = { what: "make", kind: tool.value, from: p, to: p });
  if (on?.part === "dot") {
    const from = now.value.shapes.find((s) => s.id === on.id)!;
    return void (doing.value = { what: "join", from, side: on.side as Side, to: p, over: null, gone: false });
  }
  if (tool.value === "arrow") {
    const from = shapeAt(p);
    if (from) doing.value = { what: "join", from, side: null, to: p, over: null, gone: false };
    return;
  }
  if (on?.part === "corner") return void (doing.value = { what: "size", before: now.value, id: on.id!, corner: on.corner as Corner });
  const id = on?.id;
  if (!id) return void (doing.value = { what: "frame", from: p, to: p, kept: e.shiftKey ? new Set(picked.value) : new Set() });
  if (e.shiftKey) {
    const next = new Set(picked.value);
    if (!next.delete(id)) next.add(id);
    store.pick(next);
  } else if (!picked.value.has(id)) store.pick([id]);
  if (on.part === "arrow" || !picked.value.has(id)) return;
  const ids = withContents(now.value, picked.value);
  const items = [...now.value.shapes, ...now.value.strokes];
  doing.value = {
    what: "move", from: p, before: now.value, ids, gone: false,
    box: boundsOf(items.filter((i) => ids.has(i.id)).map(boxOf))!,
    others: now.value.shapes.filter((s) => !ids.has(s.id)),
  };
}

function onMove(e: PointerEvent): void {
  const p = at(e);
  const d = doing.value;
  if (!d) {
    const s = now.value.shapes.find((o) => o.id === near.value);
    if (!s || !holds(s, p, (DOT + 12) / view.zoom)) near.value = shapeAt(p)?.id ?? null;
    return;
  }
  switch (d.what) {
    case "look":
      Object.assign(view, { x: d.x + e.clientX - d.from.x, y: d.y + e.clientY - d.from.y });
      break;
    case "move": {
      let [dx, dy] = [p.x - d.from.x, p.y - d.from.y];
      if (!d.gone && Math.hypot(dx, dy) * view.zoom < 4) return;
      d.gone = true;
      const free = e.altKey;
      const line = free ? null : aligned({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, d.others, 6 / view.zoom);
      guides.value = line?.lines ?? [];
      dx = line?.lines.some((l) => l.x !== undefined) ? dx + line.dx : free ? Math.round(dx) : snap(d.box.x + dx) - d.box.x;
      dy = line?.lines.some((l) => l.y !== undefined) ? dy + line.dy : free ? Math.round(dy) : snap(d.box.y + dy) - d.box.y;
      store.show(moved(d.before, d.ids, dx, dy));
      break;
    }
    case "size":
      store.show({ ...d.before, shapes: d.before.shapes.map((s) => (s.id === d.id ? pulled(s, d.corner, p) : s)) });
      break;
    case "frame": {
      doing.value = { ...d, to: p };
      const box = around(d.from, p);
      const found = [...now.value.shapes.filter((s) => (s.kind === "area" ? inside(box, s) : touch(box, s))), ...now.value.strokes.filter((s) => touch(box, boxOf(s)))];
      store.pick([...d.kept, ...found.map((s) => s.id)]);
      break;
    }
    case "make":
      doing.value = { ...d, to: p };
      break;
    case "join":
      doing.value = { ...d, to: p, over: shapeAt(p), gone: d.gone || Math.hypot(p.x - d.to.x, p.y - d.to.y) * view.zoom > 3 || !holds(d.from, p, (DOT + 14) / view.zoom) };
      break;
    case "draw":
      doing.value = { ...d, points: [...d.points, [p.x, p.y]] };
  }
}

function onUp(): void {
  const d = doing.value;
  doing.value = null;
  guides.value = [];
  if (!d) return;
  if (d.what === "move" && d.gone) store.commit(d.before);
  if (d.what === "size") store.commit(d.before);
  if (d.what === "make") {
    const box = around(d.from, d.to);
    const pulledOut = box.w * view.zoom > 12 && box.h * view.zoom > 12;
    const more = pulledOut ? { w: Math.max(40, snap(box.w)), h: Math.max(30, snap(box.h)) } : {};
    const s = newShape(now.value, d.kind, pulledOut ? middle(box) : { x: snap(d.from.x), y: snap(d.from.y) }, more);
    store.change((next) => void (d.kind === "area" ? next.shapes.unshift(s) : next.shapes.push(s)));
    tool.value = "pick";
    write(s.id);
  }
  if (d.what === "join") {
    tool.value = "pick";
    // A click on a dot, or an arrow let go on nothing, adds what comes next.
    if (d.over && d.gone && d.over.id !== d.from.id) store.change((next) => store.pick([join(next, d.from.id, d.over!.id).id]));
    else if (d.side || !d.over) {
      const kind: Kind = ["decision", "note", "text"].includes(d.from.kind) ? "box" : d.from.kind;
      const out = d.gone && !holds(d.from, d.to, 30);
      const to = out ? { x: snap(d.to.x), y: snap(d.to.y) } : beside(now.value, d.from, d.side ?? "right", SIZES[kind]);
      const s = newShape(now.value, kind, to, { colour: d.from.kind === "note" ? "plain" : d.from.colour });
      store.change((next) => {
        next.shapes.push(s);
        join(next, d.from.id, s.id);
      });
      write(s.id);
    }
  }
  if (d.what === "draw" && d.points.length > 1) store.change((next) => void next.strokes.push({ id: freeId(next, "s"), colour: "plain", points: thinned(d.points, 3 / view.zoom) }));
}

// ── writing in it ──
const editing = ref<{ id: string; before: Drawing } | null>(null);
const area = ref<HTMLTextAreaElement | null>(null);
function write(id: string, start?: string): void {
  store.pick([id]);
  editing.value = { id, before: now.value };
  if (start !== undefined) type(start);
  void nextTick(() => {
    area.value?.focus({ preventScroll: true });
    if (start === undefined) area.value?.select();
  });
}
function type(text: string): void {
  const id = editing.value?.id;
  if (!id) return;
  const first = editing.value!.before.shapes.find((s) => s.id === id);
  store.show({
    ...now.value,
    shapes: now.value.shapes.map((s) => (s.id === id ? grown({ ...s, h: first?.h ?? s.h, text }) : s)),
    arrows: now.value.arrows.map((a) => (a.id === id ? { ...a, text } : a)),
  });
}
function finishText(): void {
  const was = editing.value;
  if (!was) return;
  editing.value = null;
  // Words with nothing written are nothing.
  const s = now.value.shapes.find((o) => o.id === was.id);
  if (s?.kind === "text" && !s.text.trim()) store.show({ ...now.value, shapes: now.value.shapes.filter((o) => o.id !== s.id), arrows: now.value.arrows.filter((a) => a.from !== s.id && a.to !== s.id) });
  store.commit(was.before);
}
function onTextKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
    e.preventDefault();
    finishText();
    host.value?.focus({ preventScroll: true });
  }
}
const editBox = computed(() => {
  const id = editing.value?.id;
  const s = now.value.shapes.find((o) => o.id === id);
  if (s) {
    const a = textArea(s);
    const rows = Math.max(1, wrapped(s).length);
    return { text: s.text, x: a.x, y: a.top ? a.y : a.y + (a.h - rows * LINE) / 2, w: a.w, h: rows * LINE, font: fontOf(s.kind), align: a.align, colour: ink.value[s.colour].text };
  }
  const way = ways.value.find((w) => w.arrow.id === id);
  return way ? { text: way.arrow.text, x: way.way.middle.x - 80, y: way.way.middle.y - LINE / 2, w: 160, h: LINE * Math.max(1, linesOf(way.arrow.text, 160, fontOf("box")).length), font: fontOf("box"), align: "center" as const, colour: ink.value.plain.text } : null;
});
function onDouble(e: MouseEvent): void {
  if (tool.value !== "pick") return;
  const on = (e.target as Element).closest<SVGElement>("[data-part]")?.dataset;
  if (on?.part === "dot" || on?.part === "corner") return;
  if (on?.id && !now.value.strokes.some((s) => s.id === on.id)) return write(on.id);
  const p = at(e);
  const s = newShape(now.value, "box", { x: snap(p.x), y: snap(p.y) });
  store.change((d) => void d.shapes.push(s));
  write(s.id);
}

// ── keys ──
const mac = isMac();
function onKey(e: KeyboardEvent): void {
  if (editing.value) return;
  const mod = mac ? e.metaKey : e.ctrlKey;
  const pressed = e.key.toLowerCase();
  const take = (run: () => void): void => {
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  if (mod) {
    const runs: Record<string, () => void> = { z: () => (e.shiftKey ? store.redo() : store.undo()), y: store.redo, a: store.all, d: store.duplicate, c: store.copy, v: store.paste, x: () => (store.copy(), store.remove()), "0": fit, "=": () => zoomTo(view.zoom * 1.25), "+": () => zoomTo(view.zoom * 1.25), "-": () => zoomTo(view.zoom / 1.25) };
    if (runs[pressed] && !e.altKey) take(runs[pressed]);
    return;
  }
  if (e.altKey) return;
  const step = e.shiftKey ? 10 : 1;
  const by: Record<string, [number, number]> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
  if (by[pressed] && picked.value.size) return take(() => store.nudge(...by[pressed]!));
  if (pressed === " ") return take(() => (space.value = true));
  if (pressed === "delete" || pressed === "backspace") return take(store.remove);
  if (pressed === "escape" && (tool.value !== "pick" || picked.value.size)) return take(() => ((tool.value = "pick"), store.pick([])));
  const one = store.shapes.value.length === 1 && picked.value.size === 1 ? store.shapes.value[0]!.id : store.arrow.value?.id;
  if (pressed === "enter" && one) return take(() => write(one));
  // Writing with something picked is writing in it.
  if (one && e.key.length === 1) return take(() => write(one, e.key));
  const found = TOOLS.find((t) => t.key.toLowerCase() === pressed);
  if (found && !e.shiftKey) take(() => (tool.value = found.id));
}

// ── what is shown ──
const ways = computed(() => {
  const byId = new Map(now.value.shapes.map((s) => [s.id, s]));
  return now.value.arrows.flatMap((arrow) => {
    const [a, b] = [byId.get(arrow.from), byId.get(arrow.to)];
    return a && b ? [{ arrow, way: wayOf(arrow, a, b, now.value.arrows, now.value.shapes), lines: arrow.text.trim() ? linesOf(arrow.text, 160, fontOf("box")) : [] }] : [];
  });
});
const areas = computed(() => now.value.shapes.filter((s) => s.kind === "area").sort((a, b) => b.w * b.h - a.w * a.h));
const others = computed(() => now.value.shapes.filter((s) => s.kind !== "area"));
const rowsOf = (s: Shape): { text: string; x: number; y: number; anchor: "start" | "middle" }[] => {
  const a = textArea(s);
  const rows = wrapped(s);
  const top = a.top ? a.y : a.y + (a.h - rows.length * LINE) / 2;
  return rows.map((text, i) => ({ text, x: a.align === "left" ? a.x : a.x + a.w / 2, y: top + (i + 0.5) * LINE, anchor: a.align === "left" ? "start" : "middle" }));
};
const weight = (s: Shape): string => fontOf(s.kind).split(" ")[0]!;
const pending = computed(() => {
  const d = doing.value;
  if (d?.what !== "join" || !d.gone) return null;
  const over = d.over && d.over.id !== d.from.id ? d.over : null;
  const side = facingSide(d.from, over ? middle(over) : d.to);
  const back: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };
  return { path: curve(sidePoint(d.from, side), side, over ? sidePoint(over, back[side]) : d.to, back[side]).path, over };
});
const making = computed(() => (doing.value?.what === "make" || doing.value?.what === "frame" ? { ...around(doing.value.from, doing.value.to), dashed: doing.value.what === "make" } : null));
const held = computed(() => boundsOf([...store.shapes.value, ...now.value.strokes.filter((s) => picked.value.has(s.id))].map(boxOf)));
/** The bar of what is picked: over it, or under it when there is no room. */
const barAt = computed(() => {
  if (doing.value || editing.value || !size.w) return null;
  const way = store.arrow.value ? ways.value.find((w) => w.arrow.id === store.arrow.value!.id) : null;
  const box = held.value ?? (way ? { ...way.way.middle, w: 0, h: 0 } : null);
  if (!box) return null;
  const top = box.y * view.zoom + view.y - 62;
  const x = (box.x + box.w / 2) * view.zoom + view.x;
  const half = way ? 130 : 200;
  return { left: Math.min(size.w - half - 8, Math.max(half + 8, x)), top: top > 8 ? top : Math.min(size.h - 130, (box.y + box.h) * view.zoom + view.y + 26) };
});
const someShape = computed(() => store.shapes.value.some((s) => s.kind !== "area"));
const setArrow = (more: Partial<Arrow>): void => store.change((d) => void Object.assign(d.arrows.find((a) => a.id === store.arrow.value?.id) ?? {}, more));
const HEADS = { end: "both", both: "none", none: "end" } as const;
const cursor = computed(() => (doing.value?.what === "look" ? "grabbing" : space.value ? "grab" : tool.value === "pick" ? "default" : "crosshair"));
const key = (k: string, shift = false): string => formatChord({ mod: true, shift, key: k }, mac);

let sized: ResizeObserver | undefined;
const onSpaceUp = (e: KeyboardEvent): void => void (e.key === " " && (space.value = false));
onMounted(() => {
  theme.observe(document.documentElement, { attributeFilter: ["class"] });
  let fitted = false;
  sized = new ResizeObserver(([entry]) => {
    Object.assign(size, { w: entry!.contentRect.width, h: entry!.contentRect.height });
    if (!fitted && size.w) {
      fitted = true;
      fit();
    }
  });
  sized.observe(host.value!);
  window.addEventListener("keyup", onSpaceUp);
  // Lines are measured with the typeface once it is there.
  void document.fonts?.ready?.then(() => store.show(copyOf(now.value)));
});
onBeforeUnmount(() => {
  finishText();
  sized?.disconnect();
  theme.disconnect();
  window.removeEventListener("keyup", onSpaceUp);
});
defineExpose({ fit, finish: finishText, focus: () => host.value?.focus() });

const TOOL = "flex h-11 min-w-9 flex-col items-center justify-center gap-0.5 px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-live aria-pressed:text-[#14201A]";
const SMALL = "grid size-8 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35";
</script>

<template>
  <div ref="host" class="relative h-full min-h-0 w-full select-none overflow-hidden bg-background outline-none" tabindex="0" role="application" aria-label="Drawing" data-testid="draw-canvas" :style="{ cursor }" @keydown="onKey" @wheel.prevent="onWheel">
    <svg class="absolute inset-0 size-full touch-none" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" @pointerleave="!doing && (near = null)" @dblclick="onDouble" @contextmenu.prevent>
      <defs>
        <pattern id="dots" :width="20 * view.zoom" :height="20 * view.zoom" patternUnits="userSpaceOnUse" :x="view.x" :y="view.y"><rect v-if="view.zoom > 0.4" width="1.5" height="1.5" class="fill-border" /></pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#dots)" />
      <g :transform="`translate(${view.x} ${view.y}) scale(${view.zoom})`" stroke-linejoin="round" stroke-linecap="round" font-size="14" font-family="Schibsted Grotesk, sans-serif">
        <g v-for="s in areas" :key="s.id" data-part="shape" :data-id="s.id" data-testid="draw-area">
          <path :d="outline(s).body" :fill="ink[s.colour].fill" fill-opacity="0.45" :stroke="ink[s.colour].line" stroke-width="1.5" stroke-dasharray="6 5" pointer-events="none" />
          <path :d="outline(s).body" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke" /><rect :x="s.x" :y="s.y" :width="s.w" height="34" fill="transparent" />
          <template v-if="editing?.id !== s.id"><text v-for="(r, i) in rowsOf(s)" :key="i" :x="r.x" :y="r.y" :font-weight="weight(s)" dominant-baseline="central" :fill="ink[s.colour].text" pointer-events="none">{{ r.text }}</text></template>
        </g>

        <g v-for="{ arrow, way } in ways" :key="arrow.id" data-part="arrow" :data-id="arrow.id" data-testid="draw-arrow">
          <path :d="way.path" fill="none" stroke="transparent" :stroke-width="16 / view.zoom" pointer-events="stroke" />
          <path :d="way.path" fill="none" :stroke="picked.has(arrow.id) ? 'hsl(var(--brand))' : ink.plain.line" :stroke-width="picked.has(arrow.id) ? 2.5 : 1.5" :stroke-dasharray="arrow.dashed ? '5 5' : undefined" pointer-events="none" />
          <path :d="way.heads" :fill="picked.has(arrow.id) ? 'hsl(var(--brand))' : ink.plain.line" pointer-events="none" />
        </g>

        <g v-for="s in others" :key="s.id" data-part="shape" :data-id="s.id" data-testid="draw-shape" :class="tool === 'pick' && !space && 'cursor-move'">
          <path :d="outline(s).body" :fill="s.kind === 'text' ? 'transparent' : ink[s.colour].fill" :stroke="s.kind === 'text' ? 'none' : ink[s.colour].line" stroke-width="1.5" />
          <path v-if="outline(s).over" :d="outline(s).over" fill="none" :stroke="ink[s.colour].line" stroke-width="1.5" pointer-events="none" />
          <template v-if="editing?.id !== s.id"><text v-for="(r, i) in rowsOf(s)" :key="i" :x="r.x" :y="r.y" :text-anchor="r.anchor" :font-weight="weight(s)" dominant-baseline="central" :fill="s.kind === 'text' && s.colour !== 'plain' ? ink[s.colour].line : ink[s.colour].text" pointer-events="none">{{ r.text }}</text></template>
        </g>

        <template v-for="{ arrow, way, lines } in ways" :key="arrow.id">
          <g v-if="lines.length && editing?.id !== arrow.id" data-part="arrow" :data-id="arrow.id" font-size="12.5">
            <text v-for="(l, i) in lines" :key="i" :x="way.middle.x" :y="way.middle.y + (i - (lines.length - 1) / 2) * 17" text-anchor="middle" dominant-baseline="central" font-weight="500" :fill="ink.plain.text" stroke="hsl(var(--background))" stroke-width="6" paint-order="stroke">{{ l }}</text>
          </g>
        </template>

        <g v-for="s in now.strokes" :key="s.id" data-part="stroke" :data-id="s.id" data-testid="draw-stroke">
          <path :d="strokePath(s.points)" fill="none" stroke="transparent" :stroke-width="14 / view.zoom" pointer-events="stroke" /><path :d="strokePath(s.points)" fill="none" :stroke="ink[s.colour].line" stroke-width="2.5" pointer-events="none" />
        </g>
        <path v-if="doing?.what === 'draw'" :d="strokePath(doing.points)" fill="none" :stroke="ink.plain.line" stroke-width="2.5" />

        <g fill="none" stroke="hsl(var(--brand))" :stroke-width="1.5 / view.zoom" pointer-events="none">
          <rect v-for="s in store.shapes.value" :key="s.id" :x="s.x - 4 / view.zoom" :y="s.y - 4 / view.zoom" :width="s.w + 8 / view.zoom" :height="s.h + 8 / view.zoom" />
          <template v-for="s in now.strokes" :key="s.id"><rect v-if="picked.has(s.id)" :x="boxOf(s).x - 6" :y="boxOf(s).y - 6" :width="boxOf(s).w + 12" :height="boxOf(s).h + 12" /></template>
          <rect v-if="pending?.over" :x="pending.over.x - 5" :y="pending.over.y - 5" :width="pending.over.w + 10" :height="pending.over.h + 10" />
          <path v-if="pending" :d="pending.path" :stroke-width="2 / view.zoom" />
          <rect v-if="making" :x="making.x" :y="making.y" :width="making.w" :height="making.h" :stroke-dasharray="making.dashed ? `${5 / view.zoom}` : undefined" fill="hsl(var(--brand) / 0.07)" />
          <path v-for="(g, i) in guides" :key="i" :d="g.x !== undefined ? `M${g.x} ${g.from}V${g.to}` : `M${g.from} ${g.y}H${g.to}`" :stroke-width="1 / view.zoom" />
        </g>
        <template v-if="store.shapes.value.length === 1 && picked.size === 1 && !doing && !editing">
          <rect v-for="c in (['nw', 'ne', 'sw', 'se'] as const)" :key="c" data-part="corner" :data-id="store.shapes.value[0]!.id" :data-corner="c" :x="(c.includes('w') ? store.shapes.value[0]!.x - 4 / view.zoom : store.shapes.value[0]!.x + store.shapes.value[0]!.w + 4 / view.zoom) - 4.5 / view.zoom" :y="(c.includes('n') ? store.shapes.value[0]!.y - 4 / view.zoom : store.shapes.value[0]!.y + store.shapes.value[0]!.h + 4 / view.zoom) - 4.5 / view.zoom" :width="9 / view.zoom" :height="9 / view.zoom" fill="hsl(var(--background))" stroke="hsl(var(--brand))" :stroke-width="1.5 / view.zoom" :style="{ cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize' }" />
        </template>
        <template v-if="pullable">
          <g v-for="side in SIDES" :key="side" data-part="dot" :data-id="pullable.id" :data-side="side" data-testid="draw-dot" class="cursor-crosshair">
            <circle :cx="dotAt(pullable, side).x" :cy="dotAt(pullable, side).y" :r="11 / view.zoom" fill="transparent" /><circle :cx="dotAt(pullable, side).x" :cy="dotAt(pullable, side).y" :r="5 / view.zoom" fill="hsl(var(--live))" stroke="hsl(var(--background))" :stroke-width="1.5 / view.zoom" pointer-events="none" />
          </g>
        </template>
      </g>
    </svg>

    <textarea
      v-if="editing && editBox" ref="area" :value="editBox.text" aria-label="Text" data-testid="draw-text" spellcheck="false" class="absolute left-0 top-0 resize-none select-text overflow-hidden border-0 bg-transparent p-0 outline-none" :placeholder="editBox.align === 'center' ? '' : 'Write…'"
      :class="ways.some((w) => w.arrow.id === editing?.id) && '!bg-background'"
      :style="{ width: `${editBox.w}px`, height: `${editBox.h}px`, font: editBox.font, lineHeight: `${LINE}px`, textAlign: editBox.align, color: editBox.colour, transformOrigin: '0 0', transform: `translate(${editBox.x * view.zoom + view.x}px, ${editBox.y * view.zoom + view.y}px) scale(${view.zoom})` }"
      @input="type(($event.target as HTMLTextAreaElement).value)" @keydown="onTextKey" @blur="finishText"
    />

    <div v-if="isEmpty(now) && !doing && !editing" class="pointer-events-none absolute inset-x-0 top-[38%] px-8 text-center" data-testid="draw-empty">
      <p class="text-[17px] font-semibold">Double-click to add a box</p>
      <p class="mx-auto mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-muted-foreground">Then pull one of its dots to join it to another, or to add the next one. Everything else is in the bar below.</p>
    </div>

    <div v-if="barAt" class="absolute z-10 flex h-10 -translate-x-1/2 items-center border bg-card px-1" role="toolbar" aria-label="What is selected" data-testid="draw-picked" :style="{ left: `${barAt.left}px`, top: `${barAt.top}px` }" @pointerdown.stop @dblclick.stop>
      <template v-if="store.arrow.value">
        <button type="button" class="h-8 px-2.5 text-[13px] hover:bg-accent" @click="write(store.arrow.value.id)">{{ store.arrow.value.text ? "Change the text" : "Add a text" }}</button>
        <button type="button" :class="SMALL" aria-label="Dashed" title="Dashed" :aria-pressed="store.arrow.value.dashed" @click="setArrow({ dashed: !store.arrow.value.dashed })"><svg width="18" height="18" stroke="currentColor" stroke-width="2"><path d="M1 9h16" :stroke-dasharray="store.arrow.value.dashed ? undefined : '4 3'" /></svg></button>
        <button type="button" :class="SMALL" aria-label="Ends" title="Arrow at one end, both, or none" @click="setArrow({ heads: HEADS[store.arrow.value.heads] })"><svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M1 9h16" /><path v-if="store.arrow.value.heads !== 'none'" d="M13 5l4 4-4 4" /><path v-if="store.arrow.value.heads === 'both'" d="M5 5L1 9l4 4" /></svg></button>
        <button type="button" class="h-8 px-2.5 text-[13px] hover:bg-accent" @click="setArrow({ from: store.arrow.value.to, to: store.arrow.value.from })">Turn round</button>
      </template>
      <template v-else>
        <button v-for="c in COLOURS" :key="c" type="button" class="grid size-8 place-items-center hover:bg-accent" :aria-label="NAMES[c]" :title="NAMES[c]" @click="store.paint(c)"><span class="size-4 border-[1.5px]" :style="{ background: ink[c].fill, borderColor: ink[c].line }" /></button>
        <template v-if="someShape">
          <span class="mx-1 h-5 w-px bg-border" />
          <button v-for="t in TOOLS.filter((o) => isShape(o.id) && o.id !== 'area' && o.id !== 'text')" :key="t.id" type="button" :class="SMALL" :aria-label="`Make it: ${t.name}`" :title="t.name" :aria-pressed="store.shapes.value.every((s) => s.kind === t.id)" class="!size-7 aria-pressed:text-brand" @click="store.become(t.id as Kind)"><component :is="t.icon" class="size-3.5" /></button>
        </template>
      </template>
      <span class="mx-1 h-5 w-px bg-border" />
      <button type="button" :class="SMALL" class="hover:!text-destructive" aria-label="Delete" title="Delete" data-testid="draw-delete" @click="store.remove"><Trash2 class="size-3.5" /></button>
    </div>

    <div class="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
      <div class="pointer-events-auto flex border bg-card" @dblclick.stop>
        <button type="button" :class="SMALL" aria-label="Undo" :title="`Undo ${key('z')}`" :disabled="!store.canUndo.value" data-testid="draw-undo" @click="store.undo"><Undo2 class="size-4" /></button>
        <button type="button" :class="SMALL" aria-label="Redo" :title="`Redo ${key('z', true)}`" :disabled="!store.canRedo.value" @click="store.redo"><Redo2 class="size-4" /></button>
      </div>
      <div class="pointer-events-auto flex border bg-card" role="toolbar" aria-label="Tools" @dblclick.stop>
        <button v-for="t in TOOLS" :key="t.id" type="button" :class="[TOOL, t.id === 'arrow' && 'border-l']" :aria-pressed="tool === t.id" :aria-label="t.name" :title="`${t.name} (${t.key})`" :data-testid="`tool-${t.id}`" @click="(tool = t.id), host?.focus()"><component :is="t.icon" class="size-[18px]" /><span v-if="named" class="text-[10.5px] leading-none">{{ t.name }}</span></button>
      </div>
      <div class="pointer-events-auto flex border bg-card" @dblclick.stop>
        <button v-if="named" type="button" :class="SMALL" aria-label="Smaller" title="Smaller" @click="zoomTo(view.zoom / 1.25)"><Minus class="size-4" /></button>
        <button v-if="named" type="button" class="h-8 w-11 text-center text-xs text-muted-foreground hover:bg-accent" title="Actual size" @click="zoomTo(1)">{{ Math.round(view.zoom * 100) }}%</button>
        <button v-if="named" type="button" :class="SMALL" aria-label="Larger" title="Larger" @click="zoomTo(view.zoom * 1.25)"><Plus class="size-4" /></button>
        <button type="button" :class="SMALL" aria-label="See it all" :title="`See it all ${key('0')}`" @click="fit"><Maximize class="size-4" /></button>
      </div>
    </div>
  </div>
</template>
