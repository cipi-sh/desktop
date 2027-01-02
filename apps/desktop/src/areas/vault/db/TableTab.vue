<script lang="ts">
/** Where each table was scrolled to when it was last on screen. */
const places = new Map<string, { top: number; left: number }>();
</script>

<script setup lang="ts">
import { ChevronLeft, ChevronRight, Download, Filter as FilterIcon, PanelRight, Plus, RefreshCw } from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";
import { copyWithToast } from "@/lib/toastActions";
import { cn } from "@/lib/utils";

import { dbCell, type Cell, type ForeignKey, type Input } from "./api";
import { ask } from "./ask";
import DataGrid from "./DataGrid.vue";
import { openDialog } from "./dialogs";
import DefinitionView from "./DefinitionView.vue";
import DiagramView from "./diagram/DiagramView.vue";
import FilterBar from "./FilterBar.vue";
import { complete } from "./filters";
import {
  addRow,
  copyAs,
  describe,
  duplicateValues,
  edit,
  inputOf,
  isCut,
  isEditable,
  nothingPending,
  rowId,
  summary,
  tableName,
  toggleDeleted,
  type CopyFormat,
} from "./grid";
import ReviewDialog from "./ReviewDialog.vue";
import RowPanel from "./RowPanel.vue";
import StructurePanel from "./StructurePanel.vue";
import {
  applyFilters,
  countRows,
  goTo,
  loadTable,
  openTable,
  PAGE_SIZES,
  placeOf,
  setPageSize,
  sortBy,
  type TableTab,
  type Workspace,
} from "./workspace";

/** A table: its rows in a grid that can be edited, its structure, its SQL. */
const props = defineProps<{ ws: Workspace; tab: TableTab }>();
const toast = useToast();

const grid = ref<InstanceType<typeof DataGrid> | null>(null);
const panel = ref<InstanceType<typeof RowPanel> | null>(null);
const bar = ref<InstanceType<typeof FilterBar> | null>(null);
const cursor = ref<{ row: number; column: number } | null>(null);
const reviewing = ref(false);

const opened = computed(() => props.ws.opened!);
const table = computed(() => props.tab.table);
const columns = computed(() => table.value?.columns ?? []);
const rows = computed(() => props.tab.page?.rows ?? []);
const ids = computed(() => (props.tab.page?.keys ?? []).map(rowId));
const editable = computed(() => !opened.value.read_only && isEditable(table.value?.key));
const whyNot = computed(() => {
  if (!table.value || editable.value) return "";
  if (opened.value.read_only) return "Read-only connection";
  if (table.value.kind !== "table") return "Views cannot be edited here";
  return "No primary key, so rows cannot be edited here";
});
const primary = computed(() => table.value?.indexes.find((i) => i.primary)?.columns ?? []);
const counts = computed(() => summary(props.tab.pending));
const filtered = computed(() => props.tab.query.filters.length > 0 || props.tab.query.raw !== "");
const filterCount = computed(() => props.tab.query.filters.length + (props.tab.query.raw ? 1 : 0));

onMounted(() => {
  const place = places.get(props.tab.id);
  if (place) void nextTick(() => grid.value?.scrollTo(place.top, place.left));
  if (!props.tab.page && !props.tab.loading && !props.tab.error) void loadTable(props.ws, props.tab, { fresh: true });
});
onBeforeUnmount(() => {
  if (grid.value) places.set(props.tab.id, { ...grid.value.position() });
});

/** Another page starts at its top; the same rows again stay where they are. */
watch(
  () => JSON.stringify(props.tab.query),
  () => {
    grid.value?.toTop();
    cursor.value = null;
  },
);

function refresh(): void {
  void loadTable(props.ws, props.tab, { fresh: true });
}

// Filters

