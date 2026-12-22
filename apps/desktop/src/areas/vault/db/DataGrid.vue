<script setup lang="ts">
import { ArrowDown, ArrowUp, ArrowUpRight, KeyRound, Link2 } from "lucide-vue-next";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "reka-ui";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { cn } from "@/lib/utils";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import type { Cell, Column, ForeignKey, Input, Sort } from "./api";
import {
  guessWidths,
  inputOf,
  isCut,
  isLong,
  MIN_WIDTH,
  parsePasted,
  ROW_HEIGHT,
  shown,
  visibleRange,
  type CopyFormat,
  type NewRow,
  type Pending,
} from "./grid";

/**
 * Rows in a grid: only what is in view is drawn, so a thousand rows scroll like
 * ten. It keeps the selection and the typing; what is changed goes to the
 * owner, who also does the copying since only it can fetch long values.
 *
 * Click a cell to select it, drag or hold Shift for more, click the row number
 * for whole rows. Enter or typing edits, Delete clears cells or marks rows.
 */
export interface GridColumn extends Column {
  nullable?: boolean;
  auto?: boolean;
  generated?: string | null;
  default?: string | null;
  options?: string[];
  comment?: string;
}

const props = withDefaults(
  defineProps<{
    columns: GridColumn[];
    rows: Cell[][];
    /** Names each row in `pending`. */
    rowIds?: string[];
    pending?: Pending | null;
    editable?: boolean;
    /** The number of rows before the first. */
    offset?: number;
    sort?: Sort[];
    sortable?: boolean;
    primary?: string[];
    foreignKeys?: ForeignKey[];
    widths?: Record<string, number>;
    /** A row a save failed on. */
    refused?: string | null;
    label: string;
  }>(),
  {
    rowIds: () => [],
    pending: null,
    editable: false,
    offset: 0,
    sort: () => [],
    sortable: false,
    primary: () => [],
    foreignKeys: () => [],
    widths: () => ({}),
    refused: null,
  },
);

const emit = defineEmits<{
  sort: [column: string, add: boolean];
  resize: [column: string, width: number];
  edit: [row: string, column: string, original: Cell, value: Input];
  /** Rows to delete, or to keep after all. */
  remove: [rows: string[]];
  duplicate: [rows: number[]];
  copy: [format: CopyFormat, rows: number[], columns: number[]];
  follow: [key: ForeignKey, row: number];
  filter: [column: string, value: Cell];
  /** The cell under the cursor moved. */
  cursor: [row: number, column: number];
  /** The value needs more room than a line. */
  open: [];
}>();

const HEADER = 40;
const added = computed<NewRow[]>(() => props.pending?.added ?? []);
const total = computed(() => props.rows.length + added.value.length);
const gutter = computed(() => Math.max(40, String(props.offset + total.value).length * 7.5 + 20));

/** Stands for NULL where the browser can only hold text. */
const NULL_CHOICE = "\u0001null";
const guessed = computed(() => guessWidths(props.columns, props.rows));
const widthOf = (i: number): number => props.widths[props.columns[i]!.name] ?? guessed.value[i]!;
const offsets = computed(() => {
  const all = [0];
  props.columns.forEach((_, i) => all.push(all[i]! + widthOf(i)));
  return all;
});
const fullWidth = computed(() => gutter.value + offsets.value[offsets.value.length - 1]!);

// ── what is in view ─────────────────────────────────────────────────────────

const view = ref<HTMLElement | null>(null);
const scroll = ref({ top: 0, left: 0 });
const size = ref({ width: 900, height: 480 });
let observer: ResizeObserver | null = null;

function onScroll(): void {
  if (view.value) scroll.value = { top: view.value.scrollTop, left: view.value.scrollLeft };
}
function measure(): void {
  const el = view.value;
  if (!el?.clientHeight) return;
  const narrower = el.clientWidth < size.value.width;
  size.value = { width: el.clientWidth, height: el.clientHeight };
  if (narrower && cursor.value) reveal(cursor.value.row, cursor.value.column);
}
onMounted(() => {
  measure();
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(measure);
    observer.observe(view.value!);
  }
  window.addEventListener("pointerup", onPointerUp);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener("pointerup", onPointerUp);
});

