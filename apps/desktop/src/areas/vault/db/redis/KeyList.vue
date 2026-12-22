<script setup lang="ts">
import { Download, Ellipsis, Plus, RefreshCw, Search, Trash2, Upload, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { cn } from "@/lib/utils";

import type { KeyInfo } from "../api";
import type { Workspace } from "../workspace";
import { chooseKeyspace, deleteKeys, KEY_KINDS, lifetime, shortLifetime, loadKeyspaces, nameOf, openKey, redisSpace, sameName, scan } from "./store";

/** The keys of a database, looked for with SCAN: a server is never held up to
 *  list them all, so on a large one the list grows as it is asked to. */
const props = defineProps<{ ws: Workspace }>();
const emit = defineEmits<{ create: []; export: []; import: [] }>();

const ROW = 26;
const space = computed(() => redisSpace(props.ws));
const readOnly = computed(() => props.ws.opened!.read_only);

const databases = computed(() => {
  const known = new Map(space.value.databases.map((d) => [d.index, d.keys]));
  if (!known.has(space.value.database)) known.set(space.value.database, 0);
  return [...known.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, keys]) => ({ value: String(index), label: `Database ${index}, ${keys.toLocaleString("en-US")} ${keys === 1 ? "key" : "keys"}` }));
});
const kinds = [{ value: "", label: "Every type" }, ...KEY_KINDS.map((k) => ({ value: k, label: k }))];

const field = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);
const top = ref(0);
const height = ref(600);
let observer: ResizeObserver | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  if (!space.value.scanned && !space.value.scanning) {
    void loadKeyspaces(props.ws);
    void scan(props.ws);
  }
  if (typeof ResizeObserver === "undefined" || !list.value) return;
  observer = new ResizeObserver(() => {
    if (list.value?.clientHeight) height.value = list.value.clientHeight;
  });
  observer.observe(list.value);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  clearTimeout(timer);
});

const first = computed(() => Math.max(0, Math.floor(top.value / ROW) - 8));
const windowed = computed(() =>
  space.value.keys.slice(first.value, Math.ceil((top.value + height.value) / ROW) + 8).map((key, i) => ({ key, at: first.value + i })),
);

