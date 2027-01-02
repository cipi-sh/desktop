<script setup lang="ts">
import { Check, ChevronDown, Crosshair, Download, EyeOff, FileCode2, FileImage, FileText, LayoutGrid, Maximize, Minus, Plus, Printer, Rows3, Search, TableProperties, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

import { writeFile } from "@/areas/api/backend";
import { toBase64 } from "@/areas/toolbox/lib/encode";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Switch from "@/components/ui/Switch.vue";
import { useToast } from "@/composables/useToast";
import { pickSaveFile } from "@/ipc/client";
import { copyWithToast, toastOnError } from "@/lib/toastActions";

import { openTable, type TableTab, type Workspace } from "../workspace";
import { print, toPdf, toPng, toSvg, toSvgMarks } from "./files";
import { layout, type Spot } from "./layout";
import { boundsOf, cardMarks, picture, SCREEN, tieMarks } from "./marks";
import { cardOf, chosen, idOf, tiesOf, type Card, type Detail, type Tie } from "./model";
import { drawingOf, load, readOf } from "./store";
import { toDbml, toMermaid } from "./words";

/** The tables of a database and what ties them, drawn. With `table`, that one
 *  and those around it. */
const props = defineProps<{ ws: Workspace; database: string; table?: { schema: string; name: string } }>();

const focus = computed(() => (props.table ? idOf(props.table.schema, props.table.name) : ""));
const read = computed(() => readOf(props.ws, props.database));
const drawing = computed(() => drawingOf(props.ws, props.database, focus.value));
const o = computed(() => drawing.value.options);
watch(
  () => read.value.diagram === null && !read.value.error,
  (missing) => missing && void load(props.ws, props.database),
  { immediate: true },
);

// ── what is in it ──
const diagram = computed(() => read.value.diagram);
const every = computed(() => (diagram.value ? tiesOf(diagram.value, true) : []));
const guesses = computed(() => every.value.filter((t) => t.guess).length);
const allTies = computed(() => (o.value.guesses ? every.value : every.value.filter((t) => !t.guess)));
const shown = computed(() => (diagram.value ? chosen(diagram.value, allTies.value, o.value) : []));
const schemas = computed(() => new Set(diagram.value?.tables.map((t) => t.schema)).size > 1);
const ties = computed(() => {
  const here = new Set(shown.value.map((t) => idOf(t.schema, t.name)));
  return allTies.value.filter((t) => here.has(t.from) && here.has(t.to));
});
const moved = shallowRef<{ id: string; at: Spot } | null>(null);
const placed = computed<Card[]>(() => {
  const cards = shown.value.map((t) => cardOf(t, allTies.value, o.value.detail, schemas.value));
  const kept = o.value.places[o.value.detail] ?? {};
  const links = ties.value.map((t): [string, string] => [t.from, t.to]);
  const free = cards.filter((c) => !kept[c.id]);
  const at = layout(free, links);
  // What appears after the user moved things goes below them.
  const fixed = cards.filter((c) => kept[c.id]).map((c) => ({ ...c, x: kept[c.id]![0], y: kept[c.id]![1] }));
  const b = boundsOf(fixed);
  const [dx, dy] = fixed.length ? [b.x, b.y + b.h + 72] : [0, 0];
  return cards.map((c) => {
    const [x, y] = kept[c.id] ?? [at.get(c.id)![0] + dx, at.get(c.id)![1] + dy];
    return { ...c, x, y };
  });
});
const cards = computed(() => (moved.value ? placed.value.map((c) => (c.id === moved.value!.id ? { ...c, x: moved.value!.at[0], y: moved.value!.at[1] } : c)) : placed.value));
const byId = computed(() => new Map(cards.value.map((c) => [c.id, c])));

// ── looking around ──
const canvas = ref<HTMLElement | null>(null);
const size = ref({ w: 1, h: 1 });
const [LEAST, MOST] = [0.05, 3];
const look = computed(() => drawing.value.look ?? { x: 0, y: 0, k: 1 });
function zoom(by: number, x = size.value.w / 2, y = size.value.h / 2): void {
  const { x: ox, y: oy, k } = look.value;
  const now = Math.min(MOST, Math.max(LEAST, k * by));
  drawing.value.look = { k: now, x: x - ((x - ox) * now) / k, y: y - ((y - oy) * now) / k };
}
function pan(dx: number, dy: number): void {
  drawing.value.look = { ...look.value, x: look.value.x + dx, y: look.value.y + dy };
}
function fit(some: readonly Card[] = cards.value, most = 1): void {
  if (!some.length || size.value.w < 2) return;
  const b = boundsOf(some, 36);
  // The tools are over the top of it, and the zoom at the bottom.
  const room = { w: size.value.w, h: size.value.h - 92 };
  const k = Math.min(most, Math.max(LEAST, Math.min(room.w / b.w, room.h / b.h)));
  drawing.value.look = { k, x: (room.w - b.w * k) / 2 - b.x * k, y: 48 + (room.h - b.h * k) / 2 - b.y * k };
}
function onWheel(event: WheelEvent): void {
  event.preventDefault();
  const box = canvas.value!.getBoundingClientRect();
  if (event.ctrlKey || event.metaKey) zoom(Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.01)), event.clientX - box.left, event.clientY - box.top);
  else if (event.shiftKey && !event.deltaX) pan(-event.deltaY, 0);
  else pan(-event.deltaX, -event.deltaY);
}
/** How a Mac says that two fingers open. */
let before = 1;
function onGesture(event: Event): void {
  const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
  event.preventDefault();
  const box = canvas.value!.getBoundingClientRect();
  if (event.type === "gesturechange") zoom(scale / before, clientX - box.left, clientY - box.top);
  before = event.type === "gesturestart" ? 1 : scale;
}
let watching: ResizeObserver | null = null;
watch(canvas, (now) => {
  watching?.disconnect();
  if (!now) return;
  const measure = (): void => void (size.value = { w: now.clientWidth || 800, h: now.clientHeight || 600 });
  watching = new ResizeObserver(measure);
  watching.observe(now);
  measure();
  for (const name of ["gesturestart", "gesturechange", "gestureend"]) now.addEventListener(name, onGesture, { passive: false });
});
onBeforeUnmount(() => watching?.disconnect());
watch([() => cards.value.length > 0, () => size.value.w > 1, drawing], ([any, room]) => any && room && !drawing.value.look && fit(), { immediate: true, flush: "post" });
/** What is shown changed a lot: so does the view. */
watch(
  () => [o.value.detail, o.value.views, o.value.loose, o.value.around.join(), o.value.steps, drawing.value] as const,
  (now, old) => now[5] === old[5] && fit(),
  { flush: "post" },
);