const rowRange = computed(() => {
  const first = Math.max(0, Math.floor(scroll.value.top / ROW_HEIGHT) - 6);
  const last = Math.min(total.value, Math.ceil((scroll.value.top + size.value.height) / ROW_HEIGHT) + 6);
  return { first, last };
});
const columnRange = computed(() => visibleRange(offsets.value, scroll.value.left, size.value.width, 2));
const shownRows = computed(() => {
  const list: number[] = [];
  for (let i = rowRange.value.first; i < rowRange.value.last; i += 1) list.push(i);
  return list;
});
const shownColumns = computed(() => {
  const list: number[] = [];
  for (let i = columnRange.value.first; i < columnRange.value.last; i += 1) list.push(i);
  return list;
});

// ── values ──────────────────────────────────────────────────────────────────

const idOf = (row: number): string =>
  row < props.rows.length ? (props.rowIds[row] ?? "") : added.value[row - props.rows.length]!.id;

/** The value on screen; undefined for a new row's default. */
function valueAt(row: number, column: number): Cell | Input | undefined {
  const name = props.columns[column]!.name;
  if (row >= props.rows.length) return added.value[row - props.rows.length]?.values[name];
  const changed = props.pending?.edits[idOf(row)]?.[name];
  return changed !== undefined ? changed : (props.rows[row]?.[column] ?? null);
}
const originalAt = (row: number, column: number): Cell => props.rows[row]?.[column] ?? null;
const isNew = (row: number): boolean => row >= props.rows.length;
const isDeleted = (row: number): boolean => !!props.pending?.deleted[idOf(row)];
const isChanged = (row: number, column: number): boolean =>
  !isNew(row) && props.pending?.edits[idOf(row)]?.[props.columns[column]!.name] !== undefined;

const cells = computed(() =>
  shownRows.value.map((row) => ({
    row,
    id: idOf(row),
    fresh: isNew(row),
    deleted: isDeleted(row),
    refused: props.refused !== null && idOf(row) === props.refused,
    cells: shownColumns.value.map((column) => {
      const value = valueAt(row, column);
      const text = value === undefined ? "default" : shown(value);
      return {
        column,
        text: text.length > 400 ? text.slice(0, 400) : text,
        quiet: value === null || value === undefined || (typeof value === "object" && value !== null && "default" in value),
        empty: value === "",
        changed: isChanged(row, column),
      };
    }),
  })),
);

const numeric = (c: Column): boolean => c.kind === "integer" || c.kind === "number";
const keyOf = (name: string): ForeignKey | undefined =>
  props.foreignKeys.find((k) => k.columns.length === 1 && k.columns[0] === name);

// ── selection ───────────────────────────────────────────────────────────────

const cursor = ref<{ row: number; column: number } | null>(null);
const anchor = ref<{ row: number; column: number } | null>(null);
/** Whole rows, by number; empty while cells are selected. */
const picked = ref<Set<number>>(new Set());
let pickAnchor = 0;
let dragging: "cells" | "rows" | null = null;

const box = computed(() => {
  if (!cursor.value || picked.value.size) return null;
  const a = anchor.value ?? cursor.value;
  return {
    top: Math.min(a.row, cursor.value.row),
    bottom: Math.max(a.row, cursor.value.row),
    left: Math.min(a.column, cursor.value.column),
    right: Math.max(a.column, cursor.value.column),
  };
});

const inBox = (row: number, column: number): boolean => {
  const b = box.value;
  return picked.value.has(row) || (!!b && row >= b.top && row <= b.bottom && column >= b.left && column <= b.right);
};
const isCursor = (row: number, column: number): boolean => cursor.value?.row === row && cursor.value.column === column;

const span = (from: number, to: number): number[] =>
  Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => Math.min(from, to) + i);

function selectedRows(): number[] {
  if (picked.value.size) return [...picked.value].sort((a, b) => a - b);
  return box.value ? span(box.value.top, box.value.bottom) : [];
}
function selectedColumns(): number[] {
  if (picked.value.size || !box.value) return props.columns.map((_, i) => i);
  return span(box.value.left, box.value.right);
}