function onSearch(event: Event): void {
  space.value.search = (event.target as HTMLInputElement).value;
  clearTimeout(timer);
  timer = setTimeout(() => void scan(props.ws), 250);
}
function clearSearch(): void {
  space.value.search = "";
  void scan(props.ws);
}
function step(by: number): void {
  const { keys, selected } = space.value;
  if (!keys.length) return;
  const at = keys.findIndex((k) => sameName(k.name, selected));
  const next = Math.min(Math.max(at < 0 ? 0 : at + by, 0), keys.length - 1);
  void openKey(props.ws, keys[next]!.name);
  const el = list.value;
  if (!el) return;
  if (next * ROW < el.scrollTop) el.scrollTop = next * ROW;
  else if ((next + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (next + 1) * ROW - el.clientHeight;
}
function onKey(event: KeyboardEvent): void {
  if (event.key === "ArrowDown") step(1);
  else if (event.key === "ArrowUp") step(-1);
  else if (event.key === "Enter" && event.target === field.value) {
    clearTimeout(timer);
    void scan(props.ws);
  } else if (event.key === "Escape" && space.value.search) clearSearch();
  else return;
  event.preventDefault();
}

const MARKS: Record<string, string> = { string: "str", hash: "hash", list: "list", set: "set", zset: "zset", stream: "strm" };
const markOf = (key: KeyInfo): string => MARKS[key.kind] ?? key.kind.slice(0, 4);
/** A long name loses its middle: keys with the same start differ at the end. */
function halves(key: KeyInfo): [string, string] {
  const name = nameOf(key.name);
  return name.length > 16 ? [name.slice(0, -8), name.slice(-8)] : [name, ""];
}
const hint = (key: KeyInfo): string => `${nameOf(key.name)}, ${key.kind}${key.ttl_ms === null ? "" : `, gone in ${lifetime(key.ttl_ms)}`}`;

defineExpose({
  focus: () => {
    field.value?.focus();
    field.value?.select();
  },
});
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="key-list">
    <div class="space-y-2 border-b p-2">
      <Select :model-value="String(space.database)" :options="databases" aria-label="Database" class="h-9 w-full text-[13px]" @update:model-value="chooseKeyspace(ws, Number($event))" />
      <div class="relative">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <input
          ref="field"
          :value="space.search"
          class="h-8 w-full border border-input bg-card pl-8 pr-8 font-mono text-[12.5px] outline-none placeholder:font-sans placeholder:text-[13px] placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring"
          placeholder="Find keys, or user:*"
          aria-label="Find keys"
          spellcheck="false"
          autocomplete="off"
          @input="onSearch"
          @keydown="onKey"
        />
        <button v-if="space.search" type="button" class="absolute right-0 top-0 grid size-8 place-items-center text-muted-foreground hover:text-foreground" aria-label="Clear the search" @click="clearSearch">
          <X class="size-3.5" />
        </button>
        <button v-else type="button" class="absolute right-0 top-0 grid size-8 place-items-center text-faint hover:text-foreground" title="Look again" aria-label="Look again" @click="scan(ws)">
          <RefreshCw :class="cn('size-3.5', space.scanning && 'animate-spin')" />
        </button>
      </div>
      <div class="flex items-center gap-1">
        <Select
          :model-value="space.kind"
          :options="kinds"
          aria-label="Type"
          class="h-7 min-w-0 flex-1 text-[12px]"
          @update:model-value="
            space.kind = $event;
            scan(ws);
          "
        />
        <Button v-if="!readOnly" variant="ghost" class="size-7 p-0" title="New key" aria-label="New key" @click="emit('create')"><Plus /></Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" class="size-7 p-0" title="More" aria-label="More"><Ellipsis /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem @select="emit('export')"><Download class="size-3.5" /> Export keys</DropdownMenuItem>
            <DropdownMenuItem v-if="!readOnly" @select="emit('import')"><Upload class="size-3.5" /> Import keys</DropdownMenuItem>
            <DropdownMenuItem v-if="!readOnly && space.keys.length" class="text-destructive" @select="deleteKeys(ws, space.keys.map((k) => k.name))">
              <Trash2 class="size-3.5" /> Delete the {{ space.keys.length.toLocaleString("en-US") }} listed
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    <div ref="list" class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-1 outline-none" tabindex="0" role="listbox" aria-label="Keys" @scroll.passive="top = list?.scrollTop ?? 0" @keydown="onKey">
      <div v-if="space.error" class="px-3 py-4 text-[13px]">
        <p class="font-medium">The keys could not be listed</p>
        <p class="selectable mt-1 break-words text-xs leading-relaxed text-muted-foreground">{{ space.error }}</p>
        <Button variant="outline" size="sm" class="mt-3" @click="scan(ws)">Try again</Button>
      </div>
      <div v-else-if="!space.scanned" class="flex justify-center py-8"><Spinner class="size-4" /></div>
      <p v-else-if="!space.keys.length && !space.scanning" class="px-3 py-4 text-[13px] text-muted-foreground">
        {{ space.search || space.kind ? "No key matches." : "This database is empty." }}
      </p>
      <div class="relative" :style="{ height: `${space.keys.length * ROW}px` }">
        <button
          v-for="{ key, at } in windowed"
          :key="JSON.stringify(key.name)"
          type="button"
          tabindex="-1"
          role="option"
          :aria-selected="sameName(key.name, space.selected)"
          :title="hint(key)"
          :class="cn('absolute inset-x-0 flex items-center gap-2 px-3 text-left', sameName(key.name, space.selected) ? 'bg-selected font-medium' : 'hover:bg-muted')"
          :style="{ top: `${at * ROW}px`, height: `${ROW}px` }"
          @click="openKey(ws, key.name)"
        >
          <span class="w-8 shrink-0 font-mono text-[10.5px] text-faint">{{ markOf(key) }}</span>
          <span class="flex min-w-0 font-mono text-[12.5px]"><span class="truncate">{{ halves(key)[0] }}</span><span class="shrink-0 whitespace-pre">{{ halves(key)[1] }}</span></span>
          <span v-if="key.ttl_ms !== null" class="ml-auto shrink-0 font-mono text-[10.5px] text-faint">{{ shortLifetime(key.ttl_ms) }}</span>
        </button>
      </div>
      <div v-if="space.keys.length" class="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
        <span>{{ space.keys.length.toLocaleString("en-US") }} {{ space.cursor === null ? "found" : "so far" }}</span>
        <button v-if="space.cursor !== null" type="button" class="font-medium text-brand hover:underline disabled:opacity-50" :disabled="space.scanning" @click="scan(ws, true)">
          {{ space.scanning ? "Looking" : "Find more" }}
        </button>
      </div>
    </div>
  </div>
</template>