const far = computed(() => look.value.k < 0.42);
/** Only what the window shows is drawn. */
const visible = computed(() => {
  const { x, y, k } = look.value;
  const [left, top, right, bottom] = [-x / k - 50, -y / k - 50, (size.value.w - x) / k + 50, (size.value.h - y) / k + 50];
  return cards.value.filter((c) => c.x + c.w > left && c.x < right && c.y + c.h > top && c.y < bottom);
});
const inked = new WeakMap<object, [near?: string, far?: string]>();
function inside(card: Card): string {
  // The same lines are the same object, wherever the card is.
  const kept = inked.get(card.lines) ?? inked.set(card.lines, []).get(card.lines)!;
  return (kept[far.value ? 1 : 0] ??= toSvgMarks(cardMarks(card, far.value), SCREEN));
}

// ── finding, and the one chosen ──
const words = ref("");
const finder = ref<HTMLInputElement | null>(null);
const found = computed(() => {
  const wanted = words.value.trim().toLowerCase();
  if (!wanted) return null;
  return new Set(cards.value.filter((c) => c.id.toLowerCase().includes(wanted) || c.table.columns.some((l) => l.name.toLowerCase().includes(wanted))).map((c) => c.id));
});
let nth = -1;
watch(words, () => (nth = -1));
function next(): void {
  const list = cards.value.filter((c) => found.value?.has(c.id));
  if (!list.length) return;
  nth = (nth + 1) % list.length;
  select(list[nth]!.id, true);
}
const selected = computed(() => byId.value.get(drawing.value.selected) ?? null);
const own = computed(() => ties.value.filter((t) => t.from === selected.value?.id || t.to === selected.value?.id));
const near = computed(() => (selected.value && selected.value.id !== focus.value ? new Set([selected.value.id, ...own.value.flatMap((t) => [t.from, t.to])]) : null));
const dim = (id: string): boolean => (found.value ? !found.value.has(id) : near.value ? !near.value.has(id) : false);
function select(id: string, go = false): void {
  drawing.value.selected = id;
  const card = byId.value.get(id);
  if (!go || !card) return;
  const k = Math.max(look.value.k, 0.7);
  drawing.value.look = { k, x: size.value.w / 2 - (card.x + card.w / 2) * k, y: size.value.h / 2 - (card.y + Math.min(card.h, 300) / 2) * k };
}
const markup = (list: readonly Tie[], hot: boolean): string =>
  toSvgMarks(list.flatMap((t) => tieMarks(t, byId.value.get(t.from)!, byId.value.get(t.to)!, hot)), SCREEN);
