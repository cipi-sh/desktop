<script setup lang="ts">
import { computed, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { pickSaveFile } from "@/ipc/client";

import type { Format, NullText, Task } from "./api";
import CheckRow from "./CheckRow.vue";
import type { WorkspaceDialog } from "./dialogs";
import { tableName } from "./grid";
import { useJobs } from "./jobs";
import TablePicker from "./TablePicker.vue";
import type { Workspace } from "./workspace";

/** Rows to CSV, JSON or SQL, or a database to an SQL file. It goes on in the
 *  background: the dialog only starts it. */
const props = defineProps<{ ws: Workspace; dialog: Extract<WorkspaceDialog, { type: "export_table" | "export_result" | "export_database" }> }>();
const emit = defineEmits<{ close: [] }>();
const jobs = useJobs();
const busy = ref(false);

const whole = computed(() => props.dialog.type === "export_database");
const filtered = computed(() => props.dialog.type === "export_table" && (props.dialog.query.filters.length > 0 || props.dialog.query.raw !== ""));

const form = reactive({
  format: "csv" as "csv" | "json" | "sql",
  delimiter: ",",
  header: true,
  null: "empty" as NullText,
  excel_safe: false,
  lines: false,
  matching: true,
  structure: true,
  data: true,
  drop: false,
  tables: props.dialog.type === "export_database" ? [...props.dialog.tables] : [],
  compress: false,
});

const name = computed(() => {
  const d = props.dialog;
  const day = new Date().toISOString().slice(0, 10);
  const base = d.type === "export_table" ? d.table.name : d.type === "export_result" ? "result" : `${d.database.split("/").pop() || "database"}-${day}`;
  if (whole.value) return `${base}.sql${form.compress ? ".gz" : ""}`;
  const extension = form.format === "json" && form.lines ? "ndjson" : form.format === "csv" && form.delimiter === "\t" ? "tsv" : form.format;
  return `${base}.${extension}`;
});

function format(): Format {
  if (form.format === "json") return { type: "json", lines: form.lines };
  if (form.format === "sql") {
    const engine = props.ws.opened!.engine;
    const d = props.dialog;
    return { type: "sql", table: d.type === "export_table" ? tableName(engine, d.table.schema, d.table.name) : tableName(engine, "", "result") };
  }
  return { type: "csv", delimiter: form.delimiter, header: form.header, null: form.null, excel_safe: form.excel_safe };
}
function task(path: string): Task {
  const d = props.dialog;
  if (d.type === "export_database") {
    const { tables, structure, data, drop } = form;
    return { type: "dump", options: { tables, structure, data, drop }, path };
  }
  if (d.type === "export_result") return { type: "export_result", sql: d.sql, format: format(), path };
  const query = form.matching ? { ...d.query, offset: 0 } : { ...d.query, filters: [], raw: "", offset: 0 };
  return { type: "export_table", schema: d.table.schema, table: d.table.name, query, format: format(), path };
}

async function start(): Promise<void> {
  const path = await pickSaveFile(name.value);
  if (!path) return;
  busy.value = true;
  const started = await jobs.start(props.ws.id, props.dialog.database, task(path));
  busy.value = false;
  if (started) emit("close");
}

const title = computed(() => {
  const d = props.dialog;
  return d.type === "export_table" ? `Export ${d.table.name}` : d.type === "export_result" ? "Export the result" : `Export ${d.database || "the database"}`;
});
const LABEL = "mb-1.5 block text-[13px] font-medium";
</script>

<template>
  <DialogFrame :open="true" :title="title" :width="whole ? 'lg' : 'md'" @update:open="emit('close')">
    <div class="space-y-5">
      <template v-if="whole">
        <TablePicker v-model="form.tables" :ws="ws" :database="dialog.database" />
        <div class="space-y-2.5">
          <CheckRow v-model="form.structure" label="The tables themselves" hint="Columns, keys, indexes, views, functions and triggers." />
          <CheckRow v-model="form.data" label="Their rows" />
          <CheckRow v-model="form.drop" :disabled="!form.structure" label="Drop each table first" hint="So the file can be loaded over a database that already has them." />
          <CheckRow v-model="form.compress" label="Compress the file" hint="A .sql.gz, which Cipi and the usual tools read too." />
        </div>
      </template>
      <template v-else>
        <div>
          <span :class="LABEL">Format</span>
          <SegmentedControl v-model="form.format" :options="[{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }, { value: 'sql', label: 'SQL' }]" variant="plain" size="md" aria-label="Format" />
        </div>
        <div v-if="form.format === 'csv'" class="space-y-3">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label :class="LABEL" for="export-by">Separated by</label>
              <Select id="export-by" v-model="form.delimiter" :options="[{ value: ',', label: 'Comma' }, { value: ';', label: 'Semicolon' }, { value: '\t', label: 'Tab' }]" class="h-9 w-full" />
            </div>
            <div>
              <label :class="LABEL" for="export-null">NULL becomes</label>
              <Select id="export-null" v-model="form.null" :options="[{ value: 'empty', label: 'Nothing' }, { value: 'word', label: 'NULL' }, { value: 'backslash', label: '\\N' }]" class="h-9 w-full" />
            </div>
          </div>
          <CheckRow v-model="form.header" label="Names of the columns on the first line" />
          <CheckRow v-model="form.excel_safe" label="Keep spreadsheets from running formulas" hint="Puts a ' before text that starts like one. That changes the text, so leave it off for a file to import again." />
        </div>
        <CheckRow v-else-if="form.format === 'json'" v-model="form.lines" label="One object on each line" hint="Better for large files and for tools that read them as they come." />
        <p v-else class="text-[13px] text-muted-foreground">INSERT statements, a few hundred rows in each. The table has to exist where they are run.</p>
        <CheckRow v-if="filtered" v-model="form.matching" label="Only the rows that match the filters" />
        <p v-if="dialog.type === 'export_result'" class="text-[13px] text-muted-foreground">The query runs again, and all of its rows are written.</p>
      </template>
    </div>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button :disabled="busy || (whole && !form.structure && !form.data)" @click="start"><Spinner v-if="busy" class="!size-3.5 text-current" /> Choose where to save</Button>
    </template>
  </DialogFrame>
</template>