const draftChanged = computed(() => {
  const { filters, any, raw } = props.tab.draft;
  const now = props.tab.query;
  const next = complete(filters, columns.value);
  return JSON.stringify([next, next.length > 1 && any, raw.trim()]) !== JSON.stringify([now.filters, now.filters.length > 1 && now.any, now.raw]);
});
function toggleFilters(): void {
  props.tab.draft.open = !props.tab.draft.open;
  if (props.tab.draft.open) void nextTick(() => bar.value?.focus());
}
function apply(): void {
  props.tab.draft.filters = complete(props.tab.draft.filters, columns.value);
  if (draftChanged.value || props.tab.error) applyFilters(props.ws, props.tab);
}
function clearFilters(): void {
  props.tab.draft = { open: false, filters: [], any: false, raw: "" };
  if (filtered.value) applyFilters(props.ws, props.tab);
}
function filterBy(column: string, cell: Cell): void {
  const value = inputOf(cell);
  if (value !== null && typeof value !== "string") return;
  props.tab.draft.open = true;
  props.tab.draft.filters.push({ column, op: value === null ? "null" : value === "" ? "empty" : "is", value: value ?? "" });
  apply();
}

// Values, with what is pending on top

const total = computed(() => rows.value.length + props.tab.pending.added.length);
const isNew = (row: number): boolean => row >= rows.value.length;
const idOf = (row: number): string => (isNew(row) ? props.tab.pending.added[row - rows.value.length]!.id : ids.value[row]!);
function valueAt(row: number, column: number): Cell | Input | undefined {
  const name = columns.value[column]!.name;
  if (isNew(row)) return props.tab.pending.added[row - rows.value.length]?.values[name];
  const changed = props.tab.pending.edits[ids.value[row]!]?.[name];
  return changed !== undefined ? changed : (rows.value[row]?.[column] ?? null);
}
const keyAt = (row: number): Input[] => props.tab.page!.keys[row]!;
const whole = (row: number, column: number): Promise<Cell> =>
  dbCell(placeOf(props.ws, props.tab), keyAt(row), columns.value[column]!.name);

// Changing

function onEdit(row: string, column: string, original: Cell, value: Input): void {
  props.tab.preview = false;
  props.tab.refused = null;
  const added = props.tab.pending.added.find((r) => r.id === row);
  if (!added) edit(props.tab.pending, row, column, original, value);
  else if (value !== null && typeof value === "object" && "default" in value) delete added.values[column];
  else added.values[column] = value;
}
function onRemove(list: string[]): void {
  props.tab.preview = false;
  toggleDeleted(props.tab.pending, list);
}
function insertRow(): void {
  props.tab.preview = false;
  addRow(props.tab.pending);
  void nextTick(() => {
    const first = columns.value.findIndex((c) => !c.auto && c.generated === null);
    grid.value?.focus();
    grid.value?.select(total.value - 1, Math.max(first, 0));
  });
}
async function duplicate(list: number[]): Promise<void> {
  props.tab.preview = false;
  try {
    for (const row of list) {
      const cells = columns.value.map((_, i) => valueAt(row, i));
      const full = await Promise.all(cells.map((c, i) => (c && isCut(c as Cell) ? whole(row, i) : c)));
      addRow(props.tab.pending, duplicateValues(columns.value, full.map((c) => (c === undefined ? null : c)) as Cell[]));
    }
    void nextTick(() => grid.value?.select(total.value - 1, 0));
  } catch (e) {
    toast.error("Couldn't duplicate the row", (e as IpcError).message);
  }
}
async function discard(): Promise<void> {
  const yes =
    counts.value.total < 2 ||
    (await ask({
      title: "Discard the changes?",
      body: `${describe(counts.value)}, not saved yet.`,
      confirmLabel: "Discard changes",
      tone: "danger",
    }));
  if (!yes) return;
  props.tab.pending = nothingPending();
  props.tab.refused = null;
}
function onSaved(): void {
  const text = describe(counts.value);
  props.tab.pending = nothingPending();
  props.tab.refused = null;
  toast.success(`Saved to ${props.tab.name}`, text);
  void loadTable(props.ws, props.tab, { count: true });
}

// Copying