const quietTies = computed(() => markup(ties.value.filter((t) => !own.value.includes(t)), false));
const hotTies = computed(() => markup(own.value, true));
/** The ties of the one chosen, each way. */
const sides = computed(() => {
  const id = selected.value?.id;
  return [
    { label: "Points at", list: own.value.filter((t) => t.from === id).map((t) => ({ tie: t, other: t.to, by: t.key.columns.join(", ") })) },
    { label: "Pointed at by", list: own.value.filter((t) => t.to === id).map((t) => ({ tie: t, other: t.from, by: t.key.columns.join(", ") })) },
  ].filter((s) => s.list.length);
});
function open(id: string, view: TableTab["view"]): void {
  const table = byId.value.get(id)?.table;
  if (table) openTable(props.ws, table, { view });
}

// ── moving ──
function onDown(event: PointerEvent): void {
  if (event.button > 1) return;
  const id = event.button === 0 ? (event.target as Element).closest<SVGElement>("[data-card]")?.dataset["card"] : undefined;
  const card = id ? byId.value.get(id) : undefined;
  const from = { x: event.clientX, y: event.clientY, look: { ...look.value } };
  let far_ = false;
  const move = (e: PointerEvent): void => {
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    far_ ||= Math.hypot(dx, dy) > 3;
    if (!far_) return;
    if (card) moved.value = { id: card.id, at: [Math.round(card.x + dx / from.look.k), Math.round(card.y + dy / from.look.k)] };
    else drawing.value.look = { ...from.look, x: from.look.x + dx, y: from.look.y + dy };
  };
  const up = (): void => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    if (!far_) drawing.value.selected = card?.id ?? (focus.value || "");
    // From now on all of them stay where they are.
    if (moved.value) o.value.places = { ...o.value.places, [o.value.detail]: { ...(o.value.places[o.value.detail] ?? {}), ...Object.fromEntries(cards.value.map((c) => [c.id, [c.x, c.y] as Spot])) } };
    moved.value = null;
  };
  canvas.value?.focus({ preventScroll: true });
  event.preventDefault();
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
function arrange(): void {
  o.value.places = {};
  requestAnimationFrame(() => fit());
}
function onKey(event: KeyboardEvent): void {
  if (event.target !== canvas.value || ((event.metaKey || event.ctrlKey) && !"+-=0".includes(event.key))) return;
  const step = event.shiftKey ? 240 : 80;
  const keys: Record<string, () => void> = {
    ArrowLeft: () => pan(step, 0), ArrowRight: () => pan(-step, 0), ArrowUp: () => pan(0, step), ArrowDown: () => pan(0, -step),
    "+": () => zoom(1.25), "=": () => zoom(1.25), "-": () => zoom(0.8), "0": () => fit(), "1": () => zoom(1 / look.value.k),
    Escape: () => (words.value ? (words.value = "") : (drawing.value.selected = focus.value)),
    Enter: () => selected.value && open(selected.value.id, "data"),
    Delete: () => selected.value && hide(selected.value.id), Backspace: () => selected.value && hide(selected.value.id),
  };
  const run = keys[event.key];
  if (!run) return;
  event.preventDefault();
  run();
}