function moveTo(row: number, column: number, extend = false): void {
  if (!total.value || !props.columns.length) return;
  const next = {
    row: Math.min(Math.max(row, 0), total.value - 1),
    column: Math.min(Math.max(column, 0), props.columns.length - 1),
  };
  if (!extend) anchor.value = next;
  else anchor.value ??= cursor.value ?? next;
  cursor.value = next;
  picked.value = new Set();
  emit("cursor", next.row, next.column);
  reveal(next.row, next.column);
}

function reveal(row: number, column: number): void {
  const el = view.value;
  if (!el) return;
  const top = row * ROW_HEIGHT;
  const roomBelow = el.clientHeight - HEADER;
  if (top < el.scrollTop) el.scrollTop = top;
  else if (top + ROW_HEIGHT > el.scrollTop + roomBelow) el.scrollTop = top + ROW_HEIGHT - roomBelow;
  const left = offsets.value[column]!;
  const right = offsets.value[column + 1]!;
  const roomBeside = el.clientWidth - gutter.value;
  if (left < el.scrollLeft) el.scrollLeft = left;
  else if (right > el.scrollLeft + roomBeside) el.scrollLeft = Math.min(left, right - roomBeside);
}

function pickRow(row: number, event: MouseEvent | null): void {
  if (event?.shiftKey) picked.value = new Set(span(pickAnchor, row));
  else if (event && (event.metaKey || event.ctrlKey)) {
    const next = new Set(picked.value);
    if (!next.delete(row)) next.add(row);
    picked.value = next;
    pickAnchor = row;
  } else {
    picked.value = new Set([row]);
    pickAnchor = row;
  }
  cursor.value = { row, column: cursor.value?.column ?? 0 };
  anchor.value = cursor.value;
  emit("cursor", row, cursor.value.column);
}

function onCellDown(event: PointerEvent, row: number, column: number): void {
  if (event.button === 2) {
    if (!inBox(row, column)) moveTo(row, column);
    return;
  }
  if (event.button !== 0) return;
  commit();
  moveTo(row, column, event.shiftKey);
  dragging = "cells";
}
function onCellEnter(row: number, column: number): void {
  if (dragging === "cells" && cursor.value && !editing.value) moveTo(row, column, true);
  if (dragging === "rows") picked.value = new Set(span(pickAnchor, row));
}
function onGutterDown(event: PointerEvent, row: number): void {
  if (event.button === 2 && picked.value.has(row)) return;
  commit();
  pickRow(row, event);
  if (event.button === 0) dragging = "rows";
}
function onPointerUp(): void {
  dragging = null;
}

// ── typing ──────────────────────────────────────────────────────────────────

const editing = ref<{ row: number; column: number; text: string; first: string } | null>(null);
const field = ref<HTMLInputElement | HTMLSelectElement | null>(null);

const canEdit = (row: number, column: number): boolean =>
  props.editable && !isDeleted(row) && (props.columns[column]?.generated ?? null) === null;

const choices = computed<string[] | null>(() => {
  if (!editing.value) return null;
  const column = props.columns[editing.value.column]!;
  if (column.options?.length) return column.options;
  return column.kind === "bool" && column.type_name.startsWith("bool") ? ["true", "false"] : null;
});

function startEdit(row: number, column: number, typed: string | null = null): void {
  if (!canEdit(row, column)) return;
  const value = valueAt(row, column);
  const whole = value === undefined ? "" : typeof value === "object" && value !== null && isCut(value as Cell) ? undefined : value;
  if (whole === undefined || (typed === null && value !== undefined && isLong(value)) || props.columns[column]!.kind === "binary") {
    emit("open");
    return;
  }
  const text = typeof whole === "string" ? whole : "";
  editing.value = { row, column, text: typed ?? text, first: value === null || value === undefined ? NULL_CHOICE : text };
  void nextTick(() => {
    field.value?.focus();
    if (field.value instanceof HTMLInputElement && typed === null) field.value.select();
  });
}

function setValue(row: number, column: number, value: Input): void {
  if (!canEdit(row, column)) return;
  emit("edit", idOf(row), props.columns[column]!.name, originalAt(row, column), value);
}

/** Takes what was typed. Leaving a NULL untouched keeps it NULL. */
function commit(): void {
  const e = editing.value;
  if (!e) return;
  editing.value = null;
  if (e.text === e.first || (e.first === NULL_CHOICE && e.text === "")) return;
  const isNull = choices.value === null && e.text === "" && props.columns[e.column]!.kind !== "text";
  setValue(e.row, e.column, isNull ? null : e.text);
}
function choose(event: Event): void {
  const e = editing.value;
  if (!e) return;
  const picked = (event.target as HTMLSelectElement).value;
  editing.value = null;
  setValue(e.row, e.column, picked === NULL_CHOICE ? null : picked);
  view.value?.focus();
}

