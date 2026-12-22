<script setup lang="ts">
import {
  ChevronRight,
  Eye,
  FileCode2,
  FunctionSquare,
  Link2,
  RefreshCw,
  Search,
  Table2,
  X,
  Zap,
} from "lucide-vue-next";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "reka-ui";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, type Component } from "vue";

import Button from "@/components/ui/Button.vue";
import Combobox from "@/components/ui/Combobox.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { copyWithToast } from "@/lib/toastActions";
import { cn, humaniseBytes } from "@/lib/utils";

import type { TableEntry } from "./api";
import { applyAndTell, dropTable, kindLabel } from "./changes";
import { openDialog } from "./dialogs";
import { easyName, tableName } from "./grid";
import { deleteQuery, queriesOf } from "./queries";
import { shortCount, treeRows, type TreeRow } from "./tree";
import {
  activeTab,
  chooseDatabase,
  loadObjects,
  openDefinition,
  openQuery,
  openSaved,
  openTable,
  newQuery,
  type Workspace,
} from "./workspace";

/** What a database holds. A click looks at a table, a double click keeps it
 *  open; the arrows and Enter do the same from the filter. */
const props = defineProps<{ ws: Workspace }>();

const ROW = 26;
const engine = computed(() => props.ws.opened!.engine);
const readOnly = computed(() => props.ws.opened!.read_only);
const oneFile = computed(() => engine.value === "sqlite" && props.ws.databases.length < 2);

const databases = computed(() => {
  const list = props.ws.databases.map((d) => ({
    value: d.name,
    label: d.name,
    sublabel: d.size !== null ? humaniseBytes(d.size) : d.system ? "system" : "",
    system: d.system,
  }));
  list.sort((a, b) => Number(a.system) - Number(b.system));
  if (props.ws.database && !list.some((d) => d.value === props.ws.database)) {
    list.unshift({ value: props.ws.database, label: props.ws.database, sublabel: "", system: false });
  }
  return list;
});

const queries = computed(() => queriesOf(props.ws.id));
const rows = computed(() => treeRows(props.ws.objects, queries.value, props.ws.filter, props.ws.folded));

// What is in view

const list = ref<HTMLElement | null>(null);
const top = ref(0);
const height = ref(600);
let observer: ResizeObserver | null = null;
onMounted(() => {
  if (typeof ResizeObserver === "undefined" || !list.value) return;
  observer = new ResizeObserver(() => {
    if (list.value?.clientHeight) height.value = list.value.clientHeight;
  });
  observer.observe(list.value);
});
onBeforeUnmount(() => observer?.disconnect());
const first = computed(() => Math.max(0, Math.floor(top.value / ROW) - 8));
const windowed = computed(() =>
  rows.value
    .slice(first.value, Math.ceil((top.value + height.value) / ROW) + 8)
    .map((row, i) => ({ row, at: first.value + i })),
);

// Selection

const current = ref<string | null>(null);
const active = computed(() => {
  const tab = activeTab(props.ws);
  if (tab?.kind === "table" && tab.database === props.ws.database) return `table:${tab.schema}.${tab.name}`;
  if (tab?.kind === "query" && tab.saved) return `query:${tab.saved.id}`;
  return null;
});

function fold(id: string): void {
  props.ws.folded = props.ws.folded.includes(id) ? props.ws.folded.filter((f) => f !== id) : [...props.ws.folded, id];
}

function activate(row: TreeRow, keep: boolean): void {
  current.value = row.id;
  if (row.kind === "group") fold(row.id);
  else if (row.kind === "table") openTable(props.ws, row.table, { preview: !keep });
  else if (row.kind === "query") openSaved(props.ws, row.query);
  else if (row.kind === "routine") {
    const { schema, name, kind, arguments: args } = row.routine;
    openDefinition(props.ws, { type: "routine", schema, name, kind, arguments: args }, name);
  } else {
    const { schema, table, name } = row.trigger;
    openDefinition(props.ws, { type: "trigger", schema, table, name }, name);
  }
}

