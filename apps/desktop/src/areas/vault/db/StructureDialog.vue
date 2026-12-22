<script setup lang="ts">
import { ArrowDown, ArrowUp, Plus, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";
import { cn } from "@/lib/utils";

import type { Engine } from "../api";
import { dbPlan, type Action, type ColumnDraft, type TableColumn } from "./api";
import { applyAction } from "./changes";
import CheckRow from "./CheckRow.vue";
import type { WorkspaceDialog } from "./dialogs";
import { chooseDatabase, loadNames, openTable, type Workspace } from "./workspace";

/** A form for each change to the structure, over the SQL it becomes. */
type StructureKind = "create_table" | "rename_table" | "column" | "index" | "foreign_key" | "create_database" | "create_schema";
const props = defineProps<{ ws: Workspace; dialog: Extract<WorkspaceDialog, { type: StructureKind }> }>();
const emit = defineEmits<{ close: [] }>();

const engine = computed<Engine>(() => props.ws.opened!.engine);
const mysql = computed(() => engine.value === "mysql" || engine.value === "mariadb");
const production = computed(() => props.ws.opened!.environment === "production");

const TYPES: Record<Engine, string[]> = {
  mysql: ["bigint unsigned", "int", "varchar(255)", "text", "longtext", "tinyint(1)", "decimal(10,2)", "double", "date", "datetime", "timestamp", "json", "char(36)", "longblob"],
  mariadb: ["bigint unsigned", "int", "varchar(255)", "text", "longtext", "tinyint(1)", "decimal(10,2)", "double", "date", "datetime", "timestamp", "json", "uuid", "longblob"],
  postgres: ["bigint", "integer", "varchar(255)", "text", "boolean", "numeric(10,2)", "double precision", "date", "timestamptz", "timestamp", "jsonb", "uuid", "bytea"],
  sqlite: ["INTEGER", "TEXT", "REAL", "NUMERIC", "BLOB", "DATETIME"],
  redis: [],
};
const RULES = ["NO ACTION", "RESTRICT", "CASCADE", "SET NULL"].map((r) => ({ value: r, label: r === "NO ACTION" ? "Refuse" : r === "RESTRICT" ? "Refuse at once" : r === "CASCADE" ? "Do the same" : "Set NULL" }));

const draftOf = (c?: TableColumn | null): ColumnDraft => ({
  name: c?.name ?? "",
  type_name: c?.type_name ?? TYPES[engine.value][2]!,
  nullable: c?.nullable ?? true,
  default: c?.default ?? "",
  auto: c?.auto ?? false,
  comment: c?.comment ?? "",
});

const d = props.dialog;
const form = reactive({
  schema: "table" in d ? d.table.schema : (props.ws.objects?.schemas.includes("public") ? "public" : (props.ws.objects?.schemas[0] ?? "")),
  name: d.type === "rename_table" ? d.table.name : "",
  columns: [
    { ...draftOf(), name: "id", type_name: engine.value === "postgres" ? "bigint" : TYPES[engine.value][0]!, nullable: false, auto: true },
    { ...draftOf(), name: "" },
  ] as ColumnDraft[],
  primary: ["id"],
  column: draftOf(d.type === "column" ? d.column : null),
  picked: [] as string[],
  unique: false,
  from: d.type === "foreign_key" ? (d.columns.find((c) => /_id$/.test(c.name))?.name ?? d.columns[0]?.name ?? "") : "",
  to: "",
  toColumn: "id",
  onUpdate: "NO ACTION",
  onDelete: "NO ACTION",
});

const title = computed(() => {
  switch (d.type) {
    case "create_table":
      return "New table";
    case "rename_table":
      return `Rename ${d.table.name}`;
    case "column":
      return d.column ? `Change ${d.column.name}` : `New column in ${d.table.name}`;
    case "index":
      return `New index on ${d.table.name}`;
    case "foreign_key":
      return `New foreign key in ${d.table.name}`;
    case "create_database":
      return "New database";
    case "create_schema":
      return "New schema";
  }
});
const confirm = computed(() => {
  switch (d.type) {
    case "create_table":
      return "Create the table";
    case "rename_table":
      return "Rename it";
    case "column":
      return d.column ? "Change the column" : "Add the column";
    case "index":
      return "Create the index";
    case "foreign_key":
      return "Add the foreign key";
    case "create_database":
      return "Create the database";
    case "create_schema":
      return "Create the schema";
  }
});

// The tables to point at, and their columns

const targets = computed(() =>
  (props.ws.objects?.tables ?? [])
    .filter((t) => t.kind === "table")
    .map((t) => ({ value: JSON.stringify([t.schema, t.name]), label: t.schema && t.schema !== form.schema ? `${t.schema}.${t.name}` : t.name })),
);
const targetColumns = ref<{ value: string; label: string }[]>([]);
if (d.type === "foreign_key") {
  const guess = form.from.replace(/_id$/, "");
  const found = props.ws.objects?.tables.find((t) => t.kind === "table" && t.name.replace(/(ies|e?s)$/, "") === guess.replace(/(y|e)$/, "")) ?? props.ws.objects?.tables.find((t) => t.name.startsWith(guess));
  form.to = found ? JSON.stringify([found.schema, found.name]) : (targets.value[0]?.value ?? "");
}
watch(
  () => form.to,
  async (to) => {
    if (!to) return;
    const [schema, table] = JSON.parse(to) as [string, string];
    const names = await loadNames(props.ws, props.ws.database);
    const columns = names.find((n) => n.table === table && (n.schema === schema || !n.schema))?.columns ?? ["id"];
    targetColumns.value = columns.map((c) => ({ value: c, label: c }));
    if (!columns.includes(form.toColumn)) form.toColumn = columns[0]!;
  },
  { immediate: true },
);

const action = computed<Action | null>(() => {
  const name = form.name.trim();
  switch (d.type) {
    case "create_table": {
      const columns = form.columns.filter((c) => c.name.trim());
      if (!name || !columns.length) return null;
      const primary = form.primary.filter((p) => columns.some((c) => c.name === p));
      return { type: "create_table", schema: form.schema, name, columns, primary };
    }
    case "rename_table":
      return name && name !== d.table.name ? { type: "rename_table", schema: d.table.schema, name: d.table.name, to: name } : null;
    case "column": {
      const place = { schema: d.table.schema, table: d.table.name };
      if (!form.column.name.trim() || !form.column.type_name.trim()) return null;
      if (!d.column) return { type: "add_column", ...place, column: { ...form.column } };
      const before = draftOf(d.column);
      if (JSON.stringify(before) === JSON.stringify(form.column)) return null;
      return { type: "change_column", ...place, before, column: { ...form.column } };
    }
    case "index": {
      if (!form.picked.length) return null;
      const fallback = `${d.table.name}_${form.picked.join("_")}_${form.unique ? "unique" : "index"}`.toLowerCase().slice(0, 63);
      return { type: "create_index", schema: d.table.schema, table: d.table.name, name: name || fallback, columns: [...form.picked], unique: form.unique };
    }
    case "foreign_key": {
      if (!form.from || !form.to || !form.toColumn) return null;
      const [to_schema, to_table] = JSON.parse(form.to) as [string, string];
      return {
        type: "add_foreign_key",
        schema: d.table.schema,
        table: d.table.name,
        columns: [form.from],
        to_schema,
        to_table,
        to_columns: [form.toColumn],
        on_update: form.onUpdate,
        on_delete: form.onDelete,
      };
    }
    case "create_database":
      return name ? { type: "create_database", name } : null;
    case "create_schema":
      return name ? { type: "create_schema", name } : null;
  }
});

const plan = ref<string[]>([]);
const error = ref<string | null>(null);
const busy = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
watch(
  () => JSON.stringify(action.value),
  () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++asked;
      if (!action.value) {
        plan.value = [];
        return;
      }
      try {
        const next = await dbPlan(engine.value, action.value);
        if (mine !== asked) return;
        plan.value = next;
        error.value = null;
      } catch (e) {
        if (mine === asked) error.value = (e as IpcError).message;
      }
    }, 120);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(timer));