function onFieldKey(event: KeyboardEvent): void {
  if (event.isComposing) return;
  const e = editing.value;
  if (!e) return;
  if (event.key === "Escape") {
    editing.value = null;
    view.value?.focus();
  } else if (event.key === "Enter" || event.key === "Tab") {
    commit();
    view.value?.focus();
    if (event.key === "Tab") moveTo(e.row, e.column + (event.shiftKey ? -1 : 1));
    else moveTo(e.row + (event.shiftKey ? -1 : 1), e.column);
  } else return;
  event.preventDefault();
  event.stopPropagation();
}

/** Clears cells: NULL where that is allowed, else nothing at all. */
function clear(): void {
  for (const row of selectedRows()) {
    for (const column of selectedColumns()) {
      const c = props.columns[column]!;
      if (c.nullable) setValue(row, column, null);
      else if (c.kind === "text") setValue(row, column, "");
    }
  }
}
function setSelected(value: Input): void {
  for (const row of selectedRows()) for (const column of selectedColumns()) setValue(row, column, value);
}
function remove(): void {
  const rows = selectedRows().map(idOf).filter(Boolean);
  if (rows.length) emit("remove", rows);
}
function copy(format: CopyFormat): void {
  const rows = selectedRows();
  if (rows.length) emit("copy", format, rows, selectedColumns());
}

function onPaste(event: ClipboardEvent): void {
  if (editing.value || !props.editable || !cursor.value) return;
  const text = event.clipboardData?.getData("text/plain");
  if (!text) return;
  event.preventDefault();
  const pasted = parsePasted(text);
  const at = box.value ? { row: box.value.top, column: box.value.left } : cursor.value;
  if (pasted.length === 1 && pasted[0]!.length === 1) setSelected(pasted[0]![0]!);
  else pasted.forEach((line, r) => line.forEach((value, c) => {
    if (at.row + r < total.value && at.column + c < props.columns.length) setValue(at.row + r, at.column + c, value);
  }));
}

function onKey(event: KeyboardEvent): void {
  if (editing.value || event.isComposing || event.target !== view.value) return;
  const mod = isMac() ? event.metaKey : event.ctrlKey;
  const at = cursor.value ?? { row: -1, column: 0 };
  const page = Math.max(1, Math.floor((size.value.height - HEADER) / ROW_HEIGHT) - 1);
  const go = (row: number, column: number): void => moveTo(row, column, event.shiftKey);
  const keys: Record<string, () => void> = {
    ArrowDown: () => go(mod ? total.value - 1 : at.row + 1, at.column),
    ArrowUp: () => go(mod ? 0 : at.row - 1, at.column),
    ArrowRight: () => go(Math.max(at.row, 0), mod ? props.columns.length - 1 : at.column + 1),
    ArrowLeft: () => go(Math.max(at.row, 0), mod ? 0 : at.column - 1),
    PageDown: () => go(at.row + page, at.column),
    PageUp: () => go(at.row - page, at.column),
    Home: () => go(mod ? 0 : Math.max(at.row, 0), 0),
    End: () => go(mod ? total.value - 1 : Math.max(at.row, 0), props.columns.length - 1),
    Tab: () => moveTo(Math.max(at.row, 0), at.column + (event.shiftKey ? -1 : 1)),
  };
  if (keys[event.key] && !(event.key === "Tab" && !cursor.value)) keys[event.key]!();
  else if (mod && event.key.toLowerCase() === "a") {
    anchor.value = { row: 0, column: 0 };
    cursor.value = { row: total.value - 1, column: props.columns.length - 1 };
    picked.value = new Set();
  } else if (mod && event.key.toLowerCase() === "c") copy("tsv");
  else if (mod || event.altKey || event.ctrlKey || event.metaKey) return;
  else if (event.key === "Escape") {
    if (!cursor.value) return;
    cursor.value = null;
    picked.value = new Set();
  } else if (!cursor.value) return;
  else if (event.key === "Enter" || event.key === "F2") startEdit(at.row, at.column);
  else if (event.key === " ") emit("open");
  else if (event.key === "Backspace" || event.key === "Delete") {
    if (!props.editable) return;
    if (picked.value.size) remove();
    else clear();
  } else if (event.key.length === 1 && props.editable) startEdit(at.row, at.column, event.key);
  else return;
  event.preventDefault();
}