const MOST_FETCHED = 200;
async function copy(format: CopyFormat, list: number[], picked: number[]): Promise<void> {
  const cells = list.map((row) => picked.map((column) => ({ row, column, value: valueAt(row, column) })));
  const long = cells.flat().filter((c) => c.value !== undefined && isCut(c.value as Cell));
  if (long.length > MOST_FETCHED) {
    toast.error("Too many long values to copy", "Export the table instead, or copy fewer rows.");
    return;
  }
  try {
    const fetched = new Map(await Promise.all(long.map(async (c) => [c, await whole(c.row, c.column)] as const)));
    const values = cells.map((line) => line.map((c) => (fetched.get(c) ?? c.value ?? null) as Cell));
    const text = copyAs(
      format,
      picked.map((i) => columns.value[i]!),
      values,
      { engine: opened.value.engine, table: tableName(opened.value.engine, props.tab.schema, props.tab.name) },
    );
    const what = list.length * picked.length === 1 ? "the value" : list.length === 1 ? "1 row" : `${list.length} rows`;
    await copyWithToast(text, { title: `Copied ${what}` });
  } catch (e) {
    toast.error("Couldn't copy", (e as IpcError).message);
  }
}
function follow(key: ForeignKey, row: number): void {
  const at = columns.value.findIndex((c) => c.name === key.columns[0]);
  const value = valueAt(row, at);
  if (typeof value !== "string") return;
  openTable(
    props.ws,
    { schema: key.to_schema, name: key.to_table, kind: "table" },
    { filters: [{ column: key.to_columns[0]!, op: "is", value }] },
  );
}

// The panel

const shownRow = computed(() => (cursor.value && cursor.value.row < total.value ? cursor.value.row : total.value ? 0 : null));
const panelValues = computed(() => (shownRow.value === null ? [] : columns.value.map((_, i) => valueAt(shownRow.value!, i))));
const panelChanged = computed(() => {
  if (shownRow.value === null || isNew(shownRow.value)) return columns.value.map(() => false);
  const edits = props.tab.pending.edits[idOf(shownRow.value)] ?? {};
  return columns.value.map((c) => edits[c.name] !== undefined);
});
function openPanel(): void {
  props.tab.panel = true;
  void nextTick(() => panel.value?.focus());
}
function panelEdit(column: number, value: Input): void {
  const row = shownRow.value;
  if (row === null) return;
  onEdit(idOf(row), columns.value[column]!.name, isNew(row) ? null : (rows.value[row]?.[column] ?? null), value);
}

// Footer