async function submit(): Promise<void> {
  if (!action.value || busy.value) return;
  busy.value = true;
  error.value = null;
  const done = action.value;
  const database = "database" in d ? d.database : props.ws.database;
  const failed = await applyAction(props.ws, database, done);
  busy.value = false;
  if (failed === undefined) return;
  if (failed) {
    error.value = failed;
    return;
  }
  if (done.type === "create_table") openTable(props.ws, { schema: done.schema, name: done.name, kind: "table" }, { view: "structure" });
  if (done.type === "create_database") void chooseDatabase(props.ws, done.name);
  if (done.type === "rename_table") {
    for (const tab of props.ws.tabs) {
      if (tab.kind === "table" && tab.schema === done.schema && tab.name === done.name) tab.name = done.to;
    }
  }
  emit("close");
}

function moveColumn(at: number, by: number): void {
  const [column] = form.columns.splice(at, 1);
  if (column) form.columns.splice(at + by, 0, column);
}
function togglePrimary(name: string): void {
  form.primary = form.primary.includes(name) ? form.primary.filter((p) => p !== name) : [...form.primary, name];
}
function togglePicked(name: string): void {
  form.picked = form.picked.includes(name) ? form.picked.filter((p) => p !== name) : [...form.picked, name];
}
function renameColumn(column: ColumnDraft, to: string): void {
  form.primary = form.primary.map((p) => (p === column.name && column.name ? to : p));
  column.name = to;
}