// ── which ones ──
const listed = computed(() => {
  const wanted = listWords.value.trim().toLowerCase();
  return (diagram.value?.tables ?? []).map((t) => ({ id: idOf(t.schema, t.name), view: t.kind !== "table" })).filter((t) => t.id.toLowerCase().includes(wanted));
});
const listWords = ref("");
const isIn = (id: string): boolean => byId.value.has(id);
function hide(id: string): void {
  if (id === focus.value) return;
  o.value.hidden = [...new Set([...o.value.hidden, id])];
  drawing.value.selected = focus.value;
}
function toggle(id: string, view: boolean): void {
  if (isIn(id)) return hide(id);
  o.value.hidden = o.value.hidden.filter((h) => h !== id);
  if (view) o.value.views = true;
  if (isIn(id)) return;
  if (o.value.around.length) o.value.around = [...o.value.around, id];
  else o.value.loose = true;
}
function showAll(yes: boolean): void {
  o.value.hidden = yes ? [] : (diagram.value?.tables ?? []).map((t) => idOf(t.schema, t.name)).filter((id) => id !== focus.value);
  if (yes && !focus.value) Object.assign(o.value, { around: [], loose: true });
}
function only(ids: readonly string[], steps: number): void {
  Object.assign(o.value, { around: [...ids], hidden: o.value.hidden.filter((h) => !ids.includes(h)), steps });
  words.value = "";
}

// ── out of here ──
const title = computed(() => focus.value || props.database || props.ws.opened?.name || "database");
const FILES = [
  { id: "png", label: "Picture", note: "PNG", icon: FileImage },
  { id: "svg", label: "Drawing", note: "SVG", icon: FileImage },
  { id: "pdf", label: "Document", note: "PDF", icon: FileText },
  { id: "mmd", label: "Mermaid", note: "for Docs and GitHub", icon: FileCode2 },
  { id: "dbml", label: "DBML", note: "for dbdiagram.io", icon: FileCode2 },
] as const;
const sheet = () => picture(cards.value, ties.value);
async function save(id: (typeof FILES)[number]["id"]): Promise<void> {
  const name = title.value.split(/[\\/]/).pop()!.replace(/[^\w.-]+/g, "-");
  const path = await pickSaveFile(`${name}-diagram.${id}`);
  if (!path) return;
  const { marks, bounds } = sheet();
  const done = await toastOnError("The file was not written", async () => {
    if (id === "png") await writeFile(path, toBase64(await toPng(marks, bounds)), true);
    else if (id === "pdf") await writeFile(path, toBase64(toPdf(marks, bounds, `${title.value}, diagram`)), true);
    else await writeFile(path, id === "svg" ? toSvg(marks, bounds, title.value) : id === "mmd" ? toMermaid(cards.value, ties.value) : toDbml(cards.value, ties.value));
  });
  if (done) useToast().success("Exported", path);
}
const copyMermaid = (): void => void copyWithToast(toMermaid(cards.value, ties.value), { title: "Copied", detail: "Paste it in a page of Docs, in a README or in an issue." });
function onPaper(readable: boolean): void {
  const { marks, bounds } = sheet();
  print(marks, bounds, title.value, readable);
}

// ── the whole, in a corner ──
const MAP = { w: 168, h: 112 };
const map = computed(() => {
  const b = boundsOf(cards.value, 40);
  const k = Math.min(MAP.w / b.w, MAP.h / b.h);
  const { x, y, k: zoomed } = look.value;
  const view = { x: -x / zoomed, y: -y / zoomed, w: size.value.w / zoomed, h: size.value.h / zoomed };
  const inView = view.x <= b.x + 40 && view.y <= b.y + 40 && view.x + view.w >= b.x + b.w - 40 && view.y + view.h >= b.y + b.h - 40;
  return { b, k, view, needed: !inView && cards.value.length > 1 };
});
function onMap(event: PointerEvent): void {
  const svg = event.currentTarget as SVGElement;
  const go = (e: PointerEvent): void => {
    const box = svg.getBoundingClientRect();
    const { b, k } = map.value;
    const [x, y] = [b.x + (e.clientX - box.left) / k, b.y + (e.clientY - box.top) / k];
    drawing.value.look = { ...look.value, x: size.value.w / 2 - x * look.value.k, y: size.value.h / 2 - y * look.value.k };
  };
  const up = (): void => {
    window.removeEventListener("pointermove", go);
    window.removeEventListener("pointerup", up);
  };
  event.preventDefault();
  go(event);
  window.addEventListener("pointermove", go);
  window.addEventListener("pointerup", up);
}

