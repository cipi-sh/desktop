<script setup lang="ts">
import { ArrowDown, ArrowUp, Database, Download, Plus, Table2, Trash2, Upload } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import type { IpcError } from "@/ipc/client";
import { cn, humaniseBytes } from "@/lib/utils";

import { dbUsers, type DbUser, type TableEntry } from "./api";
import { applyAndTell, kindLabel } from "./changes";
import DiagramView from "./diagram/DiagramView.vue";
import { openDialog } from "./dialogs";
import { ENGINES } from "./engines";
import { chooseDatabase, loadDatabases, loadObjects, openTable, type Workspace } from "./workspace";

/** The database at a glance: its tables by size, the other databases of the
 *  server, and who can sign in. */
const props = defineProps<{ ws: Workspace }>();

const opened = computed(() => props.ws.opened!);
const sqlite = computed(() => opened.value.engine === "sqlite");
const mayChange = computed(() => !opened.value.read_only);
const part = ref<"tables" | "diagram" | "databases" | "users">(props.ws.database || sqlite.value ? "tables" : "databases");
const parts = computed(() => [
  { value: "tables", label: "Tables" },
  ...(props.ws.database || sqlite.value ? [{ value: "diagram", label: "Diagram" }] : []),
  ...(sqlite.value
    ? []
    : [
        { value: "databases", label: "Databases" },
        { value: "users", label: "Users" },
      ]),
]);

type By = "name" | "rows" | "size";
const sort = ref<{ by: By; down: boolean }>({ by: "name", down: false });
function sortBy(by: By): void {
  sort.value = sort.value.by === by ? { by, down: !sort.value.down } : { by, down: by !== "name" };
}
function ordered<T extends { name: string; rows?: number | null; size: number | null }>(list: T[]): T[] {
  const { by, down } = sort.value;
  const sorted = [...list].sort((a, b) =>
    by === "name" ? a.name.localeCompare(b.name, "en", { numeric: true }) : ((a[by] ?? -1) as number) - ((b[by] ?? -1) as number) || a.name.localeCompare(b.name),
  );
  return down ? sorted.reverse() : sorted;
}
const tables = computed(() => ordered(props.ws.objects?.tables ?? []));
const several = computed(() => (props.ws.objects?.schemas.length ?? 0) > 1);
const contents = computed(() => {
  const views = tables.value.filter((t) => t.kind === "view" || t.kind === "materialized_view").length;
  const own = tables.value.length - views;
  const count = (n: number, what: string): string => (n ? `${n.toLocaleString("en-US")} ${what}${n === 1 ? "" : "s"}` : "");
  return [count(own, "table"), count(views, "view")].filter(Boolean).join(" and ");
});
const largest = computed(() => Math.max(1, ...tables.value.map((t) => t.size ?? 0)));
const size = computed(() => tables.value.reduce((n, t) => n + (t.size ?? 0), 0));
const databases = computed(() => ordered(props.ws.databases));

const users = ref<DbUser[] | null>(null);
const usersError = ref<string | null>(null);
async function loadUsers(): Promise<void> {
  usersError.value = null;
  try {
    users.value = await dbUsers(props.ws.id);
  } catch (e) {
    usersError.value = (e as IpcError).message;
  }
}
watch(part, (now) => {
  if (now === "users" && !users.value) void loadUsers();
});

const nameOf = (t: TableEntry): string => (several.value && t.schema ? `${t.schema}.${t.name}` : t.name);
const TH = "h-8 whitespace-nowrap border-b px-3 text-left text-[11.5px] font-medium text-muted-foreground";
const TD = "border-b border-border/60 px-3 py-1.5";

const drawing = ref<InstanceType<typeof DiagramView> | null>(null);
/** Another database, which may not be there to draw. */
watch(
  () => props.ws.database,
  (now) => !now && part.value === "diagram" && !sqlite.value && (part.value = "tables"),
);

