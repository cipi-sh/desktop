<script setup lang="ts">
import { Copy, Eye, EyeOff, GripVertical, Plus, Search, X } from "lucide-vue-next";
import { computed, nextTick, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import { copyWithToast } from "@/lib/toastActions";

import { append, duplicates, isKey, isSecret, MAX_VARS, move, parse, removeAt, setValue, type Entry } from "./text";

/** The variables of a `.env`, each on a line of its own to be changed in
 *  place. Secrets stay covered until asked for. */
const props = defineProps<{ base: string; entries: Entry[] }>();
const text = defineModel<string>({ required: true });

const filter = ref("");
const shown = reactive(new Set<string>());
const box = ref<HTMLElement | null>(null);
const was = computed(() => new Map(parse(props.base).entries.map(({ key, value }) => [key, value])));
const twice = computed(() => new Set(duplicates(props.entries)));
/** An id that stays with a variable while others come and go above it. */
const rows = computed(() => {
  const seen = new Map<string, number>();
  return props.entries.map((entry, index) => {
    const n = (seen.get(entry.key) ?? 0) + 1;
    seen.set(entry.key, n);
    const before = was.value.get(entry.key);
    return { ...entry, index, id: `${entry.key}/${n}`, secret: isSecret(entry.key), state: before === undefined ? "new" : before !== entry.value ? "changed" : "" };
  });
});
const found = computed(() => rows.value.filter(({ key }) => key.toLowerCase().includes(filter.value.trim().toLowerCase())));
const secrets = computed(() => rows.value.filter(({ secret }) => secret).map(({ id }) => id));
const all = computed(() => secrets.value.length > 0 && secrets.value.every((id) => shown.has(id)));
const flip = (id: string): unknown => (shown.has(id) ? shown.delete(id) : shown.add(id));
const flipAll = (): void => (all.value ? shown.clear() : secrets.value.forEach((id) => shown.add(id)));

const next = reactive({ key: "", value: "" });
const taken = computed(() => rows.value.some(({ key }) => key === next.key.trim()));
const wrong = computed(() => {
  const key = next.key.trim();
  if (key === "") return null;
  if (!isKey(key)) return "Letters, digits and _ only, not starting with a digit.";
  if (taken.value) return `${key} is in the list already. Change it there.`;
  return rows.value.length >= MAX_VARS ? `${MAX_VARS} variables at most.` : null;
});
async function add(): Promise<void> {
  if (!next.key.trim() || wrong.value) return;
  text.value = append(text.value, next.key.trim(), next.value);
  Object.assign(next, { key: "", value: "" });
  filter.value = "";
  await nextTick();
  box.value?.querySelector<HTMLInputElement>("[data-new-key]")?.focus();
}
/** A whole line pasted as the name is a name and its value. */
function pasted(event: ClipboardEvent): void {
  const entry = parse(event.clipboardData?.getData("text") ?? "").entries;
  if (entry.length !== 1 || !entry[0]) return;
  event.preventDefault();
  Object.assign(next, { key: entry[0].key, value: entry[0].value });
}

/** The row being moved, and the one whose place it would take. */
const drag = reactive<{ from: number | null; to: number | null }>({ from: null, to: null });
function start(event: PointerEvent, index: number): void {
  if (filter.value || event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  Object.assign(drag, { from: index, to: index });
}
function over(event: PointerEvent): void {
  if (drag.from === null) return;
  const lines = [...(box.value?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
  const under = lines.findIndex((line) => event.clientY < line.getBoundingClientRect().bottom);
  drag.to = under === -1 ? lines.length - 1 : under;
}
function drop(): void {
  if (drag.from !== null && drag.to !== null && drag.from !== drag.to) text.value = move(text.value, drag.from, drag.to);
  Object.assign(drag, { from: null, to: null });
}
async function step(id: string, from: number, to: number): Promise<void> {
  if (filter.value || to < 0 || to >= rows.value.length) return;
  text.value = move(text.value, from, to);
  await nextTick();
  box.value?.querySelector<HTMLElement>(`[data-grip="${CSS.escape(id)}"]`)?.focus();
}
const TOOL = "grid size-8 shrink-0 place-items-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";
</script>

<template>
  <div ref="box">
    <div class="flex items-center gap-2 border-b px-5 py-3">
      <div class="relative min-w-0 flex-1">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <Input v-model="filter" class="h-8 pl-8 text-[13px]" placeholder="Find a variable" aria-label="Find a variable" />
      </div>
      <Button v-if="secrets.length" variant="ghost" size="sm" @click="flipAll"><component :is="all ? EyeOff : Eye" />{{ all ? "Hide the secrets" : "Show the secrets" }}</Button>
    </div>
    <p v-if="rows.length === 0" class="border-b px-5 py-6 text-[13px] text-muted-foreground">The file has no variables yet. Add the first below, or paste a whole block.</p>
    <p v-else-if="found.length === 0" class="border-b px-5 py-6 text-[13px] text-muted-foreground">No variable is called like that. <button type="button" class="underline underline-offset-2 hover:text-foreground" @click="filter = ''">Show all {{ rows.length }}</button></p>
    <ul v-else :class="drag.from !== null ? 'select-none' : ''">
      <li
        v-for="row in found"
        :key="row.id"
        data-row
        class="group relative flex items-center gap-2 border-b py-1.5 pl-2 pr-3 focus-within:bg-secondary/40"
        :class="[drag.from === row.index ? 'opacity-40' : '', drag.to === row.index && drag.from !== null && drag.from !== row.index ? (drag.from < row.index ? 'border-b-live' : 'shadow-[inset_0_1px_0_0_hsl(var(--live))]') : '']"
      >
        <span v-if="row.state" class="absolute inset-y-0 left-0 w-0.5" :class="row.state === 'new' ? 'bg-live' : 'bg-warning'" :title="row.state === 'new' ? 'New' : 'Changed'" />
        <button
          type="button"
          class="grid h-8 w-6 shrink-0 cursor-grab touch-none place-items-center text-faint hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:opacity-30"
          :data-grip="row.id"
          :disabled="filter !== ''"
          :aria-label="`Move ${row.key}, with the arrow keys`"
          title="Drag it, or use the arrow keys"
          @pointerdown="start($event, row.index)"
          @pointermove="over"
          @pointerup="drop"
          @pointercancel="drop"
          @keydown.up.prevent="step(row.id, row.index, row.index - 1)"
          @keydown.down.prevent="step(row.id, row.index, row.index + 1)"
        ><GripVertical class="size-3.5" /></button>
        <label :for="`env-${row.id}`" class="w-[34%] min-w-0 shrink-0 cursor-text">
          <span class="block truncate font-mono text-[12.5px]" :title="row.key">{{ row.key }}</span>
          <span v-if="twice.has(row.key) || row.loose" class="block truncate text-[11px] text-warning">{{ twice.has(row.key) ? "In the file twice" : "Spaces without quotes" }}</span>
        </label>
        <p v-if="row.span > 1" class="flex-1 px-3 text-[13px] text-muted-foreground">{{ row.span }} lines. Change it as text.</p>
        <Input
          v-else
          :id="`env-${row.id}`"
          class="h-8 min-w-0 flex-1 bg-transparent font-mono text-[12.5px]"
          :type="row.secret && !shown.has(row.id) ? 'password' : 'text'"
          :model-value="row.value"
          autocomplete="off"
          spellcheck="false"
          @update:model-value="(value) => (text = setValue(text, row.index, String(value), base))"
        />
        <div class="flex shrink-0">
          <button v-if="row.secret && row.span === 1" type="button" :class="TOOL" :aria-label="`${shown.has(row.id) ? 'Hide' : 'Show'} ${row.key}`" :aria-pressed="shown.has(row.id)" @click="flip(row.id)"><component :is="shown.has(row.id) ? EyeOff : Eye" class="size-4" /></button>
          <span v-else class="size-8" />
          <button type="button" :class="TOOL" :aria-label="`Copy the value of ${row.key}`" title="Copy the value" @click="copyWithToast(row.value, { title: `${row.key} copied` })"><Copy class="size-3.5" /></button>
          <button type="button" :class="[TOOL, 'hover:!text-destructive']" :aria-label="`Remove ${row.key}`" title="Remove" @click="text = removeAt(text, row.index)"><X class="size-4" /></button>
        </div>
      </li>
    </ul>
    <form class="flex items-start gap-2 py-3 pl-10 pr-5" @submit.prevent="add">
      <div class="w-[34%] shrink-0">
        <Input v-model="next.key" data-new-key class="h-8 font-mono text-[12.5px]" placeholder="NEW_VARIABLE" aria-label="Name of the new variable" autocomplete="off" spellcheck="false" :aria-invalid="!!wrong" @paste="pasted" />
        <p v-if="wrong" class="mt-1 text-xs text-destructive">{{ wrong }}</p>
      </div>
      <Input v-model="next.value" class="h-8 min-w-0 flex-1 font-mono text-[12.5px]" placeholder="value" aria-label="Value of the new variable" autocomplete="off" spellcheck="false" />
      <Button type="submit" variant="outline" size="sm" :disabled="!next.key.trim() || !!wrong"><Plus /> Add</Button>
    </form>
  </div>
</template>
