<script setup lang="ts">
import { ArrowUpRight, KeyRound, Pencil, Plus, Trash2 } from "lucide-vue-next";
import { computed, onMounted } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";

import type { Action, ForeignKey, TableColumn } from "./api";
import { applyAndTell } from "./changes";
import { openDialog } from "./dialogs";
import { loadTable, openTable, type TableTab, type Workspace } from "./workspace";

/** The columns, keys and indexes of a table, and changes to them. */
const props = defineProps<{ ws: Workspace; tab: TableTab }>();

onMounted(() => {
  if (!props.tab.table && !props.tab.loading) void loadTable(props.ws, props.tab, { fresh: true });
});

const table = computed(() => props.tab.table);
const mayChange = computed(() => !props.ws.opened!.read_only && table.value?.kind === "table");
const place = computed(() => ({ schema: props.tab.schema, table: props.tab.name }));
const target = computed(() => ({ database: props.tab.database, table: { schema: props.tab.schema, name: props.tab.name } }));
const primary = computed(() => table.value?.indexes.find((i) => i.primary)?.columns ?? []);

const change = (action: Action): void => void applyAndTell(props.ws, props.tab.database, action);
function defaultOf(c: TableColumn): string {
  if (c.auto) return "auto";
  if (c.generated !== null) return `= ${c.generated}`;
  return c.default ?? "";
}
const named = (schema: string, name: string): string => (schema && schema !== props.tab.schema ? `${schema}.${name}` : name);
const rule = (k: ForeignKey): string =>
  [k.on_delete !== "NO ACTION" && k.on_delete ? `on delete ${k.on_delete.toLowerCase()}` : "", k.on_update !== "NO ACTION" && k.on_update ? `on update ${k.on_update.toLowerCase()}` : ""]
    .filter(Boolean)
    .join(", ");
const go = (schema: string, name: string): void => void openTable(props.ws, { schema, name, kind: "table" }, { view: "structure" });

