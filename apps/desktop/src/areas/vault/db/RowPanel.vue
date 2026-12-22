<script setup lang="ts">
import { ChevronDown, ChevronUp, Copy, X } from "lucide-vue-next";
import { computed, nextTick, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";
import { copyWithToast } from "@/lib/toastActions";
import { cn, humaniseBytes } from "@/lib/utils";

import type { Cell, Input } from "./api";
import type { GridColumn } from "./DataGrid.vue";
import { isCut, shown } from "./grid";
import SqlEditor from "./SqlEditor.vue";

/** One row, a field under the other, with room for long text and JSON. The
 *  field under the grid's cursor is the one that opens up. */
const props = defineProps<{
  title: string;
  /** Changes when another row is shown. */
  row: string;
  columns: GridColumn[];
  values: (Cell | Input | undefined)[];
  changed: boolean[];
  /** The column under the cursor. */
  active: number;
  editable: boolean;
  /** Fetches a value the page has only the start of. */
  whole?: (column: number) => Promise<Cell>;
}>();
const emit = defineEmits<{ edit: [column: number, value: Input]; step: [by: number]; activate: [column: number]; close: [] }>();

const root = ref<HTMLElement | null>(null);
const loaded = reactive<Record<number, Cell>>({});
const loading = ref<number | null>(null);
const failure = ref<{ column: number; message: string } | null>(null);
watch(
  () => props.row,
  () => {
    for (const key of Object.keys(loaded)) delete loaded[Number(key)];
    failure.value = null;
  },
);
watch(
  () => [props.row, props.active],
  () => void nextTick(() => root.value?.querySelector(`[data-field="${props.active}"]`)?.scrollIntoView?.({ block: "nearest" })),
);

type Value = Cell | Input | undefined;
const valueOf = (i: number): Value => (i in loaded && !props.changed[i] ? loaded[i] : props.values[i]);
const cut = (value: Value): boolean => value !== undefined && isCut(value as Cell);
const sizeOf = (value: Value): number => (value && typeof value === "object" && "size" in value ? value.size : 0);
const isDefault = (value: Value): boolean => value === undefined || (typeof value === "object" && value !== null && "default" in value);
const isBinary = (i: number, value: Value): boolean =>
  props.columns[i]!.kind === "binary" || (typeof value === "object" && value !== null && "hex" in value);
const textOf = (value: Value): string => (value === null || value === undefined || isDefault(value) ? "" : shown(value));

const mayEdit = (i: number): boolean =>
  props.editable && (props.columns[i]!.generated ?? null) === null && !cut(valueOf(i)) && !isBinary(i, valueOf(i));

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
/** Numbers a parse would change are left as they are. */
const safeToFormat = (text: string): boolean => !/\d{16,}/.test(text);
const looksJson = (i: number, value: Value): boolean =>
  typeof value === "string" && (props.columns[i]!.kind === "json" || (/^\s*[[{]/.test(value) && pretty(value) !== value.trim()));

const draft = ref<{ column: number; text: string; from: string } | null>(null);
const jsonText = computed(() => {
  const value = valueOf(props.active);
  if (typeof value !== "string") return "";
  return safeToFormat(value) ? pretty(value) : value;
});
function onJson(text: string): void {
  draft.value = text === jsonText.value ? null : { column: props.active, text, from: jsonText.value };
}
function takeJson(): void {
  if (!draft.value) return;
  emit("edit", draft.value.column, draft.value.text);
  draft.value = null;
}
watch(() => [props.row, props.active], () => (draft.value = null));

function onChange(i: number, event: Event): void {
  emit("edit", i, (event.target as HTMLTextAreaElement).value);
}
async function load(i: number): Promise<void> {
  if (!props.whole) return;
  const row = props.row;
  loading.value = i;
  failure.value = null;
  try {
    const value = await props.whole(i);
    if (props.row === row) loaded[i] = value;
  } catch (e) {
    if (props.row === row) failure.value = { column: i, message: (e as IpcError).message };
  } finally {
    loading.value = null;
  }
}
async function copyValue(i: number): Promise<void> {
  if (cut(valueOf(i))) await load(i);
  if (cut(valueOf(i))) return;
  const value = valueOf(i);
  const text = value && typeof value === "object" && "hex" in value ? value.hex : textOf(value);
  await copyWithToast(text, { title: `Copied ${props.columns[i]!.name}` });
}
const rowsFor = (i: number): number => {
  const text = textOf(valueOf(i));
  const lines = text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 40)), 0);
  return Math.min(lines, props.active === i ? 14 : 4);
};