function step(by: number): void {
  if (!rows.value.length) return;
  const at = rows.value.findIndex((r) => r.id === current.value);
  const next = Math.min(Math.max(at < 0 ? (by > 0 ? 0 : rows.value.length - 1) : at + by, 0), rows.value.length - 1);
  current.value = rows.value[next]!.id;
  const el = list.value;
  if (!el) return;
  if (next * ROW < el.scrollTop) el.scrollTop = next * ROW;
  else if ((next + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (next + 1) * ROW - el.clientHeight;
}

function onKey(event: KeyboardEvent): void {
  if (event.isComposing) return;
  const row = rows.value.find((r) => r.id === current.value);
  if (event.key === "ArrowDown") step(1);
  else if (event.key === "ArrowUp") step(-1);
  else if (event.key === "Enter") {
    const target = row ?? rows.value.find((r) => r.kind !== "group");
    if (target) activate(target, true);
  } else if (event.key === "Escape" && props.ws.filter) props.ws.filter = "";
  else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && row?.kind === "group" && !props.ws.filter) {
    if (row.folded === (event.key === "ArrowRight")) fold(row.id);
  } else return;
  event.preventDefault();
}

const field = ref<HTMLInputElement | null>(null);
defineExpose({
  focus: () => {
    field.value?.focus();
    field.value?.select();
  },
});

function onFilter(event: Event): void {
  props.ws.filter = (event.target as HTMLInputElement).value;
  current.value = null;
  void nextTick(() => list.value?.scrollTo?.({ top: 0 }));
}

// Looks

const ICONS: Record<Exclude<TreeRow["kind"], "group">, Component> = {
  table: Table2,
  routine: FunctionSquare,
  trigger: Zap,
  query: FileCode2,
};
function iconOf(row: TreeRow): Component {
  if (row.kind === "group") return ChevronRight;
  if (row.kind === "table" && row.table.kind === "foreign") return Link2;
  if (row.kind === "table" && row.table.kind !== "table") return Eye;
  return ICONS[row.kind];
}
function labelOf(row: TreeRow): string {
  if (row.kind === "table") return row.table.name;
  if (row.kind === "query") return row.query.name;
  return row.label;
}
function hintOf(row: TreeRow): string {
  if (row.kind === "table") {
    const { table: t } = row;
    const size = t.size !== null ? humaniseBytes(t.size) : "";
    const count = t.rows !== null ? `about ${t.rows.toLocaleString("en-US")} rows` : "";
    return [`${t.name}, ${kindLabel(t.kind)}`, count, size, t.comment].filter(Boolean).join(" · ");
  }
  if (row.kind === "trigger") return `${row.trigger.name}, ${row.trigger.timing} on ${row.trigger.table}`;
  if (row.kind === "routine") return `${row.routine.name}(${row.routine.arguments}), ${row.routine.kind}`;
  if (row.kind === "query") return row.query.connection_id === null ? `${row.query.name}, for every connection` : row.query.name;
  return row.label;
}

// The menu

const menuRow = ref<TreeRow | null>(null);
function onMenu(event: MouseEvent): void {
  const id = (event.target as HTMLElement).closest<HTMLElement>("[data-tree]")?.dataset["tree"];
  menuRow.value = rows.value.find((r) => r.id === id) ?? null;
  if (menuRow.value) current.value = menuRow.value.id;
}
function selectFrom(table: TableEntry): void {
  const name = tableName(engine.value, table.schema, table.name, easyName);
  openQuery(props.ws, { text: `SELECT *\nFROM ${name}\nLIMIT 100;\n` });
}
const database = computed(() => props.ws.database);

const MENU = "z-[60] min-w-[12rem] overflow-hidden border bg-popover p-1 text-popover-foreground";
const ITEM =
  "flex cursor-default select-none items-center gap-2 px-2 py-1.5 text-[13px] outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-50";
const LINE = "-mx-1 my-1 h-px bg-border";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="schema-tree">
    <div class="space-y-2 border-b p-2">
      <Combobox
        v-if="!oneFile"
        :model-value="ws.database || null"
        :options="databases"
        placeholder="Choose a database"
        search-placeholder="Find a database"
        empty-text="No database with this name"
        aria-label="Database"
        @update:model-value="$event && chooseDatabase(ws, $event)"
      />
      <div class="relative">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <input
          ref="field"
          :value="ws.filter"
          class="h-8 w-full border border-input bg-card pl-8 pr-8 text-[13px] outline-none placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring"
          placeholder="Filter"
          aria-label="Filter tables, views and queries"
          spellcheck="false"
          autocomplete="off"
          @input="onFilter"
          @keydown="onKey"
        />
        <button
          v-if="ws.filter"
          type="button"
          class="absolute right-0 top-0 grid size-8 place-items-center text-muted-foreground hover:text-foreground"
          aria-label="Clear the filter"
          @click="ws.filter = ''"
        >
          <X class="size-3.5" />
        </button>
        <button
          v-else
          type="button"
          class="absolute right-0 top-0 grid size-8 place-items-center text-faint hover:text-foreground"
          title="Read the structure again"
          aria-label="Read the structure again"
          @click="loadObjects(ws)"
        >
          <RefreshCw :class="cn('size-3.5', ws.loadingObjects && 'animate-spin')" />
        </button>
      </div>
    </div>

    <ContextMenuRoot>
      <ContextMenuTrigger as-child>
        <div
          ref="list"
          class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-1 outline-none"
          tabindex="0"
          role="tree"
          aria-label="Tables, views and queries"
          @scroll.passive="top = list?.scrollTop ?? 0"
          @keydown="onKey"
          @contextmenu.capture="onMenu"
        >
          <div v-if="ws.objectsError" class="px-3 py-4 text-[13px]">
            <p class="font-medium">The tables could not be listed</p>
            <p class="selectable mt-1 break-words text-xs leading-relaxed text-muted-foreground">{{ ws.objectsError }}</p>
            <Button variant="outline" size="sm" class="mt-3" @click="loadObjects(ws)">Try again</Button>
          </div>
          <div v-else-if="!ws.objects && ws.loadingObjects" class="flex justify-center py-8"><Spinner class="size-4" /></div>
          <p v-else-if="!ws.database && !oneFile" class="px-3 py-4 text-[13px] text-muted-foreground">
            Choose a database to see its tables.
          </p>
          <template v-else>
            <div v-if="ws.objects && !ws.objects.tables.length && !ws.filter" class="px-3 py-4 text-[13px] text-muted-foreground">
              No tables yet.
              <button
                v-if="!readOnly"
                type="button"
                class="font-medium text-brand hover:underline"
                @click="openDialog = { type: 'create_table', database }"
              >
                Create one
              </button>
            </div>
            <p v-else-if="ws.filter && !rows.length" class="px-3 py-4 text-[13px] text-muted-foreground">
              Nothing has “{{ ws.filter }}” in its name.
            </p>
            <div class="relative" :style="{ height: `${rows.length * ROW}px` }">
              <button
                v-for="{ row, at } in windowed"
                :key="row.id"
                type="button"
                tabindex="-1"
                role="treeitem"
                :data-tree="row.id"
                :aria-expanded="row.kind === 'group' ? !row.folded : undefined"
                :aria-selected="row.id === active"
                :title="hintOf(row)"
                :class="
                  cn(
                    'absolute inset-x-0 flex items-center gap-2 pr-2.5 text-left text-[13px]',
                    row.kind === 'group' ? 'pl-2 text-faint hover:text-foreground' : 'pl-3 hover:bg-muted',
                    row.id === active && 'bg-selected font-medium hover:bg-selected',
                    row.id === current && 'outline outline-1 -outline-offset-1 outline-brand/50',
                  )
                "
                :style="{ top: `${at * ROW}px`, height: `${ROW}px` }"
                @click="activate(row, false)"
                @dblclick="row.kind !== 'group' && activate(row, true)"
              >
                <component
                  :is="iconOf(row)"
                  :class="cn('size-3.5 shrink-0 text-faint', row.kind === 'group' && !row.folded && 'rotate-90', row.id === active && 'text-brand')"
                  aria-hidden="true"
                />
                <span
                  v-if="row.kind === 'group'"
                  :class="cn('truncate text-[11px] font-semibold', row.mono ? 'font-mono' : 'uppercase tracking-[0.6px]')"
                  >{{ row.label }}</span
                >
                <span v-else :class="cn('truncate', row.kind !== 'query' && 'font-mono text-[12.5px]')">{{ labelOf(row) }}</span>
                <span v-if="row.kind === 'group'" class="ml-auto font-mono text-[11px]">{{ row.count }}</span>
                <span v-else-if="row.kind === 'table' && row.table.rows !== null" class="ml-auto shrink-0 font-mono text-[11px] font-normal text-faint">
                  {{ shortCount(row.table.rows) }}
                </span>
              </button>
            </div>
          </template>
        </div>
      </ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent v-if="menuRow && menuRow.kind !== 'group'" :class="MENU" data-testid="tree-menu">
          <template v-if="menuRow.kind === 'table'">
            <ContextMenuItem :class="ITEM" @select="activate(menuRow, true)">Open</ContextMenuItem>
            <ContextMenuItem :class="ITEM" @select="openTable(ws, menuRow.table, { view: 'structure' })">Structure</ContextMenuItem>
            <ContextMenuItem :class="ITEM" @select="selectFrom(menuRow.table)">New query on it</ContextMenuItem>
            <ContextMenuItem :class="ITEM" @select="copyWithToast(menuRow.table.name, { title: 'Copied the name' })">
              Copy the name
            </ContextMenuItem>
            <ContextMenuSeparator :class="LINE" />
            <ContextMenuItem
              :class="ITEM"
              @select="openDialog = { type: 'export_table', database, table: menuRow.table, query: newQuery() }"
            >
              Export
            </ContextMenuItem>
            <template v-if="!readOnly && menuRow.table.kind === 'table'">
              <ContextMenuItem :class="ITEM" @select="openDialog = { type: 'import', database, table: menuRow.table }">
                Import a CSV
              </ContextMenuItem>
              <ContextMenuItem :class="ITEM" @select="openDialog = { type: 'rename_table', database, table: menuRow.table }">
                Rename
              </ContextMenuItem>
            </template>
            <template v-if="!readOnly && menuRow.table.kind !== 'foreign'">
              <ContextMenuSeparator :class="LINE" />
              <ContextMenuItem
                v-if="menuRow.table.kind === 'table'"
                :class="cn(ITEM, 'text-destructive')"
                @select="applyAndTell(ws, database, { type: 'truncate', schema: menuRow.table.schema, name: menuRow.table.name })"
              >
                Delete every row
              </ContextMenuItem>
              <ContextMenuItem :class="cn(ITEM, 'text-destructive')" @select="dropTable(ws, menuRow.table)">
                Drop the {{ kindLabel(menuRow.table.kind) }}
              </ContextMenuItem>
            </template>
          </template>
          <template v-else-if="menuRow.kind === 'query'">
            <ContextMenuItem :class="ITEM" @select="activate(menuRow, true)">Open</ContextMenuItem>
            <ContextMenuItem :class="ITEM" @select="copyWithToast(menuRow.query.text, { title: 'Copied the query' })">
              Copy the SQL
            </ContextMenuItem>
            <ContextMenuSeparator :class="LINE" />
            <ContextMenuItem :class="cn(ITEM, 'text-destructive')" @select="deleteQuery(ws, menuRow.query)">Delete</ContextMenuItem>
          </template>
          <template v-else>
            <ContextMenuItem :class="ITEM" @select="activate(menuRow, true)">Show its definition</ContextMenuItem>
            <ContextMenuItem :class="ITEM" @select="copyWithToast(labelOf(menuRow), { title: 'Copied the name' })">
              Copy the name
            </ContextMenuItem>
          </template>
        </ContextMenuContent>
      </ContextMenuPortal>
    </ContextMenuRoot>
  </div>
</template>
