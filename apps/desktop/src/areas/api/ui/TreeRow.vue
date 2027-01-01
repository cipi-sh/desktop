<script setup lang="ts">
import { Braces, ChevronRight, Copy, Ellipsis, FolderPlus, Folder as FolderIcon, FolderInput, Pencil, Plus, Play, Share, Trash2 } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";

import { move, newFolder, placeOf, titleOf, type Collection, type Item } from "../lib/model";
import { closeTab, dialogs, query, renaming, tabs, unfold, unfolded } from "../state";
import { useApi } from "../store";
import Method from "./Method.vue";

/** A collection, a folder or a request of the sidebar, with what is in it. */
const props = defineProps<{ item: Item | Collection; depth: number; words: string }>();

const api = useApi();
const route = useRoute();
const router = useRouter();

const id = computed(() => props.item.id);
const collection = computed(() => ("kind" in props.item ? null : props.item));
const request = computed(() => ("kind" in props.item && props.item.kind === "request" ? props.item : null));
const name = computed(() => (request.value ? titleOf(request.value) : props.item.name));
const to = computed(() => (collection.value ? `/api/c/${id.value}` : request.value ? `/api/r/${id.value}` : ""));
const active = computed(() => route.path === to.value);
const open = computed(() => !request.value && (!!props.words || unfolded.has(id.value)));
const holds = (item: Item): boolean => (item.kind === "folder" ? item.name.toLowerCase().includes(props.words) || item.items.some(holds) : `${item.method} ${titleOf(item)} ${item.url}`.toLowerCase().includes(props.words));
const inside = computed(() => {
  const all = list();
  return props.words && !props.item.name.toLowerCase().includes(props.words) ? all.filter(holds) : all;
});

function click(): void {
  if (!to.value) return unfold(id.value);
  if (collection.value) unfold(id.value, active.value ? undefined : true);
  void router.push(to.value);
}

// ── renaming ──
const field = ref<HTMLInputElement | null>(null);
watch(
  () => renaming.value === id.value,
  (now) => now && void nextTick(() => field.value?.select()),
);
function rename(text: string): void {
  if (renaming.value !== id.value) return;
  renaming.value = null;
  if (text.trim()) (props.item as { name: string }).name = text.trim();
}

// ── its menu ──
const list = (): Item[] => ("items" in props.item ? props.item.items : []);
function addRequest(): void {
  const based = (collection.value ?? api.collectionOf(id.value))?.variables.some((v) => v.name === "base_url");
  const r = api.addRequest(list(), { url: based ? "{{base_url}}/" : "" });
  unfold(id.value, true);
  void router.push(`/api/r/${r.id}`);
}
function addFolder(): void {
  const folder = newFolder("New folder");
  list().push(folder);
  unfold(id.value, true);
  unfold(folder.id, true);
  renaming.value = folder.id;
}
function copy(): void {
  const made = api.duplicate(id.value);
  if (made?.kind === "request") void router.push(`/api/r/${made.id}`);
}
function drop(): void {
  const gone = name.value;
  const was = active.value;
  const shown = tabs.value.includes(id.value) ? closeTab(id.value) : null;
  const back = api.remove(id.value);
  if (was || !api.requestOf(String(route.params.id ?? ""))) void router.replace(shown ? `/api/r/${shown}` : "/api");
  if (back) useToast().info(`${gone} was removed`, undefined, 8000, { label: "Undo", run: back });
}
/** Every place it can go, but those inside it. */
const places = computed(() => {
  const out: { label: string; items: Item[]; depth: number }[] = [];
  const see = (items: Item[], depth: number): void => items.forEach((i) => {
    if (i.kind !== "folder" || i.id === id.value) return;
    out.push({ label: i.name, items: i.items, depth });
    see(i.items, depth + 1);
  });
  for (const c of api.workspace.collections) {
    out.push({ label: c.name, items: c.items, depth: 0 });
    see(c.items, 1);
  }
  return out;
});
function go(into: Item[]): void {
  for (const from of [api.workspace.loose as Item[], ...api.workspace.collections.map((c) => c.items)]) if (placeOf(from, id.value)) return void move(from, id.value, into, null);
}
const status = computed(() => {
  const done = request.value ? api.answers.get(id.value) : undefined;
  return !done ? "" : done.error || done.results.some((r) => !r.ok) || (done.exchange?.status ?? 0) >= 500 ? "bad" : (done.exchange?.status ?? 0) >= 400 ? "warn" : "ok";
});
</script>

