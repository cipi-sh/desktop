<script setup lang="ts">
import { CircleAlert, Download, TextCursorInput } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";
import { copyWithToast } from "@/lib/toastActions";
import { cn } from "@/lib/utils";

import type { Outcome, ResultSet } from "./api";
import DataGrid from "./DataGrid.vue";
import { openDialog } from "./dialogs";
import { copyAs, isCut, type CopyFormat } from "./grid";
import { seconds } from "./jobs";
import RowPanel from "./RowPanel.vue";
import type { QueryTab, Workspace } from "./workspace";

/** What the statements gave: a line for each when there were several, then the
 *  rows, the number of rows changed, or what went wrong and where. */
const props = defineProps<{ ws: Workspace; tab: QueryTab }>();
const emit = defineEmits<{ problem: [] }>();

const outcomes = computed(() => props.tab.ran?.outcomes ?? []);
const outcome = computed<Outcome | null>(() => outcomes.value[props.tab.shown] ?? null);
const setAt = ref(0);
watch(outcome, () => (setAt.value = 0));
const set = computed<ResultSet | null>(() => outcome.value?.sets[setAt.value] ?? null);

const grid = ref<InstanceType<typeof DataGrid> | null>(null);
const panel = ref<InstanceType<typeof RowPanel> | null>(null);
const cursor = ref<{ row: number; column: number } | null>(null);
const panelOpen = ref(false);
const widths = ref<Record<string, number>>({});
watch(set, () => {
  cursor.value = null;
  widths.value = {};
});
const shownRow = computed(() => (cursor.value && set.value && cursor.value.row < set.value.rows.length ? cursor.value.row : null));
function openPanel(): void {
  panelOpen.value = true;
  void nextTick(() => panel.value?.focus());
}

/** An answer that is a text, such as a plan, reads better as one. */
const asText = computed(() => {
  const s = set.value;
  if (!s || s.columns.length !== 1 || !/^(QUERY PLAN|EXPLAIN|Create)/i.test(s.columns[0]!.name)) return null;
  return s.rows.map((r) => (typeof r[0] === "string" ? r[0] : "")).join("\n");
});

const oneLine = (sql: string): string => sql.replace(/\s+/g, " ").trim();
function said(o: Outcome): string {
  if (o.done.stopped) return "stopped";
  if (o.error) return "failed";
  const last = o.sets[o.sets.length - 1];
  if (last) return `${last.rows.length.toLocaleString("en-US")}${last.more ? "+" : ""}`;
  return o.done.affected !== null ? `${o.done.affected.toLocaleString("en-US")} changed` : "done";
}
const doneText = computed(() => {
  const o = outcome.value;
  if (!o) return "";
  const { affected, last_id } = o.done;
  const rows = affected === null ? "Done" : `${affected.toLocaleString("en-US")} ${affected === 1 ? "row" : "rows"} changed`;
  return last_id ? `${rows}, last id ${last_id}` : rows;
});
/** An export runs the statement again, so only statements that read have one. */
const exportable = computed(() => /^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/|\()*(select|with|values|table|show)\b/i.test(outcome.value?.sql ?? ""));
const footer = computed(() => {
  const o = outcome.value;
  if (!o) return "";
  const s = set.value;
  if (!s) return "";
  const n = s.rows.length.toLocaleString("en-US");
  return s.more ? `The first ${n} rows` : `${n} ${s.rows.length === 1 ? "row" : "rows"}`;
});

async function copy(format: CopyFormat, rows: number[], columns: number[]): Promise<void> {
  const s = set.value;
  if (!s) return;
  const values = rows.map((r) => columns.map((c) => s.rows[r]?.[c] ?? null));
  if (values.flat().some(isCut)) {
    useToast().error("These values are too long to copy from here", "Export the result, or select less in the query.");
    return;
  }
  const text = copyAs(format, columns.map((i) => s.columns[i]!), values, { engine: props.ws.opened!.engine, table: "table_name" });
  await copyWithToast(text, { title: rows.length === 1 ? "Copied 1 row" : `Copied ${rows.length} rows` });
}
const chord = (shift = false): string => formatChord({ mod: true, shift, key: "↵" }, isMac());
</script>