// ── columns' widths ─────────────────────────────────────────────────────────

function onResizeDown(event: PointerEvent, column: number): void {
  const from = event.clientX;
  const width = widthOf(column);
  const name = props.columns[column]!.name;
  const move = (e: PointerEvent): void => emit("resize", name, Math.max(MIN_WIDTH, Math.round(width + e.clientX - from)));
  const up = (): void => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}
function fit(column: number): void {
  let longest = props.columns[column]!.name.length + 4;
  for (const row of props.rows) longest = Math.max(longest, shown(row[column] ?? null).length);
  emit("resize", props.columns[column]!.name, Math.round(Math.min(longest * 7.25 + 22, 900)));
}

const sortOf = (name: string): { descending: boolean; place: number } | null => {
  const at = props.sort.findIndex((s) => s.column === name);
  return at < 0 ? null : { descending: props.sort[at]!.descending, place: props.sort.length > 1 ? at + 1 : 0 };
};

watch(
  () => props.rows,
  () => {
    editing.value = null;
    if (cursor.value && cursor.value.row >= total.value) {
      cursor.value = null;
      picked.value = new Set();
    }
  },
);

const under = computed(() => (cursor.value ? { ...cursor.value, name: props.columns[cursor.value.column]?.name ?? "" } : null));
const follow = (row: number, name: string): void => {
  const key = keyOf(name);
  if (key) emit("follow", key, row);
};
const hint = (key: string): string => formatChord({ mod: true, key }, isMac());

const MENU = "z-[60] min-w-[12rem] overflow-hidden border bg-popover p-1 text-popover-foreground";
const ITEM =
  "flex cursor-default select-none items-center gap-2 px-2 py-1.5 text-[13px] outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-50";

defineExpose({
  focus: () => view.value?.focus(),
  /** Selects a cell and brings it into view. */
  select: (row: number, column: number) => moveTo(row, column),
  selectedRows,
  toTop: () => view.value?.scrollTo({ top: 0 }),
  scrollTo: (top: number, left: number) => view.value?.scrollTo({ top, left }),
  position: () => scroll.value,
});
</script>