<template>
  <li role="treeitem" :aria-expanded="request ? undefined : open" :aria-selected="active">
    <div class="group relative flex h-[30px] items-center border-l-[3px] text-[13px]" :class="active ? 'border-live bg-selected font-medium' : 'border-transparent hover:bg-secondary'">
      <input v-if="renaming === item.id" ref="field" :value="item.name" class="mx-2 h-6 min-w-0 flex-1 border border-ring bg-card px-1.5 outline-none" :style="{ marginLeft: `${12 + depth * 14}px` }" aria-label="Name" @keydown.enter="rename(($event.target as HTMLInputElement).value)" @keydown.esc.stop="renaming = null" @blur="rename(($event.target as HTMLInputElement).value)" />
      <button v-else type="button" data-nav-row class="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-2 text-left focus-visible:outline-offset-[-2px]" :style="{ paddingLeft: `${8 + depth * 14}px` }" :title="request ? `${request.method} ${request.url}` : item.name" data-testid="tree-row" @click="click" @dblclick="renaming = item.id">
        <Method v-if="request" :method="request.method" />
        <template v-else>
          <ChevronRight class="size-3.5 shrink-0 text-faint transition-transform" :class="open && 'rotate-90'" aria-hidden="true" @click.stop="unfold(item.id)" />
          <component :is="collection ? Braces : FolderIcon" class="size-3.5 shrink-0" :class="collection ? 'text-brand' : 'text-faint'" aria-hidden="true" />
        </template>
        <span class="min-w-0 flex-1 truncate" :class="[collection && 'font-medium', request && !active && 'text-muted-foreground group-hover:text-foreground']">{{ name }}</span>
        <span v-if="status" class="size-1.5 shrink-0 group-hover:hidden" :class="{ 'bg-live': status === 'ok', 'bg-warning': status === 'warn', 'bg-destructive': status === 'bad' }" aria-hidden="true" />
      </button>
      <DropdownMenu v-if="renaming !== item.id">
        <DropdownMenuTrigger as-child><button type="button" class="mr-1 grid size-6 shrink-0 place-items-center text-faint opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100" :aria-label="`What to do with ${name}`" data-testid="tree-menu"><Ellipsis class="size-4" /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-52">
          <template v-if="!request">
            <DropdownMenuItem @select="addRequest"><Plus class="size-4" />New request</DropdownMenuItem>
            <DropdownMenuItem @select="addFolder"><FolderPlus class="size-4" />New folder</DropdownMenuItem>
          </template>
          <template v-if="collection">
            <DropdownMenuItem @select="router.push(`/api/c/${item.id}?tab=run`)"><Play class="size-4" />Run all of it</DropdownMenuItem>
            <DropdownMenuItem @select="dialogs.export = collection"><Share class="size-4" />Export</DropdownMenuItem>
          </template>
          <DropdownMenuSeparator v-if="!request" />
          <DropdownMenuItem @select="renaming = item.id"><Pencil class="size-4" />Rename</DropdownMenuItem>
          <template v-if="!collection">
            <DropdownMenuItem @select="copy"><Copy class="size-4" />Duplicate</DropdownMenuItem>
            <DropdownMenuSub v-if="places.length">
              <DropdownMenuSubTrigger><FolderInput class="size-4" />Move to</DropdownMenuSubTrigger>
              <DropdownMenuSubContent class="scrollbar-slim max-h-80 w-56 overflow-y-auto"><DropdownMenuItem v-for="(p, i) in places" :key="i" :style="{ paddingLeft: `${8 + p.depth * 12}px` }" @select="go(p.items)"><span class="truncate">{{ p.label }}</span></DropdownMenuItem></DropdownMenuSubContent>
            </DropdownMenuSub>
          </template>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="text-destructive" @select="drop"><Trash2 class="size-4" />Remove</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <ul v-if="open" role="group">
      <TreeRow v-for="child in inside" :key="child.id" :item="child" :depth="depth + 1" :words="words && !item.name.toLowerCase().includes(words) ? words : ''" />
      <li v-if="!inside.length && !query" class="py-1 text-[12.5px] text-faint" :style="{ paddingLeft: `${30 + depth * 14}px` }">Nothing in it yet</li>
    </ul>
  </li>
</template>