<template>
  <div class="flex min-h-0 flex-col bg-card" data-testid="results">
    <div v-if="outcomes.length > 1" class="flex h-8 shrink-0 items-stretch overflow-x-auto border-b bg-background" role="tablist" aria-label="Results">
      <button
        v-for="(o, i) in outcomes"
        :key="i"
        type="button"
        role="tab"
        :aria-selected="tab.shown === i"
        :title="oneLine(o.sql).slice(0, 300)"
        :class="
          cn(
            'flex max-w-[260px] shrink-0 items-center gap-2 border-r px-3 text-[12px]',
            tab.shown === i ? 'bg-card font-medium shadow-[inset_0_2px_0_0_hsl(var(--live))]' : 'text-muted-foreground hover:text-foreground',
          )
        "
        @click="tab.shown = i"
      >
        <span :class="cn('size-2 shrink-0', o.error ? 'bg-destructive' : o.done.stopped ? 'bg-warning' : 'bg-live')" aria-hidden="true" />
        <span class="truncate font-mono text-[11.5px]">{{ oneLine(o.sql) }}</span>
        <span class="shrink-0 font-mono text-[11px] text-faint">{{ said(o) }}</span>
      </button>
    </div>
    <div v-if="outcome && outcome.sets.length > 1" class="flex h-8 shrink-0 items-center gap-1 border-b px-3 text-[12px]">
      <span class="mr-1 text-muted-foreground">Result</span>
      <button
        v-for="(_, i) in outcome.sets"
        :key="i"
        type="button"
        :class="cn('h-6 min-w-6 px-1.5 font-mono', setAt === i ? 'bg-selected font-semibold' : 'text-muted-foreground hover:bg-muted')"
        @click="setAt = i"
      >
        {{ i + 1 }}
      </button>
    </div>

    <div class="relative flex min-h-0 flex-1">
      <div v-if="tab.running" class="absolute inset-x-0 top-0 z-30 h-0.5 animate-pulse bg-live" aria-hidden="true" />
      <div v-if="tab.error" role="alert" class="flex items-start gap-2.5 px-5 py-4 text-[13px]">
        <CircleAlert class="mt-0.5 size-4 shrink-0 text-destructive" />
        <div>
          <p class="font-medium text-destructive">Nothing ran</p>
          <p class="selectable mt-1 leading-relaxed">{{ tab.error }}</p>
        </div>
      </div>
      <div v-else-if="outcome?.error" role="alert" class="min-w-0 flex-1 overflow-y-auto px-5 py-4 text-[13px]">
        <div class="flex items-start gap-2.5">
          <CircleAlert class="mt-0.5 size-4 shrink-0 text-destructive" />
          <div class="min-w-0">
            <p class="selectable break-words font-medium text-destructive">{{ outcome.error.server?.message ?? outcome.error.message }}</p>
            <p v-if="outcome.error.server?.detail" class="selectable mt-1 break-words">{{ outcome.error.server.detail }}</p>
            <p v-if="outcome.error.server?.hint" class="selectable mt-1 break-words text-muted-foreground">{{ outcome.error.server.hint }}</p>
            <pre class="selectable mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words border bg-background px-3 py-2 font-mono text-[12px] leading-relaxed">{{ outcome.sql }}</pre>
            <p class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <button v-if="outcome.error.server?.position" type="button" class="flex items-center gap-1 font-medium text-brand hover:underline" @click="emit('problem')">
                <TextCursorInput class="size-3.5" /> Show it in the query
              </button>
              <span v-if="outcome.error.server?.code" class="font-mono">{{ outcome.error.server.code }}</span>
              <span v-if="outcomes.length > 1">The statements after it did not run.</span>
            </p>
          </div>
        </div>
      </div>
      <pre v-else-if="asText !== null" class="selectable min-w-0 flex-1 overflow-auto px-5 py-4 font-mono text-[12px] leading-relaxed">{{ asText }}</pre>
      <template v-else-if="set">
        <div class="min-w-0 flex-1">
          <DataGrid
            ref="grid"
            label="Result"
            :columns="set.columns"
            :rows="set.rows"
            :widths="widths"
            @resize="(column, width) => (widths = { ...widths, [column]: width })"
            @copy="copy"
            @cursor="(row, column) => (cursor = { row, column })"
            @open="openPanel"
          />
        </div>
        <RowPanel
          v-if="panelOpen && shownRow !== null"
          ref="panel"
          class="w-[300px] shrink-0 border-l"
          :title="`Row ${shownRow + 1}`"
          :row="String(shownRow)"
          :columns="set.columns"
          :values="set.rows[shownRow]!"
          :changed="[]"
          :active="cursor!.column"
          :editable="false"
          @step="(by) => grid?.select(shownRow! + by, cursor!.column)"
          @activate="(column) => grid?.select(shownRow!, column)"
          @close="panelOpen = false"
        />
      </template>
      <div v-else-if="outcome" class="px-5 py-4 text-[13px]">
        <p class="flex items-center gap-2 font-medium">
          <span :class="cn('size-2', outcome.done.stopped ? 'bg-warning' : 'bg-live')" aria-hidden="true" />
          {{ outcome.done.stopped ? "Stopped" : doneText }}
        </p>
        <p v-for="(note, i) in outcome.done.notes" :key="i" class="selectable mt-1 pl-4 text-muted-foreground">{{ note }}</p>
      </div>
      <div v-else-if="tab.running" class="flex flex-1 items-center justify-center"><Spinner class="size-5" /></div>
      <div v-else class="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-[13px] text-muted-foreground">
        <p><kbd class="border bg-background px-1.5 py-0.5 font-sans text-xs">{{ chord() }}</kbd> runs the statement at the cursor, or what is selected.</p>
        <p><kbd class="border bg-background px-1.5 py-0.5 font-sans text-xs">{{ chord(true) }}</kbd> runs everything.</p>
      </div>
    </div>

    <div v-if="outcome && !outcome.error" class="flex h-9 shrink-0 items-center gap-3 border-t bg-background px-3 text-[12px] text-muted-foreground" data-testid="results-footer">
      <span class="font-mono">{{ footer }}</span>
      <span class="font-mono text-faint">{{ seconds(outcome.took_ms) }}</span>
      <span v-if="set?.more && exportable" class="truncate max-lg:hidden">There are more. Export has them all.</span>
      <Button
        v-if="exportable && set?.columns.length && asText === null"
        variant="ghost"
        class="ml-auto h-7 gap-1.5 px-2.5 text-[12px]"
        @click="openDialog = { type: 'export_result', database: tab.database, sql: outcome.sql }"
      >
        <Download class="!size-3.5" /> Export
      </Button>
    </div>
  </div>
</template>