defineExpose({
  refresh: () => {
    drawing.value?.refresh();
    void loadObjects(props.ws);
    void loadDatabases(props.ws);
    if (users.value) void loadUsers();
  },
});
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-card" data-testid="overview">
    <div class="flex h-11 shrink-0 items-center gap-1.5 border-b px-3">
      <SegmentedControl :model-value="part" :options="parts" variant="plain" size="md" aria-label="What to list" @update:model-value="part = $event as typeof part" />
      <span class="ml-auto" />
      <template v-if="part === 'tables' && (ws.database || sqlite)">
        <Button v-if="mayChange" variant="ghost" class="h-8 px-2.5 text-[13px]" @click="openDialog = { type: 'create_table', database: ws.database }"><Plus /> Table</Button>
        <Button v-if="mayChange" variant="ghost" class="h-8 px-2.5 text-[13px]" @click="openDialog = { type: 'import', database: ws.database, table: null }"><Upload /> Import</Button>
        <Button variant="ghost" class="h-8 px-2.5 text-[13px]" @click="openDialog = { type: 'export_database', database: ws.database, tables: [] }"><Download /> Export</Button>
      </template>
      <Button v-else-if="part === 'databases' && mayChange" variant="ghost" class="h-8 px-2.5 text-[13px]" @click="openDialog = { type: 'create_database' }"><Plus /> Database</Button>
    </div>
    <DiagramView v-if="part === 'diagram'" ref="drawing" :key="ws.database" :ws="ws" :database="ws.database" />
    <div v-else class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      <template v-if="part === 'tables'">
        <p v-if="ws.objects && tables.length" class="mb-3 text-[13px] text-muted-foreground">
          <span class="font-mono text-foreground">{{ ws.database || opened.address }}</span> has {{ contents }}<template v-if="size">, {{ humaniseBytes(size) }} in all</template>. {{ ENGINES[opened.engine].label }}
          <span class="font-mono text-xs">{{ opened.server.version }}</span>.
        </p>
        <EmptyState
          v-if="!ws.database && !sqlite"
          :icon="Database"
          title="Choose a database"
          description="This connection does not name one, so pick it on the left or from the list of databases."
        >
          <Button variant="outline" @click="part = 'databases'">Show the databases</Button>
        </EmptyState>
        <AsyncState v-else :loading="!ws.objects && !ws.objectsError" :error="ws.objectsError" :empty="!tables.length" @retry="loadObjects(ws)">
          <template #empty>
            <EmptyState :icon="Table2" title="No tables yet" description="Create one here, run the SQL that makes them, or import a dump.">
              <div v-if="mayChange" class="flex gap-2">
                <Button variant="outline" @click="openDialog = { type: 'create_table', database: ws.database }">Create a table</Button>
                <Button variant="outline" @click="openDialog = { type: 'import', database: ws.database, table: null }">Import a dump</Button>
              </div>
            </EmptyState>
          </template>
          <table class="w-full table-fixed border-collapse border text-[13px]">
            <thead class="bg-background">
              <tr>
                <th v-for="h in [['name', 'Name', ''], ['rows', 'Rows', 'w-[110px]'], ['size', 'Size', 'w-[190px]']] as const" :key="h[0]" :class="[TH, h[2]]" :aria-sort="sort.by === h[0] ? (sort.down ? 'descending' : 'ascending') : undefined">
                  <button type="button" :class="cn('flex w-full items-center gap-1 hover:text-foreground', h[0] === 'rows' && 'justify-end')" @click="sortBy(h[0])">
                    {{ h[1] }} <component :is="sort.down ? ArrowDown : ArrowUp" v-if="sort.by === h[0]" class="size-3 text-brand" />
                  </button>
                </th>
                <th :class="[TH, 'max-lg:hidden']">Comment</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in tables" :key="`${t.schema}.${t.name}`" class="cursor-pointer [&:last-child>td]:border-b-0 hover:bg-background" @click="openTable(ws, t)">
                <td :class="TD">
                  <button type="button" class="block max-w-full truncate text-left font-mono text-[12.5px] font-medium hover:underline" :title="nameOf(t)">{{ nameOf(t) }}</button>
                </td>
                <td :class="[TD, 'text-right font-mono text-[12px]']">
                  <span v-if="t.rows !== null">{{ t.rows.toLocaleString("en-US") }}</span>
                  <span v-else class="font-sans text-faint">{{ kindLabel(t.kind) }}</span>
                </td>
                <td :class="TD">
                  <span v-if="t.size !== null" class="flex items-center gap-2.5">
                    <span class="w-[68px] shrink-0 font-mono text-[12px]">{{ humaniseBytes(t.size) }}</span>
                    <span class="h-1.5 flex-1 bg-muted"><span class="block h-full bg-faint/60" :style="{ width: `${Math.max(1, (t.size / largest) * 100)}%` }" /></span>
                  </span>
                </td>
                <td :class="[TD, 'truncate text-muted-foreground max-lg:hidden']" :title="t.comment">{{ t.comment }}</td>
              </tr>
            </tbody>
          </table>
        </AsyncState>
      </template>

      <table v-else-if="part === 'databases'" class="w-full table-fixed border-collapse border text-[13px]">
        <thead class="bg-background">
          <tr>
            <th :class="TH"><button type="button" class="hover:text-foreground" @click="sortBy('name')">Name</button></th>
            <th :class="[TH, 'w-[110px]']"><button type="button" class="hover:text-foreground" @click="sortBy('size')">Size</button></th>
            <th :class="[TH, 'w-[210px] max-lg:hidden']">Encoding</th>
            <th :class="[TH, 'w-12']"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="d in databases"
            :key="d.name"
            class="group cursor-pointer [&:last-child>td]:border-b-0 hover:bg-background"
            @click="chooseDatabase(ws, d.name).then(() => (part = 'tables'))"
          >
            <td :class="TD">
              <span class="flex items-center gap-2">
                <button type="button" class="truncate font-mono text-[12.5px] font-medium hover:underline">{{ d.name }}</button>
                <span v-if="d.name === ws.database" class="flex items-center gap-1.5 text-xs text-muted-foreground"><span class="size-2 bg-live" />open</span>
                <span v-if="d.system" class="text-xs text-faint">system</span>
              </span>
            </td>
            <td :class="[TD, 'font-mono text-[12px]']">{{ d.size !== null ? humaniseBytes(d.size) : "" }}</td>
            <td :class="[TD, 'truncate font-mono text-[12px] text-muted-foreground max-lg:hidden']">{{ d.encoding }}</td>
            <td :class="[TD, '!py-1']">
              <button
                v-if="mayChange && !d.system"
                type="button"
                class="grid size-6 place-items-center text-muted-foreground opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                :aria-label="`Drop ${d.name}`"
                title="Drop"
                @click.stop="applyAndTell(ws, d.name === ws.database ? '' : ws.database, { type: 'drop_database', name: d.name })"
              >
                <Trash2 class="size-3.5" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>

      <AsyncState v-else :loading="!users && !usersError" :error="usersError" :empty="!users?.length" @retry="loadUsers">
        <template #empty><p class="py-10 text-center text-[13px] text-muted-foreground">No users to show.</p></template>
        <table class="w-full table-fixed border-collapse border text-[13px]">
          <thead class="bg-background">
            <tr>
              <th :class="TH">Name</th>
              <th v-if="opened.engine !== 'postgres'" :class="[TH, 'w-[150px]']">From</th>
              <th :class="TH">Can</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="u in users" :key="`${u.name}@${u.host}`" class="[&:last-child>td]:border-b-0">
              <td :class="[TD, 'truncate font-mono text-[12.5px] font-medium']">{{ u.name }}</td>
              <td v-if="opened.engine !== 'postgres'" :class="[TD, 'truncate font-mono text-[12px]']">{{ u.host }}</td>
              <td :class="[TD, 'text-muted-foreground']">
                {{ [u.superuser ? "do everything" : "", u.login ? "" : "not sign in", ...u.notes].filter(Boolean).join(", ") || "sign in" }}
              </td>
            </tr>
          </tbody>
        </table>
      </AsyncState>
    </div>
  </div>
</template>
