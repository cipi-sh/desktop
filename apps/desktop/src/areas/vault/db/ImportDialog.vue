<script setup lang="ts">
import { FileUp } from "lucide-vue-next";
import { computed, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { pickOpenFile, type IpcError } from "@/ipc/client";
import { humaniseBytes } from "@/lib/utils";

import { dbInspect, dbPreviewCsv, dbTable, type CsvPreview, type Inspected, type NullText, type TableColumn, type Task } from "./api";
import { ask } from "./ask";
import CheckRow from "./CheckRow.vue";
import type { WorkspaceDialog } from "./dialogs";
import { useJobs } from "./jobs";
import type { Workspace } from "./workspace";

/** An SQL file into a database, or a CSV into a table. The file is looked at
 *  first, so what it would do is said before it does it. */
const props = defineProps<{ ws: Workspace; dialog: Extract<WorkspaceDialog, { type: "import" }> }>();
const emit = defineEmits<{ close: [] }>();
const jobs = useJobs();

const path = ref("");
const reading = ref(false);
const starting = ref(false);
const error = ref<string | null>(null);
const inspected = ref<Inspected | null>(null);
const preview = ref<CsvPreview | null>(null);
const columns = ref<TableColumn[]>([]);

const csv = computed(() => /\.(csv|tsv|txt)$/i.test(path.value));
const table = ref(props.dialog.table ? JSON.stringify([props.dialog.table.schema, props.dialog.table.name]) : "");
const tables = computed(() => [
  { value: "", label: "Choose a table" },
  ...(props.ws.objects?.tables ?? [])
    .filter((t) => t.kind === "table")
    .map((t) => ({ value: JSON.stringify([t.schema, t.name]), label: t.schema && t.schema !== "public" ? `${t.schema}.${t.name}` : t.name })),
]);
const target = computed(() => (table.value ? (JSON.parse(table.value) as [string, string]) : null));

const form = reactive({
  transaction: true,
  keep_going: false,
  stay: true,
  delimiter: ",",
  header: true,
  null: "empty" as NullText,
  replace: false,
  /** The column each field of the file goes to; empty leaves it out. */
  map: [] as string[],
});
const wholeOrNothing = computed(() => ["postgres", "sqlite"].includes(props.ws.opened!.engine));

async function choose(): Promise<void> {
  const picked = await pickOpenFile();
  if (picked) await look(picked);
}
async function look(file: string): Promise<void> {
  path.value = file;
  reading.value = true;
  error.value = null;
  inspected.value = null;
  preview.value = null;
  try {
    if (csv.value) {
      preview.value = await dbPreviewCsv(file, null);
      form.delimiter = preview.value.delimiter;
    } else inspected.value = await dbInspect(props.ws.id, file);
  } catch (e) {
    error.value = (e as IpcError).message;
  } finally {
    reading.value = false;
  }
}
async function changeDelimiter(by: string): Promise<void> {
  form.delimiter = by;
  try {
    preview.value = await dbPreviewCsv(path.value, by);
  } catch (e) {
    error.value = (e as IpcError).message;
  }
}

/** Fields go to the columns of the same name, or in order without names. */
const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");
watch(
  () => [target.value, preview.value, form.header] as const,
  async ([to]) => {
    if (!to || !preview.value) return;
    try {
      const found = await dbTable({ connection: props.ws.id, database: props.dialog.database, schema: to[0], table: to[1] });
      columns.value = found.columns.filter((c) => c.generated === null);
    } catch (e) {
      error.value = (e as IpcError).message;
      return;
    }
    const first = preview.value.rows[0] ?? [];
    form.map = first.map((field, i) =>
      form.header ? (columns.value.find((c) => plain(c.name) === plain(field))?.name ?? "") : (columns.value[i]?.name ?? ""),
    );
  },
);
const columnOptions = computed(() => [{ value: "", label: "Leave out" }, ...columns.value.map((c) => ({ value: c.name, label: c.name }))]);
const fields = computed(() => {
  const rows = preview.value?.rows ?? [];
  const first = rows[0] ?? [];
  return first.map((name, i) => ({ name: form.header ? name : `Field ${i + 1}`, sample: rows.slice(form.header ? 1 : 0, form.header ? 4 : 3).map((r) => r[i] ?? "") }));
});
const mapped = computed(() => form.map.flatMap((name, i): [number, string][] => (name ? [[i, name]] : [])));
const twice = computed(() => mapped.value.find(([, n], i) => mapped.value.findIndex(([, m]) => m === n) !== i)?.[1] ?? null);

const ready = computed(() => (inspected.value ? true : !!preview.value && !!target.value && mapped.value.length > 0 && !twice.value));

function task(): Task {
  if (inspected.value) {
    const { transaction, keep_going, stay } = form;
    return { type: "load", path: path.value, options: { transaction: wholeOrNothing.value && transaction && !keep_going, keep_going, stay } };
  }
  const [schema, name] = target.value!;
  const { delimiter, header, replace } = form;
  return { type: "load_csv", schema, table: name, path: path.value, options: { delimiter, header, null: form.null, columns: mapped.value, replace } };
}

async function start(): Promise<void> {
  const { name, environment } = props.ws.opened!;
  const production = environment === "production";
  const drops = inspected.value?.drops ?? [];
  const empties = !!preview.value && form.replace;
  if (production || drops.length || empties) {
    const into = props.dialog.database || name;
    const yes = await ask({
      title: production ? `Import into ${name}, in production?` : `Import into ${into}?`,
      body: empties
        ? `Every row of ${target.value![1]} is deleted first.`
        : drops.length
          ? "The file takes these away before it makes its own."
          : `What the file does is done to ${into}.`,
      ...(drops.length ? { lines: drops } : {}),
      confirmLabel: "Import it",
      tone: "danger",
      ...(production ? { typeName: name } : {}),
    });
    if (!yes) return;
  }
  starting.value = true;
  const started = await jobs.start(props.ws.id, props.dialog.database, task());
  starting.value = false;
  if (started) emit("close");
}

const file = computed(() => path.value.split(/[\\/]/).pop() ?? "");
const LABEL = "mb-1.5 block text-[13px] font-medium";
</script>

<template>
  <DialogFrame :open="true" :title="dialog.table ? `Import into ${dialog.table.name}` : `Import into ${dialog.database || 'the database'}`" :width="preview ? 'xl' : 'lg'" @update:open="emit('close')">
    <div class="space-y-5">
      <button type="button" class="flex w-full items-center gap-3 border border-dashed px-4 py-4 text-left hover:bg-muted" @click="choose">
        <FileUp class="size-5 shrink-0 text-faint" />
        <span v-if="path" class="min-w-0 flex-1">
          <span class="block truncate font-mono text-[13px] font-medium">{{ file }}</span>
          <span class="block truncate text-xs text-muted-foreground">{{ path }}</span>
        </span>
        <span v-else class="flex-1 text-[13px]">
          <span class="font-medium">Choose a file</span>
          <span class="mt-0.5 block text-xs text-muted-foreground">An SQL dump (.sql or .sql.gz), or a CSV for one table.</span>
        </span>
        <span v-if="inspected" class="font-mono text-xs text-faint">{{ humaniseBytes(inspected.size) }}</span>
        <Spinner v-if="reading" class="size-4" />
      </button>
      <InfoBanner v-if="error" variant="destructive">{{ error }}</InfoBanner>

      <template v-if="inspected">
        <div>
          <span :class="LABEL">How it starts</span>
          <pre class="selectable max-h-36 overflow-auto whitespace-pre-wrap break-words border bg-background px-3 py-2 font-mono text-[12px] leading-relaxed">{{ inspected.first.join("\n") || "There is no statement in this file." }}</pre>
        </div>
        <InfoBanner v-if="inspected.drops.length" variant="warning">
          It {{ inspected.drops.slice(0, 3).join(", ") }}{{ inspected.drops.length > 3 ? ` and ${inspected.drops.length - 3} more` : "" }}.
        </InfoBanner>
        <div class="space-y-2.5">
          <CheckRow v-if="inspected.database" v-model="form.stay" :label="`Put it in ${dialog.database}, not in ${inspected.database}`" hint="The file names a database of its own. Its CREATE DATABASE and USE lines are left out." />
          <CheckRow v-if="wholeOrNothing" v-model="form.transaction" :disabled="form.keep_going" label="All of it, or nothing" hint="A statement that fails takes back everything before it." />
          <CheckRow v-model="form.keep_going" label="Go on after a statement that fails" hint="What failed is listed at the end." />
        </div>
      </template>

      <template v-if="preview">
        <div class="grid grid-cols-3 gap-3">
          <div>
            <label :class="LABEL" for="import-table">Into the table</label>
            <Select id="import-table" v-model="table" :options="tables" class="h-9 w-full font-mono text-[13px]" />
          </div>
          <div>
            <label :class="LABEL" for="import-by">Separated by</label>
            <Select id="import-by" :model-value="form.delimiter" :options="[{ value: ',', label: 'Comma' }, { value: ';', label: 'Semicolon' }, { value: '\t', label: 'Tab' }, { value: '|', label: 'Pipe' }]" class="h-9 w-full" @update:model-value="changeDelimiter" />
          </div>
          <div>
            <label :class="LABEL" for="import-null">NULL is written as</label>
            <Select id="import-null" v-model="form.null" :options="[{ value: 'empty', label: 'Nothing' }, { value: 'word', label: 'NULL' }, { value: 'backslash', label: '\\N' }]" class="h-9 w-full" />
          </div>
        </div>
        <div class="max-h-[280px] overflow-y-auto border">
          <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_200px] gap-3 border-b bg-background px-3 py-1.5 text-[11.5px] font-medium text-muted-foreground"><span>In the file</span><span>For example</span><span>Goes to</span></div>
          <div v-for="(f, i) in fields" :key="i" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_200px] items-center gap-3 border-b px-3 py-1.5 font-mono text-[12px] last:border-b-0">
            <span class="truncate font-semibold">{{ f.name }}</span>
            <span class="truncate text-muted-foreground">{{ f.sample.filter(Boolean).join(", ") }}</span>
            <Select :model-value="form.map[i] ?? ''" :options="columnOptions" :disabled="!target" :aria-label="`Column for ${f.name}`" class="h-7 w-full text-[12px]" @update:model-value="form.map[i] = $event" />
          </div>
        </div>
        <p v-if="twice" class="text-xs text-destructive">Two fields go to {{ twice }}. Leave one of them out.</p>
        <div class="space-y-2.5">
          <CheckRow v-model="form.header" label="The first line has the names" />
          <CheckRow v-model="form.replace" label="Delete the rows that are there first" />
        </div>
      </template>
    </div>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button :disabled="!ready || starting" @click="start"><Spinner v-if="starting" class="!size-3.5 text-current" /> Import</Button>
    </template>
  </DialogFrame>
</template>