const LABEL = "mb-1.5 block text-[13px] font-medium";
const SMALL = "h-8 px-2 font-mono text-[12px]";
</script>

<template>
  <DialogFrame :open="true" :title="title" :width="d.type === 'create_table' ? 'xl' : 'lg'" :locked="busy" @update:open="emit('close')">
    <form id="structure-form" class="space-y-4" @submit.prevent="submit">
      <datalist id="db-types"><option v-for="t in TYPES[engine]" :key="t" :value="t" /></datalist>

      <div v-if="d.type === 'create_table' || d.type === 'create_database' || d.type === 'create_schema' || d.type === 'rename_table'" class="flex gap-3">
        <div v-if="d.type === 'create_table' && (ws.objects?.schemas.length ?? 0) > 1" class="w-[180px]">
          <label :class="LABEL" for="structure-schema">Schema</label>
          <Select id="structure-schema" v-model="form.schema" :options="ws.objects!.schemas.map((s) => ({ value: s, label: s }))" class="h-9 w-full font-mono text-[13px]" />
        </div>
        <div class="flex-1">
          <label :class="LABEL" for="structure-name">Name</label>
          <Input id="structure-name" v-model="form.name" autofocus class="font-mono text-[13px]" spellcheck="false" autocomplete="off" />
        </div>
      </div>

      <div v-if="d.type === 'create_table'">
        <span :class="LABEL">Columns</span>
        <div class="border">
          <div class="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_52px_52px_52px_minmax(0,1fr)_76px] items-center gap-2 border-b bg-background px-2 py-1.5 text-[11.5px] font-medium text-muted-foreground">
            <span>Name</span><span>Type</span><span class="text-center">Key</span><span class="text-center">Auto</span><span class="text-center">NULL</span><span>Default</span><span />
          </div>
          <div
            v-for="(c, i) in form.columns"
            :key="i"
            class="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_52px_52px_52px_minmax(0,1fr)_76px] items-center gap-2 border-b px-2 py-1.5 last:border-b-0"
          >
            <Input :model-value="c.name" :class="SMALL" placeholder="name" aria-label="Name" spellcheck="false" autocomplete="off" @update:model-value="renameColumn(c, $event)" />
            <Input v-model="c.type_name" :class="SMALL" list="db-types" aria-label="Type" spellcheck="false" autocomplete="off" />
            <input type="checkbox" class="mx-auto size-4 accent-[hsl(var(--brand))]" :checked="!!c.name && form.primary.includes(c.name)" :disabled="!c.name" aria-label="Part of the primary key" @change="togglePrimary(c.name)" />
            <input v-model="c.auto" type="checkbox" class="mx-auto size-4 accent-[hsl(var(--brand))]" aria-label="Numbered by the server" />
            <input v-model="c.nullable" type="checkbox" class="mx-auto size-4 accent-[hsl(var(--brand))]" aria-label="May be NULL" />
            <Input v-model="c.default" :class="SMALL" :disabled="c.auto" aria-label="Default" spellcheck="false" autocomplete="off" />
            <span class="flex justify-end">
              <button type="button" class="grid size-6 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" :disabled="i === 0" aria-label="Move up" @click="moveColumn(i, -1)"><ArrowUp class="size-3.5" /></button>
              <button type="button" class="grid size-6 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" :disabled="i === form.columns.length - 1" aria-label="Move down" @click="moveColumn(i, 1)"><ArrowDown class="size-3.5" /></button>
              <button type="button" class="grid size-6 place-items-center text-muted-foreground hover:text-destructive" aria-label="Remove the column" @click="form.columns.splice(i, 1)"><X class="size-3.5" /></button>
            </span>
          </div>
        </div>
        <Button variant="ghost" class="mt-1.5 h-7 px-2 text-[12px]" @click="form.columns.push({ ...draftOf(), name: '' })"><Plus class="!size-3.5" /> Column</Button>
      </div>

      <template v-if="d.type === 'column'">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label :class="LABEL" for="column-name">Name</label>
            <Input id="column-name" v-model="form.column.name" autofocus class="font-mono text-[13px]" spellcheck="false" autocomplete="off" />
          </div>
          <div>
            <label :class="LABEL" for="column-type">Type</label>
            <Input id="column-type" v-model="form.column.type_name" list="db-types" class="font-mono text-[13px]" spellcheck="false" autocomplete="off" />
          </div>
        </div>
        <div>
          <label :class="LABEL" for="column-default">Default <span class="font-normal text-faint">an SQL expression, empty for none</span></label>
          <Input id="column-default" v-model="form.column.default" class="font-mono text-[13px]" placeholder="'pending'" spellcheck="false" autocomplete="off" />
        </div>
        <div v-if="engine !== 'sqlite'">
          <label :class="LABEL" for="column-comment">Comment</label>
          <Input id="column-comment" v-model="form.column.comment" class="text-[13px]" autocomplete="off" />
        </div>
        <CheckRow v-model="form.column.nullable" label="May be NULL" />
      </template>

      <template v-if="d.type === 'index'">
        <div>
          <span :class="LABEL">Columns, in the order they are searched</span>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="c in d.columns"
              :key="c.name"
              type="button"
              :aria-pressed="form.picked.includes(c.name)"
              :class="cn('flex h-7 items-center gap-1.5 border px-2 font-mono text-[12px]', form.picked.includes(c.name) ? 'border-brand/50 bg-selected font-semibold' : 'hover:bg-muted')"
              @click="togglePicked(c.name)"
            >
              <span v-if="form.picked.includes(c.name)" class="text-brand">{{ form.picked.indexOf(c.name) + 1 }}</span>{{ c.name }}
            </button>
          </div>
        </div>
        <div>
          <label :class="LABEL" for="index-name">Name <span class="font-normal text-faint">optional</span></label>
          <Input id="index-name" v-model="form.name" class="font-mono text-[13px]" :placeholder="action?.type === 'create_index' ? action.name : ''" spellcheck="false" autocomplete="off" />
        </div>
        <CheckRow v-model="form.unique" label="Unique" hint="No two rows can have the same values in these columns." />
      </template>

      <template v-if="d.type === 'foreign_key'">
        <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_minmax(0,0.8fr)] items-end gap-2">
          <div>
            <label :class="LABEL" for="fk-from">Column</label>
            <Select id="fk-from" v-model="form.from" :options="d.columns.map((c) => ({ value: c.name, label: c.name }))" class="h-9 w-full font-mono text-[13px]" />
          </div>
          <span class="pb-2 text-[13px] text-muted-foreground">points to</span>
          <div>
            <label :class="LABEL" for="fk-to">Table</label>
            <Select id="fk-to" v-model="form.to" :options="targets" class="h-9 w-full font-mono text-[13px]" />
          </div>
          <div>
            <label :class="LABEL" for="fk-column">Its column</label>
            <Select id="fk-column" v-model="form.toColumn" :options="targetColumns" class="h-9 w-full font-mono text-[13px]" />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label :class="LABEL" for="fk-delete">When that row is deleted</label>
            <Select id="fk-delete" v-model="form.onDelete" :options="RULES.map((r) => (r.value === 'CASCADE' ? { ...r, label: 'Delete these too' } : r))" class="h-9 w-full" />
          </div>
          <div>
            <label :class="LABEL" for="fk-update">When its key changes</label>
            <Select id="fk-update" v-model="form.onUpdate" :options="RULES.map((r) => (r.value === 'CASCADE' ? { ...r, label: 'Change these too' } : r))" class="h-9 w-full" />
          </div>
        </div>
      </template>

      <div v-if="error" role="alert" class="selectable break-words border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{{ error }}</div>
      <div>
        <span :class="LABEL">What runs</span>
        <pre class="selectable max-h-48 min-h-[60px] overflow-auto whitespace-pre-wrap break-words border bg-background px-3 py-2 font-mono text-[12px] leading-relaxed"><template v-if="plan.length">{{ plan.map((p) => `${p};`).join("\n") }}</template><span v-else class="text-faint">{{ d.type === "column" && d.column ? "Nothing is different yet." : "Fill in the form to see the SQL." }}</span></pre>
      </div>
    </form>
    <template #footer-start><span v-if="mysql && plan.length > 1">MySQL cannot undo these together if one fails.</span></template>
    <template #footer>
      <Button variant="outline" :disabled="busy" @click="emit('close')">Cancel</Button>
      <Button type="submit" form="structure-form" :variant="production ? 'destructive' : 'default'" :disabled="busy || !action || !plan.length">
        <Spinner v-if="busy" class="!size-3.5 text-current" /> {{ confirm }}
      </Button>
    </template>
  </DialogFrame>
</template>