const TH = "h-8 whitespace-nowrap border-b px-3 text-left text-[11.5px] font-medium text-muted-foreground";
const TD = "border-b border-border/60 px-3 py-1.5 align-top";
const ACTION = "grid size-6 place-items-center text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100";
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto bg-card" data-testid="structure">
    <AsyncState v-if="!table" :loading="!tab.error" :error="tab.error" pad="py-16 px-6" @retry="loadTable(ws, tab, { fresh: true })" />
    <div v-else class="space-y-8 px-5 py-5">
      <section>
        <div class="mb-2 flex h-8 items-center gap-2">
          <h3 class="font-display text-[15px] font-semibold">Columns</h3>
          <span class="font-mono text-xs text-faint">{{ table.columns.length }}</span>
          <Button v-if="mayChange" variant="outline" class="ml-auto h-7 px-2.5 text-[12px]" @click="openDialog = { type: 'column', ...target, column: null }">
            <Plus class="!size-3.5" /> Column
          </Button>
        </div>
        <div class="overflow-x-auto border">
          <table class="w-full border-collapse font-mono text-[12px]">
            <thead class="bg-background font-sans">
              <tr>
                <th :class="TH">Name</th>
                <th :class="TH">Type</th>
                <th :class="TH">NULL</th>
                <th :class="TH">Default</th>
                <th :class="TH">Comment</th>
                <th v-if="mayChange" :class="[TH, 'w-16']"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in table.columns" :key="c.name" class="group [&:last-child>td]:border-b-0 hover:bg-background">
                <td :class="TD">
                  <span class="flex items-center gap-1.5 font-semibold">
                    {{ c.name }}
                    <KeyRound v-if="primary.includes(c.name)" class="size-3 text-brand" aria-label="Primary key" />
                  </span>
                </td>
                <td :class="[TD, 'max-w-[260px] break-words']">{{ c.type_name }}</td>
                <td :class="[TD, c.nullable ? '' : 'text-faint']">{{ c.nullable ? "yes" : "no" }}</td>
                <td :class="[TD, 'max-w-[220px] break-words', (c.auto || c.generated !== null) && 'text-faint']">{{ defaultOf(c) }}</td>
                <td :class="[TD, 'max-w-[260px] break-words font-sans text-muted-foreground']">{{ c.comment }}</td>
                <td v-if="mayChange" :class="[TD, '!py-1']">
                  <span class="flex justify-end">
                    <button
                      type="button"
                      :class="ACTION"
                      :aria-label="`Change ${c.name}`"
                      title="Change"
                      @click="openDialog = { type: 'column', ...target, column: c }"
                    >
                      <Pencil class="size-3.5" />
                    </button>
                    <button
                      type="button"
                      :class="[ACTION, 'hover:!text-destructive']"
                      :aria-label="`Drop ${c.name}`"
                      title="Drop"
                      @click="change({ type: 'drop_column', ...place, name: c.name })"
                    >
                      <Trash2 class="size-3.5" />
                    </button>
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="table.kind !== 'view'">
        <div class="mb-2 flex h-8 items-center gap-2">
          <h3 class="font-display text-[15px] font-semibold">Indexes</h3>
          <span class="font-mono text-xs text-faint">{{ table.indexes.length }}</span>
          <Button
            v-if="mayChange"
            variant="outline"
            class="ml-auto h-7 px-2.5 text-[12px]"
            @click="openDialog = { type: 'index', ...target, columns: table.columns, taken: table.indexes }"
          >
            <Plus class="!size-3.5" /> Index
          </Button>
        </div>
        <ul v-if="table.indexes.length" class="border font-mono text-[12px]">
          <li v-for="i in table.indexes" :key="i.name" class="group flex min-h-9 items-center gap-3 border-b border-border/60 px-3 py-1 last:border-b-0 hover:bg-background">
            <span class="min-w-0 truncate font-semibold" :title="i.name">{{ i.name }}</span>
            <span class="min-w-0 truncate text-muted-foreground">{{ i.columns.join(", ") }}</span>
            <span v-if="i.condition" class="min-w-0 truncate text-faint">where {{ i.condition }}</span>
            <span class="ml-auto shrink-0 font-sans text-xs text-faint">
              {{ [i.primary ? "primary" : i.unique ? "unique" : "", i.method.toLowerCase()].filter(Boolean).join(", ") }}
            </span>
            <button
              v-if="mayChange && !i.primary"
              type="button"
              :class="[ACTION, 'hover:!text-destructive']"
              :aria-label="`Drop ${i.name}`"
              title="Drop"
              @click="change({ type: 'drop_index', ...place, name: i.name })"
            >
              <Trash2 class="size-3.5" />
            </button>
            <span v-else-if="mayChange" class="w-6 shrink-0" />
          </li>
        </ul>
        <p v-else class="text-[13px] text-muted-foreground">No indexes.</p>
      </section>

      <section v-if="table.kind === 'table'">
        <div class="mb-2 flex h-8 items-center gap-2">
          <h3 class="font-display text-[15px] font-semibold">Foreign keys</h3>
          <span class="font-mono text-xs text-faint">{{ table.foreign_keys.length }}</span>
          <Button
            v-if="mayChange && ws.opened?.engine !== 'sqlite'"
            variant="outline"
            class="ml-auto h-7 px-2.5 text-[12px]"
            @click="openDialog = { type: 'foreign_key', ...target, columns: table.columns }"
          >
            <Plus class="!size-3.5" /> Foreign key
          </Button>
        </div>
        <ul v-if="table.foreign_keys.length" class="border font-mono text-[12px]">
          <li v-for="k in table.foreign_keys" :key="k.name" class="group flex min-h-9 items-center gap-3 border-b border-border/60 px-3 py-1 last:border-b-0 hover:bg-background">
            <span class="shrink-0 font-semibold">{{ k.columns.join(", ") }}</span>
            <button type="button" class="flex min-w-0 items-center gap-1 text-brand hover:underline" @click="go(k.to_schema, k.to_table)">
              <span class="truncate">{{ named(k.to_schema, k.to_table) }}.{{ k.to_columns.join(", ") }}</span>
              <ArrowUpRight class="size-3 shrink-0" />
            </button>
            <span class="ml-auto truncate font-sans text-xs text-faint" :title="k.name">{{ rule(k) || k.name }}</span>
            <button
              v-if="mayChange && ws.opened?.engine !== 'sqlite'"
              type="button"
              :class="[ACTION, 'hover:!text-destructive']"
              :aria-label="`Drop ${k.name}`"
              title="Drop"
              @click="change({ type: 'drop_foreign_key', ...place, name: k.name })"
            >
              <Trash2 class="size-3.5" />
            </button>
          </li>
        </ul>
        <p v-else class="text-[13px] text-muted-foreground">It points to no other table.</p>
        <p v-if="table.referenced_by.length" class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
          Pointed to by
          <button
            v-for="k in table.referenced_by"
            :key="`${k.schema}.${k.table}.${k.name}`"
            type="button"
            class="font-mono text-[12px] text-brand hover:underline"
            @click="go(k.schema, k.table)"
          >
            {{ named(k.schema, k.table) }}.{{ k.columns.join(", ") }}
          </button>
        </p>
      </section>

      <section v-if="table.checks.length">
        <h3 class="mb-2 font-display text-[15px] font-semibold">Checks</h3>
        <ul class="border font-mono text-[12px]">
          <li v-for="c in table.checks" :key="c" class="selectable border-b border-border/60 px-3 py-2 last:border-b-0">{{ c }}</li>
        </ul>
      </section>
      <section v-if="table.triggers.length">
        <h3 class="mb-2 font-display text-[15px] font-semibold">Triggers</h3>
        <ul class="border font-mono text-[12px]">
          <li v-for="t in table.triggers" :key="t.name" class="flex gap-3 border-b border-border/60 px-3 py-2 last:border-b-0">
            <span class="font-semibold">{{ t.name }}</span><span class="text-muted-foreground">{{ t.timing }}</span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