onMounted(() => drawing.value.selected && !byId.value.has(drawing.value.selected) && diagram.value && (drawing.value.selected = focus.value));
defineExpose({
  refresh: () => void load(props.ws, props.database),
  find: () => finder.value?.focus(),
});
const TOOL = "h-8 gap-1.5 border bg-card px-2.5 text-[13px] hover:bg-secondary";
</script>

<template>
  <div class="relative min-h-0 flex-1 overflow-hidden bg-background" data-testid="diagram">
    <AsyncState v-if="!diagram" :loading="!read.error" :error="read.error" pad="py-16 px-6" @retry="load(ws, database)" />
    <template v-else>
      <div ref="canvas" tabindex="0" class="absolute inset-0 cursor-grab touch-none outline-none active:cursor-grabbing" role="application" aria-label="The diagram. Arrows move it, plus and minus zoom, 0 shows all of it." @wheel="onWheel" @pointerdown="onDown" @keydown="onKey">
        <svg class="size-full font-mono" aria-hidden="true">
          <defs>
            <pattern id="diagram-dots" :width="24 * look.k" :height="24 * look.k" patternUnits="userSpaceOnUse" :patternTransform="`translate(${look.x} ${look.y})`"><circle v-if="look.k > 0.4" cx="1" cy="1" r="0.8" fill="hsl(var(--border))" /></pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#diagram-dots)" />
          <g :transform="`translate(${look.x} ${look.y}) scale(${look.k})`">
            <!-- eslint-disable-next-line vue/no-v-html -- its text is escaped in toSvgMarks -->
            <g :opacity="near || found ? 0.25 : 1" v-html="quietTies" />
            <!-- eslint-disable-next-line vue/no-v-html -- its text is escaped in toSvgMarks -->
            <g v-html="hotTies" />
            <g v-for="c in visible" :key="c.id" :data-card="c.id" :transform="`translate(${c.x} ${c.y})`" :opacity="dim(c.id) ? 0.3 : 1" class="cursor-pointer" @dblclick="open(c.id, 'structure')">
              <!-- eslint-disable-next-line vue/no-v-html -- its text is escaped in toSvgMarks -->
              <g v-html="inside(c)" />
              <rect v-if="c.id === selected?.id || found?.has(c.id)" x="-1" y="-1" :width="c.w + 2" :height="c.h + 2" fill="none" stroke="hsl(var(--live))" :stroke-width="c.id === selected?.id ? 2.5 : 1.5" />
            </g>
          </g>
        </svg>
      </div>

      <div class="pointer-events-none absolute inset-x-3 top-3 flex items-start gap-2 [&>*]:pointer-events-auto">
        <label class="flex h-8 w-[210px] min-w-[110px] shrink items-center gap-2 border bg-card px-2.5 focus-within:border-foreground/40">
          <Search class="size-3.5 shrink-0 text-faint" />
          <input ref="finder" v-model="words" class="min-w-0 flex-1 bg-transparent text-[13px] outline-none" placeholder="Table or column" aria-label="Find a table or a column" data-testid="diagram-find" @keydown.enter="next" @keydown.esc="words = ''" />
          <span v-if="found" class="font-mono text-[11px] text-faint">{{ found.size }}</span>
          <button v-if="words" type="button" aria-label="Clear" class="text-muted-foreground hover:text-foreground" @click="words = ''"><X class="size-3.5" /></button>
        </label>
        <Button v-if="found?.size" variant="ghost" :class="TOOL" title="Leave out the others" data-testid="diagram-only" @click="only([...found], 0)"><Crosshair /> Only these</Button>
        <DropdownMenu @update:open="listWords = ''">
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" :class="TOOL" data-testid="diagram-tables"><TableProperties />{{ cards.length === diagram.tables.length ? `${cards.length} tables` : `${cards.length} of ${diagram.tables.length}` }}<ChevronDown class="!size-3.5 text-faint" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="w-[290px] p-0">
            <div class="space-y-2.5 border-b p-3 text-[13px]">
              <label class="flex items-center justify-between gap-3">Views<Switch :model-value="o.views" aria-label="Views" @update:model-value="o.views = $event" /></label>
              <label v-if="!focus" class="flex items-center justify-between gap-3">Tables tied to nothing<Switch :model-value="o.loose" aria-label="Tables tied to nothing" @update:model-value="o.loose = $event" /></label>
              <label v-if="guesses" class="flex items-center justify-between gap-3"><span>Ties guessed from the names <span class="font-mono text-[11px] text-faint">{{ guesses }}</span></span><Switch :model-value="o.guesses" aria-label="Ties guessed from the names" @update:model-value="o.guesses = $event" /></label>
              <label v-if="o.around.length" class="flex items-center justify-between gap-3">Steps away<span class="flex items-center gap-1"><button type="button" class="grid size-6 place-items-center border hover:bg-secondary" aria-label="Fewer" :disabled="o.steps < 1" @click.prevent="o.steps -= 1"><Minus class="size-3" /></button><span class="w-6 text-center font-mono text-[12px]">{{ o.steps }}</span><button type="button" class="grid size-6 place-items-center border hover:bg-secondary" aria-label="More" :disabled="o.steps > 8" @click.prevent="o.steps += 1"><Plus class="size-3" /></button></span></label>
            </div>
            <div class="flex items-center gap-2 border-b px-3">
              <input v-model="listWords" class="h-9 min-w-0 flex-1 bg-transparent text-[13px] outline-none" placeholder="Choose the tables" aria-label="Choose the tables" @keydown.stop />
              <button type="button" class="text-xs text-brand hover:underline" @click="showAll(true)">All</button>
              <button type="button" class="text-xs text-brand hover:underline" @click="showAll(false)">None</button>
            </div>
            <div class="scrollbar-slim max-h-[42vh] overflow-y-auto p-1">
              <button v-for="t in listed" :key="t.id" type="button" role="checkbox" :aria-checked="isIn(t.id)" class="flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-secondary" @click="toggle(t.id, t.view)">
                <span class="grid size-4 shrink-0 place-items-center border" :class="isIn(t.id) && 'border-live bg-live text-primary-foreground'"><Check v-if="isIn(t.id)" class="size-3" /></span>
                <span class="min-w-0 flex-1 truncate font-mono text-[12px]">{{ t.id }}</span><span v-if="t.view" class="text-[11px] text-faint">view</span>
              </button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button v-if="o.around.length && !focus" variant="ghost" :class="TOOL" data-testid="diagram-all" @click="o.around = []"><X /> Show all</Button>
        <SegmentedControl :model-value="o.detail" :options="[{ value: 'all', label: 'Columns' }, { value: 'keys', label: 'Keys' }, { value: 'names', label: 'Names' }]" variant="plain" size="md" aria-label="How much of each table" class="shrink-0 bg-card" @update:model-value="o.detail = $event as Detail" />
        <span class="!pointer-events-none flex-1" />
        <Button variant="ghost" :class="[TOOL, '!px-2']" title="Arrange again" aria-label="Arrange again" @click="arrange"><LayoutGrid /></Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child><Button variant="ghost" :class="TOOL" :disabled="!cards.length" data-testid="diagram-export"><Download /><span class="max-lg:hidden">Export</span></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-[230px]">
            <DropdownMenuItem v-for="f in FILES" :key="f.id" class="text-[13px]" @select="save(f.id)"><component :is="f.icon" class="size-3.5" /><span class="flex-1">{{ f.label }}</span><span class="text-[11px] text-faint">{{ f.note }}</span></DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem class="text-[13px]" @select="copyMermaid"><FileCode2 class="size-3.5" />Copy as Mermaid</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger as-child><Button variant="ghost" :class="TOOL" :disabled="!cards.length" data-testid="diagram-print"><Printer /><span class="max-lg:hidden">Print</span></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-[230px]">
            <DropdownMenuItem class="text-[13px]" @select="onPaper(false)">On one sheet</DropdownMenuItem>
            <DropdownMenuItem class="text-[13px]" @select="onPaper(true)">Large, on more sheets to join</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <p v-if="!cards.length" class="pointer-events-none absolute inset-0 grid place-items-center text-[13px] text-muted-foreground">{{ diagram.tables.length ? "No table is chosen." : "There are no tables yet." }}</p>
      <p v-if="diagram.cut" class="absolute bottom-14 left-3 border bg-card px-3 py-1.5 text-[12px] text-muted-foreground">There are more tables than can be drawn: these are the first.</p>

      <aside v-if="selected && selected.id !== focus" class="absolute right-3 top-[52px] flex max-h-[calc(100%-180px)] w-[250px] flex-col border bg-card shadow-sm" data-testid="diagram-table">
        <div class="flex items-center gap-2 border-b px-3 py-2"><span class="min-w-0 flex-1 truncate font-mono text-[13px] font-semibold" :title="selected.id">{{ selected.id }}</span><button type="button" aria-label="Close" class="text-muted-foreground hover:text-foreground" @click="drawing.selected = focus"><X class="size-3.5" /></button></div>
        <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
          <p v-if="selected.table.comment" class="border-b px-3 py-2 text-[12.5px] text-muted-foreground">{{ selected.table.comment }}</p>
          <div v-for="s in sides" :key="s.label" class="py-1.5">
            <p class="eyebrow px-3 pb-1 pt-1">{{ s.label }}</p>
            <button v-for="t in s.list" :key="t.tie.id" type="button" class="block w-full px-3 py-1 text-left hover:bg-secondary" @click="select(t.other, true)"><span class="block truncate font-mono text-[12.5px]">{{ t.other }}</span><span class="block truncate font-mono text-[11px] text-faint">{{ t.by }}{{ t.tie.guess ? ", guessed" : "" }}</span></button>
          </div>
          <p v-if="!sides.length" class="px-3 py-2.5 text-[12.5px] text-muted-foreground">Nothing here is tied to it.</p>
        </div>
        <div class="flex gap-1 border-t p-1.5">
          <Button variant="ghost" size="sm" class="h-7 flex-1 px-1 text-[12px]" @click="open(selected.id, 'data')"><Rows3 /> Rows</Button>
          <Button variant="ghost" size="sm" class="h-7 flex-1 px-1 text-[12px]" title="Only this and those tied to it" data-testid="diagram-around" @click="only([selected.id], 1)"><Crosshair /> Around</Button>
          <Button variant="ghost" size="sm" class="h-7 w-7 px-0" title="Leave it out" aria-label="Leave it out" @click="hide(selected.id)"><EyeOff /></Button>
        </div>
      </aside>

      <div class="absolute bottom-3 left-3 flex items-center gap-3">
        <div class="flex items-center border bg-card">
          <button type="button" class="grid size-8 place-items-center hover:bg-secondary" title="Smaller (−)" aria-label="Smaller" @click="zoom(0.8)"><Minus class="size-3.5" /></button>
          <button type="button" class="h-8 w-[52px] font-mono text-[11.5px] hover:bg-secondary" title="Real size (1)" data-testid="diagram-zoom" @click="zoom(1 / look.k)">{{ Math.round(look.k * 100) }}%</button>
          <button type="button" class="grid size-8 place-items-center hover:bg-secondary" title="Larger (+)" aria-label="Larger" @click="zoom(1.25)"><Plus class="size-3.5" /></button>
          <button type="button" class="grid size-8 place-items-center border-l hover:bg-secondary" title="All of it (0)" aria-label="All of it" @click="fit()"><Maximize class="size-3.5" /></button>
        </div>
        <p class="text-[11.5px] text-faint max-xl:hidden">{{ ties.some((t) => t.guess) ? "Dashed: guessed from the names. " : "" }}?: it can be empty.</p>
      </div>
      <svg v-if="map.needed" class="absolute bottom-3 right-3 cursor-crosshair border bg-card/90" :width="map.b.w * map.k" :height="map.b.h * map.k" :viewBox="`${map.b.x} ${map.b.y} ${map.b.w} ${map.b.h}`" aria-hidden="true" data-testid="diagram-map" @pointerdown="onMap">
        <rect v-for="c in cards" :key="c.id" :x="c.x" :y="c.y" :width="c.w" :height="c.h" :fill="c.id === selected?.id ? 'hsl(var(--live))' : 'hsl(var(--faint))'" :opacity="dim(c.id) ? 0.25 : 0.6" />
        <rect :x="map.view.x" :y="map.view.y" :width="map.view.w" :height="map.view.h" fill="hsl(var(--live) / 0.12)" stroke="hsl(var(--brand))" :stroke-width="1.5 / map.k" />
      </svg>
    </template>
  </div>
</template>