const range = computed(() => {
  const { offset } = props.tab.query;
  const n = (v: number): string => v.toLocaleString("en-US");
  if (!rows.value.length) return filtered.value ? "No matches" : "No rows";
  const of = props.tab.count ? ` of ${props.tab.count.capped ? "more than " : ""}${n(props.tab.count.rows)}` : "";
  return `${n(offset + 1)} to ${n(offset + rows.value.length)}${of}`;
});
const pageSizes = PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} rows` }));
const mod = (key: string): string => formatChord({ mod: true, key }, isMac());

function onKey(event: KeyboardEvent): void {
  if (!(isMac() ? event.metaKey : event.ctrlKey) || event.altKey || event.shiftKey) return;
  if (event.key.toLowerCase() === "s" && counts.value.total && props.tab.view === "data") {
    event.preventDefault();
    reviewing.value = true;
  }
}

defineExpose({
  refresh,
  /** The page's Find: the filters. */
  find: () => {
    if (props.tab.view !== "data") props.tab.view = "data";
    props.tab.draft.open = true;
    void nextTick(() => bar.value?.focus());
  },
});
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="table-tab" @keydown="onKey">
    <div class="flex h-11 shrink-0 items-center gap-1.5 border-b bg-card px-3">
      <SegmentedControl
        :model-value="tab.view"
        :options="[
          { value: 'data', label: 'Data' },
          { value: 'structure', label: 'Structure' },
          { value: 'diagram', label: 'Diagram' },
          { value: 'definition', label: 'SQL' },
        ]"
        variant="plain"
        size="md"
        aria-label="What to show"
        class="mr-1.5"
        @update:model-value="tab.view = $event as TableTab['view']"
      />
      <template v-if="tab.view === 'data'">
        <Button
          variant="ghost"
          :class="cn('h-8 gap-1.5 px-2.5 text-[13px]', tab.draft.open && 'bg-muted')"
          :aria-pressed="tab.draft.open"
          @click="toggleFilters"
        >
          <FilterIcon /> Filter
          <span v-if="filterCount" class="grid h-4 min-w-4 place-items-center bg-live px-1 font-mono text-[10px] font-semibold text-primary-foreground">{{
            filterCount
          }}</span>
        </Button>
        <Button v-if="editable" variant="ghost" class="h-8 gap-1.5 px-2.5 text-[13px]" @click="insertRow"><Plus /> Row</Button>
      </template>
      <span class="ml-auto" />
      <span v-if="whyNot" class="hidden truncate text-xs text-faint lg:inline" :title="whyNot">{{ whyNot }}</span>
      <template v-if="tab.view === 'data'">
        <Button
          variant="ghost"
          class="size-8 p-0"
          title="Export these rows"
          aria-label="Export these rows"
          @click="openDialog = { type: 'export_table', database: tab.database, table: { schema: tab.schema, name: tab.name }, query: tab.query }"
        >
          <Download />
        </Button>
        <Button variant="ghost" class="size-8 p-0" :title="`Refresh (${mod('r')})`" aria-label="Refresh" @click="refresh">
          <RefreshCw :class="tab.loading && 'animate-spin'" />
        </Button>
        <Button
          variant="ghost"
          :class="cn('size-8 p-0', tab.panel && 'bg-muted')"
          title="Show the row (Space)"
          aria-label="Show the row"
          :aria-pressed="tab.panel"
          @click="tab.panel = !tab.panel"
        >
          <PanelRight />
        </Button>
      </template>
    </div>

    <template v-if="tab.view === 'data'">
      <FilterBar
        v-if="tab.draft.open && table"
        ref="bar"
        :draft="tab.draft"
        :columns="columns"
        :changed="draftChanged"
        :active="filtered"
        @apply="apply"
        @clear="clearFilters"
      />
      <div class="relative flex min-h-0 flex-1">
        <div class="relative min-w-0 flex-1">
          <div v-if="tab.loading && tab.page" class="absolute inset-x-0 top-0 z-30 h-0.5 animate-pulse bg-live" aria-hidden="true" />
          <AsyncState
            v-if="!tab.page || tab.error"
            :loading="!tab.error"
            :error="tab.error"
            pad="py-16 px-6"
            @retry="refresh"
          />
          <template v-else>
            <DataGrid
              ref="grid"
              :label="`Rows of ${tab.name}`"
              :columns="columns"
              :rows="rows"
              :row-ids="ids"
              :pending="tab.pending"
              :editable="editable"
              :offset="tab.query.offset"
              :sort="tab.query.sort"
              sortable
              :primary="primary"
              :foreign-keys="table?.foreign_keys"
              :widths="tab.widths"
              :refused="tab.refused?.row ?? null"
              @sort="(column, add) => sortBy(ws, tab, column, add)"
              @resize="(column, width) => (tab.widths[column] = width)"
              @edit="onEdit"
              @remove="onRemove"
              @duplicate="duplicate"
              @copy="copy"
              @follow="follow"
              @filter="filterBy"
              @cursor="(row, column) => (cursor = { row, column })"
              @open="openPanel"
            />
            <div v-if="!total" class="pointer-events-none absolute inset-x-0 top-24 text-center text-[13px] text-muted-foreground">
              <p class="text-sm font-medium text-foreground">{{ filtered ? "No rows match" : "No rows yet" }}</p>
              <button v-if="filtered" type="button" class="pointer-events-auto mt-1 font-medium text-brand hover:underline" @click="clearFilters">
                Clear the filters
              </button>
              <button v-else-if="editable" type="button" class="pointer-events-auto mt-1 font-medium text-brand hover:underline" @click="insertRow">
                Add the first
              </button>
            </div>
          </template>
        </div>
        <RowPanel
          v-if="tab.panel && tab.page"
          ref="panel"
          class="w-[300px] shrink-0 border-l max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30"
          :title="shownRow === null ? 'No row' : isNew(shownRow) ? 'New row' : `Row ${(tab.query.offset + shownRow + 1).toLocaleString('en-US')}`"
          :row="shownRow === null ? '' : `${tab.query.offset}:${idOf(shownRow)}`"
          :columns="shownRow === null ? [] : columns"
          :values="panelValues"
          :changed="panelChanged"
          :active="cursor?.column ?? 0"
          :editable="editable"
          :whole="(column: number) => whole(shownRow!, column)"
          @edit="panelEdit"
          @step="(by) => grid?.select((shownRow ?? 0) + by, cursor?.column ?? 0)"
          @activate="(column) => shownRow !== null && grid?.select(shownRow, column)"
          @close="tab.panel = false"
        />
      </div>

      <div class="flex h-10 shrink-0 items-center gap-1 border-t bg-background px-3 text-[12px]" data-testid="table-footer">
        <Button
          variant="ghost"
          class="size-7 p-0"
          title="Previous page"
          aria-label="Previous page"
          :disabled="tab.query.offset === 0 || tab.loading"
          @click="goTo(ws, tab, tab.query.offset - tab.query.limit)"
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          class="size-7 p-0"
          title="Next page"
          aria-label="Next page"
          :disabled="!tab.page?.more || tab.loading"
          @click="goTo(ws, tab, tab.query.offset + tab.query.limit)"
        >
          <ChevronRight />
        </Button>
        <span class="ml-1 truncate font-mono text-muted-foreground">{{ tab.page && !tab.error ? range : "" }}</span>
        <button
          v-if="tab.count?.capped"
          type="button"
          class="ml-1 shrink-0 font-medium text-brand hover:underline disabled:opacity-50"
          :disabled="tab.counting"
          @click="countRows(ws, tab, null)"
        >
          {{ tab.counting ? "Counting" : "Count them all" }}
        </button>
        <Select
          :model-value="String(tab.query.limit)"
          :options="pageSizes"
          aria-label="Rows on a page"
          :class="cn('ml-2 h-7 w-[104px] text-[12px]', counts.total > 0 && 'max-xl:hidden')"
          @update:model-value="setPageSize(ws, tab, Number($event))"
        />
        <span class="ml-auto" />
        <template v-if="counts.total">
          <span class="flex min-w-0 items-center gap-1.5" role="status">
            <span :class="cn('size-2 shrink-0', tab.refused ? 'bg-destructive' : 'bg-warning')" aria-hidden="true" />
            <span class="truncate" :title="tab.refused?.message">{{ tab.refused ? "Not saved" : describe(counts) }}</span>
          </span>
          <Button variant="ghost" class="h-7 px-2.5 text-[12px]" @click="discard">Discard</Button>
          <Button class="h-7 px-3 text-[12px]" :title="mod('s')" @click="reviewing = true">Review and save</Button>
        </template>
      </div>
    </template>

    <StructurePanel v-else-if="tab.view === 'structure'" :ws="ws" :tab="tab" />
    <DiagramView v-else-if="tab.view === 'diagram'" :ws="ws" :database="tab.database" :table="{ schema: tab.schema, name: tab.name }" />
    <DefinitionView
      v-else
      :ws="ws"
      :database="tab.database"
      :object="{ type: 'table', schema: tab.schema, name: tab.name }"
      :name="tab.name"
    />
    <ReviewDialog v-model:open="reviewing" :ws="ws" :tab="tab" @saved="onSaved" />
  </div>
</template>