defineExpose({
  focus: () => root.value?.querySelector<HTMLElement>(`[data-field="${props.active}"] textarea, [data-field="${props.active}"] .cm-content`)?.focus(),
});
</script>

<template>
  <aside ref="root" class="flex h-full min-h-0 flex-col bg-card" aria-label="Row" data-testid="row-panel">
    <div class="flex h-10 shrink-0 items-center gap-1 border-b pl-3 pr-1.5">
      <span class="min-w-0 flex-1 truncate text-[13px] font-semibold">{{ title }}</span>
      <Button variant="ghost" class="size-7 p-0" title="Row above" aria-label="Row above" @click="emit('step', -1)"><ChevronUp /></Button>
      <Button variant="ghost" class="size-7 p-0" title="Row below" aria-label="Row below" @click="emit('step', 1)"><ChevronDown /></Button>
      <Button variant="ghost" class="size-7 p-0" title="Close" aria-label="Close the row" @click="emit('close')"><X /></Button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div
        v-for="(c, i) in columns"
        :key="c.name"
        :data-field="i"
        :class="cn('group border-b px-3 py-2', i === active && 'bg-background')"
        @focusin="i !== active && emit('activate', i)"
      >
        <div class="flex h-5 items-center gap-2">
          <span class="max-w-[70%] shrink-0 truncate font-mono text-[12px] font-semibold" :title="c.name">{{ c.name }}</span>
          <span class="min-w-0 truncate font-mono text-[11px] text-faint" :title="c.type_name">{{ c.type_name }}</span>
          <span v-if="changed[i]" class="size-1.5 shrink-0 bg-warning" title="Changed, not saved" />
          <span class="ml-auto flex shrink-0 items-center opacity-0 focus-within:opacity-100 group-hover:opacity-100">
            <button
              v-if="editable && c.nullable && (c.generated ?? null) === null && valueOf(i) !== null"
              type="button"
              class="px-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              @click="emit('edit', i, null)"
            >
              Set NULL
            </button>
            <button
              type="button"
              class="grid size-5 place-items-center text-muted-foreground hover:text-foreground"
              :aria-label="`Copy ${c.name}`"
              title="Copy"
              @click="copyValue(i)"
            >
              <Copy class="size-3" />
            </button>
          </span>
        </div>
        <div v-if="i === active && looksJson(i, valueOf(i)) && !cut(valueOf(i))" class="mt-1">
          <div class="h-[260px] border bg-card">
            <SqlEditor
              :key="`${row}:${i}:${String(valueOf(i)).length}`"
              :model-value="jsonText"
              language="json"
              :readonly="!mayEdit(i)"
              :label="c.name"
              @update:model-value="onJson"
              @save="takeJson"
            />
          </div>
          <div v-if="draft" class="mt-1.5 flex justify-end">
            <Button variant="outline" class="h-7 px-2.5 text-[12px]" @click="takeJson">Take this value</Button>
          </div>
        </div>
        <template v-else>
          <textarea
            :value="textOf(valueOf(i))"
            :rows="rowsFor(i)"
            :readonly="!mayEdit(i)"
            :placeholder="valueOf(i) === null ? 'NULL' : isDefault(valueOf(i)) ? 'default' : 'empty'"
            :class="
              cn(
                'selectable mt-1 block w-full resize-none border border-transparent bg-transparent p-0 font-mono text-[12px] leading-[1.55] outline-none placeholder:italic placeholder:text-faint/80',
                mayEdit(i) && 'focus:border-input focus:bg-card focus:px-2 focus:py-1',
              )
            "
            spellcheck="false"
            :aria-label="c.name"
            @change="onChange(i, $event)"
          />
          <div v-if="cut(valueOf(i))" class="mt-1.5 flex items-center gap-2">
            <Button variant="outline" class="h-7 bg-card px-2.5 text-[12px]" :disabled="loading !== null" @click="load(i)">
              <Spinner v-if="loading === i" class="!size-3" /> Load all of it
            </Button>
            <span class="font-mono text-[11px] text-faint">{{ humaniseBytes(sizeOf(valueOf(i))) }}</span>
          </div>
          <p v-if="failure?.column === i" class="mt-1.5 text-xs text-destructive">{{ failure.message }}</p>
        </template>
        <p v-if="c.comment && i === active" class="mt-1.5 text-xs text-muted-foreground">{{ c.comment }}</p>
      </div>
    </div>
  </aside>
</template>
