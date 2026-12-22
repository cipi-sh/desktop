<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Select from "@/components/ui/Select.vue";

import type { Op, TableColumn } from "./api";
import { needsValue, OPS, usualOp, valueHint } from "./filters";
import type { FilterDraft } from "./workspace";

/** The filters of a table, as rows of column, comparison and value, and a
 *  condition in SQL for the rest. Enter shows the result. */
const props = defineProps<{ draft: FilterDraft; columns: TableColumn[]; changed: boolean; active: boolean }>();
const emit = defineEmits<{ apply: []; clear: [] }>();

const root = ref<HTMLElement | null>(null);
const columnOptions = computed(() => props.columns.map((c) => ({ value: c.name, label: c.name })));
const kindOf = (name: string) => props.columns.find((c) => c.name === name)?.kind ?? "text";

function add(): void {
  const used = new Set(props.draft.filters.map((f) => f.column));
  const column = props.columns.find((c) => !used.has(c.name)) ?? props.columns[0];
  if (!column) return;
  props.draft.filters.push({ column: column.name, op: usualOp(column.kind), value: "" });
  void nextTick(focusLast);
}
function focusLast(): void {
  const fields = root.value?.querySelectorAll<HTMLElement>("[data-value]");
  fields?.[fields.length - 1]?.focus();
}
function remove(at: number): void {
  props.draft.filters.splice(at, 1);
  if (props.active) emit("apply");
}
function setOp(at: number, op: Op): void {
  const filter = props.draft.filters[at]!;
  filter.op = op;
  if (!needsValue(op)) filter.value = "";
}

defineExpose({
  focus: () => {
    if (!props.draft.filters.length) add();
    else focusLast();
  },
});

const FIELD =
  "h-7 min-w-0 border border-input bg-card px-2 font-mono text-[12px] outline-none placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring";
</script>

<template>
  <form ref="root" class="space-y-1.5 border-b bg-background px-3 py-2.5" data-testid="filter-bar" @submit.prevent="emit('apply')">
    <div v-for="(f, i) in draft.filters" :key="i" class="flex items-center gap-1.5">
      <button
        v-if="i === 1"
        type="button"
        class="h-7 w-12 shrink-0 border bg-card text-[12px] font-medium text-brand hover:bg-muted"
        :title="draft.any ? 'One of these is enough. Click to need all of them.' : 'All of these. Click to need only one.'"
        @click="draft.any = !draft.any"
      >
        {{ draft.any ? "or" : "and" }}
      </button>
      <span v-else class="w-12 shrink-0 pl-1 text-[12px] text-muted-foreground">{{ i === 0 ? "Where" : draft.any ? "or" : "and" }}</span>
      <Select
        :model-value="f.column"
        :options="columnOptions"
        aria-label="Column"
        class="h-7 w-[150px] shrink bg-card max-xl:w-[116px] font-mono text-[12px]"
        @update:model-value="f.column = $event"
      />
      <Select
        :model-value="f.op"
        :options="OPS"
        aria-label="Comparison"
        class="h-7 w-[136px] shrink-0 bg-card max-xl:w-[100px] text-[12px]"
        @update:model-value="setOp(i, $event)"
      />
      <input
        v-if="needsValue(f.op)"
        v-model="f.value"
        data-value
        :class="[FIELD, 'flex-1']"
        :placeholder="valueHint(f.op, kindOf(f.column))"
        aria-label="Value"
        spellcheck="false"
        autocomplete="off"
      />
      <span v-else class="flex-1" />
      <button
        type="button"
        class="grid size-7 shrink-0 place-items-center text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label="Remove this filter"
        @click="remove(i)"
      >
        <X class="size-3.5" />
      </button>
    </div>
    <div class="flex items-center gap-1.5">
      <span class="w-12 shrink-0 pl-1 text-[12px] text-muted-foreground">{{ draft.filters.length ? "and" : "Where" }}</span>
      <input
        v-model="draft.raw"
        :class="[FIELD, 'flex-1']"
        placeholder="A condition in SQL, such as total > 100 AND status <> 'paid'"
        aria-label="Condition in SQL"
        spellcheck="false"
        autocomplete="off"
      />
      <Button variant="ghost" class="h-7 gap-1 px-2 text-[12px]" @click="add"><Plus class="!size-3.5" /> Filter</Button>
      <Button v-if="active || draft.filters.length || draft.raw" variant="ghost" class="h-7 px-2 text-[12px]" @click="emit('clear')">
        Clear
      </Button>
      <Button type="submit" variant="outline" class="h-7 bg-card px-3 text-[12px]" :disabled="!changed">Apply</Button>
    </div>
  </form>
</template>