<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child :disabled="!total">
      <div
        ref="view"
        role="grid"
        tabindex="0"
        :aria-label="label"
        :aria-rowcount="total"
        :aria-colcount="columns.length"
        class="relative h-full min-h-0 overflow-auto bg-card font-mono text-[12px] outline-none focus-visible:outline-none"
        data-testid="grid"
        @scroll.passive="onScroll"
        @keydown="onKey"
        @paste="onPaste"
      >
        <div :style="{ width: `${fullWidth}px`, minWidth: '100%' }">
          <div
            role="row"
            class="sticky top-0 z-20 border-b bg-background"
            :style="{ height: `${HEADER}px`, width: `${fullWidth}px`, minWidth: '100%' }"
          >
            <div class="sticky left-0 z-10 h-full border-r bg-background" :style="{ width: `${gutter}px` }" />
            <div
              v-for="i in shownColumns"
              :key="i"
              role="columnheader"
              :aria-sort="sortOf(columns[i]!.name) ? (sortOf(columns[i]!.name)!.descending ? 'descending' : 'ascending') : undefined"
              class="group absolute top-0 h-full border-r"
              :style="{ left: `${gutter + offsets[i]!}px`, width: `${widthOf(i)}px` }"
            >
              <component
                :is="sortable ? 'button' : 'div'"
                :type="sortable ? 'button' : undefined"
                :class="cn('flex h-full w-full min-w-0 flex-col justify-center px-2.5 text-left', sortable && 'transition-colors hover:bg-muted')"
                :title="[columns[i]!.type_name, columns[i]!.comment].filter(Boolean).join(' · ')"
                tabindex="-1"
                @click="sortable && emit('sort', columns[i]!.name, $event.shiftKey)"
              >
                <span class="flex min-w-0 items-center gap-1 leading-4">
                  <KeyRound v-if="primary.includes(columns[i]!.name)" class="size-3 shrink-0 text-brand" aria-label="Primary key" />
                  <Link2 v-else-if="keyOf(columns[i]!.name)" class="size-3 shrink-0 text-faint" aria-label="Foreign key" />
                  <span class="truncate font-semibold">{{ columns[i]!.name }}</span>
                  <template v-if="sortOf(columns[i]!.name)">
                    <component :is="sortOf(columns[i]!.name)!.descending ? ArrowDown : ArrowUp" class="ml-auto size-3 shrink-0 text-brand" />
                    <span v-if="sortOf(columns[i]!.name)!.place" class="text-[10px] text-brand">{{ sortOf(columns[i]!.name)!.place }}</span>
                  </template>
                </span>
                <span class="truncate text-[10.5px] leading-[14px] text-faint">{{ columns[i]!.type_name }}</span>
              </component>
              <span
                class="absolute -right-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize hover:bg-brand/40"
                aria-hidden="true"
                @pointerdown.stop.prevent="onResizeDown($event, i)"
                @dblclick.stop="fit(i)"
              />
            </div>
          </div>

          <div class="relative" :style="{ height: `${total * ROW_HEIGHT}px` }">
            <div
              v-for="r in cells"
              :key="r.row"
              role="row"
              :aria-rowindex="r.row + 1"
              :data-row="r.row"
              :class="
                cn(
                  'absolute left-0 border-b border-border/60',
                  r.fresh && 'bg-live/10',
                  r.deleted && 'bg-destructive/10 text-muted-foreground line-through decoration-destructive/70',
                )
              "
              :style="{ top: `${r.row * ROW_HEIGHT}px`, height: `${ROW_HEIGHT}px`, width: `${fullWidth}px`, minWidth: '100%' }"
            >
              <div
                :class="
                  cn(
                    'sticky left-0 z-[5] flex h-full cursor-default select-none items-center justify-end border-r bg-background px-2 text-[11px] text-faint',
                    picked.has(r.row) && 'bg-selected font-semibold text-foreground',
                    r.refused && 'bg-destructive text-destructive-foreground',
                  )
                "
                :style="{ width: `${gutter}px` }"
                @pointerdown="onGutterDown($event, r.row)"
                @pointerenter="onCellEnter(r.row, 0)"
              >
                {{ r.fresh ? "new" : offset + r.row + 1 }}
              </div>
              <div
                v-for="c in r.cells"
                :key="c.column"
                role="gridcell"
                :aria-selected="inBox(r.row, c.column)"
                :data-cell="columns[c.column]!.name"
                :class="
                  cn(
                    'group/cell absolute top-0 flex h-full cursor-default select-none items-center overflow-hidden whitespace-pre border-r border-border/60 px-2.5',
                    numeric(columns[c.column]!) && 'justify-end',
                    c.changed && !r.deleted && 'bg-warning/15',
                    inBox(r.row, c.column) && 'bg-selected',
                    isCursor(r.row, c.column) && 'z-[1] outline outline-2 -outline-offset-2 outline-brand',
                    c.quiet && 'italic text-faint',
                  )
                "
                :style="{ left: `${gutter + offsets[c.column]!}px`, width: `${widthOf(c.column)}px` }"
                @pointerdown="onCellDown($event, r.row, c.column)"
                @pointerenter="onCellEnter(r.row, c.column)"
                @dblclick="editable ? startEdit(r.row, c.column) : emit('open')"
              >
                <span v-if="c.empty" class="text-faint/70">empty</span>
                <span v-else class="truncate">{{ c.text }}</span>
                <button
                  v-if="keyOf(columns[c.column]!.name) && !c.quiet"
                  type="button"
                  tabindex="-1"
                  class="absolute right-0.5 top-1/2 hidden size-5 -translate-y-1/2 place-items-center border bg-card text-muted-foreground hover:text-brand group-hover/cell:grid"
                  :title="`Open the row in ${keyOf(columns[c.column]!.name)!.to_table}`"
                  @pointerdown.stop
                  @click.stop="follow(r.row, columns[c.column]!.name)"
                >
                  <ArrowUpRight class="size-3" />
                </button>
              </div>
            </div>

            <div
              v-if="editing"
              class="absolute z-10"
              :style="{
                top: `${editing.row * ROW_HEIGHT - 1}px`,
                left: `${gutter + offsets[editing.column]!}px`,
                width: `${Math.max(widthOf(editing.column), 140)}px`,
                height: `${ROW_HEIGHT + 1}px`,
              }"
            >
              <select
                v-if="choices"
                ref="field"
                class="select-arrow h-full w-full appearance-none border-2 border-brand bg-card px-2 font-mono text-[12px] outline-none"
                :value="editing.first"
                aria-label="Value"
                @change="choose"
                @keydown="onFieldKey"
                @blur="editing = null"
              >
                <option v-if="columns[editing.column]!.nullable || editing.first === NULL_CHOICE" :value="NULL_CHOICE">NULL</option>
                <option v-for="o in choices" :key="o" :value="o">{{ o }}</option>
              </select>
              <input
                v-else
                ref="field"
                v-model="editing.text"
                class="h-full w-full border-2 border-brand bg-card px-2 font-mono text-[12px] outline-none"
                :class="numeric(columns[editing.column]!) && 'text-right'"
                :placeholder="editing.first === NULL_CHOICE ? 'NULL' : ''"
                aria-label="Value"
                spellcheck="false"
                autocomplete="off"
                @keydown="onFieldKey"
                @blur="commit"
              />
            </div>
          </div>
        </div>
      </div>
    </ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent v-if="under" :class="MENU" data-testid="grid-menu">
        <ContextMenuItem :class="ITEM" @select="copy('tsv')">
          Copy <span class="ml-auto pl-6 text-[11px] text-faint">{{ hint("c") }}</span>
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger :class="ITEM">Copy as <span class="ml-auto pl-6 text-faint">›</span></ContextMenuSubTrigger>
          <ContextMenuPortal>
            <ContextMenuSubContent :class="MENU">
              <ContextMenuItem :class="ITEM" @select="copy('csv')">CSV with names</ContextMenuItem>
              <ContextMenuItem :class="ITEM" @select="copy('json')">JSON</ContextMenuItem>
              <ContextMenuItem :class="ITEM" @select="copy('insert')">SQL INSERT</ContextMenuItem>
              <ContextMenuItem :class="ITEM" @select="copy('markdown')">Markdown table</ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuPortal>
        </ContextMenuSub>
        <ContextMenuItem :class="ITEM" @select="emit('open')">
          Show the row <span class="ml-auto pl-6 text-[11px] text-faint">Space</span>
        </ContextMenuItem>
        <ContextMenuItem v-if="keyOf(under.name)" :class="ITEM" @select="follow(under.row, under.name)">
          Open in {{ keyOf(under.name)!.to_table }}
        </ContextMenuItem>
        <template v-if="sortable">
          <ContextMenuItem
            v-if="!isNew(under.row) && inputOf(originalAt(under.row, under.column)) !== undefined"
            :class="ITEM"
            @select="emit('filter', under.name, originalAt(under.row, under.column))"
          >
            Filter by this value
          </ContextMenuItem>
        </template>
        <template v-if="editable">
          <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
          <ContextMenuItem v-if="canEdit(under.row, under.column)" :class="ITEM" @select="startEdit(under.row, under.column)">
            Edit <span class="ml-auto pl-6 text-[11px] text-faint">Enter</span>
          </ContextMenuItem>
          <ContextMenuItem v-if="columns[under.column]!.nullable" :class="ITEM" @select="setSelected(null)">Set to NULL</ContextMenuItem>
          <ContextMenuItem
            v-if="columns[under.column]!.default || columns[under.column]!.auto"
            :class="ITEM"
            @select="setSelected({ default: true })"
          >
            Set to the default
          </ContextMenuItem>
          <ContextMenuItem :class="ITEM" @select="emit('duplicate', selectedRows())">
            Duplicate {{ selectedRows().length === 1 ? "row" : `${selectedRows().length} rows` }}
          </ContextMenuItem>
          <ContextMenuItem :class="cn(ITEM, 'text-destructive')" @select="remove">
            {{ selectedRows().every(isDeleted) ? "Keep" : "Delete" }}
            {{ selectedRows().length === 1 ? "row" : `${selectedRows().length} rows` }}
          </ContextMenuItem>
        </template>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
