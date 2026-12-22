<script setup lang="ts">
import { ChevronLeft, ChevronRight } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import DataTable from "../../ui/DataTable.vue";
import RowMenu, { type RowAction } from "../../ui/RowMenu.vue";
import type { Column as TableColumn } from "../../ui/table";
import type { Action, Column, Row, Section } from "../api";
import { columnsThatFit, iconOf, nameOfRow, plainBadges } from "../lib/look";
import { useWidth } from "../lib/useWidth";
import CellText from "./CellText.vue";

/** The rows of a section. The columns that have no room are in the details of
 *  a row, which its name opens. */
const props = defineProps<{ section: Section; rows: readonly Row[]; busy: ReadonlySet<string>; empty: string }>();
const emit = defineEmits<{ open: [Row]; act: [Action, Row] }>();

const PAGE = 50;
const page = ref(0);
watch(
  () => [props.section.key, props.rows.length],
  () => (page.value = 0),
);
const pages = computed(() => Math.max(1, Math.ceil(props.rows.length / PAGE)));
const shown = computed(() => props.rows.slice(page.value * PAGE, (page.value + 1) * PAGE));

const card = ref<HTMLElement | null>(null);
const width = useWidth(card);
/** What leads to another list stands in the row while there is room for it. */
const doors = computed(() => props.section.actions.filter((a) => a.opens !== null));
const inline = computed(() => (width.value === 0 || width.value > 420 + doors.value.length * 130 ? doors.value : []));
const actionsWidth = computed(() => 60 + inline.value.reduce((sum, a) => sum + a.label.length * 7 + 26, 0));

const fitting = computed<Column[]>(() => props.section.columns.slice(0, columnsThatFit(props.section.columns, width.value, actionsWidth.value)));
const plain = computed(() => plainBadges(props.section, props.rows));
/** The column that names a row, which opens it. */
const naming = computed(() => fitting.value.find((c) => c.format === "text" || c.format === "mono") ?? fitting.value[0]);
const columns = computed<TableColumn[]>(() => [
  ...fitting.value.map((c) => ({ key: c.name, label: c.label, class: c === naming.value ? "max-w-[300px]" : "max-w-[200px]" })),
  { key: "_actions", label: "", align: "right" as const, class: "w-px whitespace-nowrap" },
]);

const can = (row: Row, action: Action): boolean => row.actions.includes(action.key);
const menuOf = (row: Row): RowAction[] => [
  { label: "Details", run: () => emit("open", row), icon: iconOf("info") },
  ...props.section.actions
    .filter((a) => can(row, a) && !inline.value.includes(a))
    .map((a) => ({ label: a.label, run: () => emit("act", a, row), icon: iconOf(a.icon), danger: a.danger })),
];
</script>

<template>
  <div ref="card" class="border bg-card">
    <DataTable :rows="shown" :columns="columns" :row-key="(row) => row.id" :label="section.label" :empty="empty">
      <template v-for="column in fitting" :key="column.name" #[column.name]="{ row }">
        <button
          v-if="column === naming && !row.cells[column.name]?.href"
          type="button"
          class="block max-w-full truncate text-left font-medium underline-offset-4 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          :title="nameOfRow(section, row)"
          @click="emit('open', row)"
        >
          <CellText :cell="row.cells[column.name]" :column="column" :plain="plain.has(column.name)" />
        </button>
        <CellText v-else :cell="row.cells[column.name]" :column="column" :plain="plain.has(column.name)" />
      </template>
      <template #_actions="{ row }">
        <div class="flex items-center justify-end gap-1">
          <template v-for="action in inline" :key="action.key">
            <Button v-if="can(row, action)" variant="ghost" size="sm" class="h-8 px-2.5 text-[13px] text-muted-foreground hover:text-foreground" @click="emit('act', action, row)">{{ action.label }}</Button>
          </template>
          <span v-if="busy.has(row.id)" class="grid size-8 place-items-center" role="status" aria-label="Working"><Spinner class="size-4" /></span>
          <RowMenu v-else :name="nameOfRow(section, row)" :actions="menuOf(row)" />
        </div>
      </template>
    </DataTable>
    <div v-if="pages > 1" class="flex items-center gap-2 border-t px-5 py-2 text-xs text-muted-foreground">
      <span class="mr-auto font-mono">{{ page * PAGE + 1 }}-{{ Math.min(rows.length, (page + 1) * PAGE) }} of {{ rows.length }}</span>
      <Button variant="ghost" size="icon" class="size-7" :disabled="page === 0" aria-label="Previous page" @click="page -= 1"><ChevronLeft /></Button>
      <Button variant="ghost" size="icon" class="size-7" :disabled="page >= pages - 1" aria-label="Next page" @click="page += 1"><ChevronRight /></Button>
    </div>
  </div>
</template>
