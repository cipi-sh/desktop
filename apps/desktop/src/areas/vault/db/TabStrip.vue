<script setup lang="ts">
import { FileCode2, FunctionSquare, LayoutList, Plus, Table2, X } from "lucide-vue-next";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "reka-ui";
import { computed, nextTick, ref, watch } from "vue";

import Spinner from "@/components/ui/Spinner.vue";
import { cn } from "@/lib/utils";

import {
  closeTab,
  isDirty,
  moveTab,
  openQuery,
  OVERVIEW,
  reopenTab,
  stepTab,
  type Tab,
  type Workspace,
} from "./workspace";

/** The tabs of a workspace. The first one is the database itself and stays. */
const props = defineProps<{ ws: Workspace }>();

const strip = ref<HTMLElement | null>(null);
watch(
  () => props.ws.active,
  () => void nextTick(() => strip.value?.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" })),
  { immediate: true },
);

const iconOf = (tab: Tab) => (tab.kind === "table" ? Table2 : tab.kind === "query" ? FileCode2 : FunctionSquare);
const nameOf = (tab: Tab): string => (tab.kind === "table" ? tab.name : tab.title);
const elsewhere = (tab: Tab): boolean => tab.database !== props.ws.database;
const busy = (tab: Tab): boolean => (tab.kind === "table" && tab.loading) || (tab.kind === "query" && !!tab.running);

const over = ref<number | null>(null);
let dragged: number | null = null;
function drop(to: number): void {
  if (dragged !== null && dragged !== to) moveTab(props.ws, dragged, to);
  dragged = null;
  over.value = null;
}

const menuTab = ref<Tab | null>(null);
const menuAt = computed(() => props.ws.tabs.findIndex((t) => t.id === menuTab.value?.id));
function onMenu(event: MouseEvent): void {
  const id = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]")?.dataset["tab"];
  menuTab.value = props.ws.tabs.find((t) => t.id === id) ?? null;
}
async function closeMany(tabs: Tab[]): Promise<void> {
  for (const tab of tabs) if (!(await closeTab(props.ws, tab.id))) return;
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "ArrowRight") stepTab(props.ws, 1);
  else if (event.key === "ArrowLeft") stepTab(props.ws, -1);
  else if ((event.key === "Delete" || event.key === "Backspace") && props.ws.active !== OVERVIEW) void closeTab(props.ws, props.ws.active);
  else return;
  event.preventDefault();
  void nextTick(() => strip.value?.querySelector<HTMLElement>("[aria-selected=true]")?.focus());
}

const MENU = "z-[60] min-w-[12rem] overflow-hidden border bg-popover p-1 text-popover-foreground";
const ITEM =
  "flex cursor-default select-none items-center gap-2 px-2 py-1.5 text-[13px] outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-50";
</script>

<template>
  <div class="flex h-9 shrink-0 items-stretch border-b bg-background">
    <ContextMenuRoot>
      <ContextMenuTrigger as-child>
        <div
          ref="strip"
          role="tablist"
          aria-label="Open tabs"
          class="tabs flex min-w-0 items-stretch overflow-x-auto"
          @keydown="onKey"
          @contextmenu.capture="onMenu"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="ws.active === OVERVIEW"
            :tabindex="ws.active === OVERVIEW ? 0 : -1"
            aria-label="Overview"
            title="Overview"
            :class="
              cn(
                'relative grid w-10 shrink-0 place-items-center border-r text-muted-foreground hover:text-foreground',
                ws.active === OVERVIEW && 'bg-card text-foreground',
              )
            "
            @click="ws.active = OVERVIEW"
          >
            <LayoutList class="size-4" />
            <span v-if="ws.active === OVERVIEW" class="absolute inset-x-0 top-0 h-0.5 bg-live" aria-hidden="true" />
          </button>
          <div
            v-for="(tab, i) in ws.tabs"
            :key="tab.id"
            :data-tab="tab.id"
            draggable="true"
            :class="
              cn(
                'group relative flex max-w-[220px] shrink-0 items-center border-r',
                ws.active === tab.id ? 'bg-card' : 'text-muted-foreground hover:text-foreground',
                over === i && 'bg-selected',
              )
            "
            @dragstart="dragged = i"
            @dragover.prevent="over = i"
            @dragleave="over = null"
            @drop.prevent="drop(i)"
            @dragend="over = null"
            @mousedown.middle.prevent="closeTab(ws, tab.id)"
          >
            <button
              type="button"
              role="tab"
              :aria-selected="ws.active === tab.id"
              :tabindex="ws.active === tab.id ? 0 : -1"
              class="flex h-full min-w-0 items-center gap-2 pl-3 pr-1 text-[13px]"
              :title="`${nameOf(tab)}${tab.database ? `, in ${tab.database}` : ''}`"
              @click="ws.active = tab.id"
              @dblclick="tab.kind === 'table' && (tab.preview = false)"
            >
              <Spinner v-if="busy(tab)" class="size-3.5 shrink-0" />
              <component :is="iconOf(tab)" v-else class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
              <span :class="cn('truncate', tab.kind === 'table' && 'font-mono text-[12.5px]', tab.kind === 'table' && tab.preview && 'italic')">
                {{ nameOf(tab) }}
              </span>
              <span v-if="elsewhere(tab)" class="truncate font-mono text-[11px] text-faint">{{ tab.database }}</span>
              <span v-if="tab.kind === 'query' && tab.transaction !== 'none'" class="size-2 shrink-0 bg-warning" title="A transaction is open" />
            </button>
            <button
              type="button"
              tabindex="-1"
              class="mr-1.5 grid size-5 shrink-0 place-items-center text-muted-foreground hover:bg-muted hover:text-foreground"
              :aria-label="`Close ${nameOf(tab)}`"
              @click="closeTab(ws, tab.id)"
            >
              <span v-if="isDirty(tab)" class="size-2 bg-warning group-hover:hidden" title="Not saved" />
              <X :class="cn('size-3.5', isDirty(tab) && 'hidden group-hover:block', ws.active !== tab.id && !isDirty(tab) && 'opacity-0 group-hover:opacity-100')" />
            </button>
            <span v-if="ws.active === tab.id" class="absolute inset-x-0 top-0 h-0.5 bg-live" aria-hidden="true" />
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent :class="MENU">
          <template v-if="menuTab">
            <ContextMenuItem :class="ITEM" @select="closeTab(ws, menuTab.id)">Close</ContextMenuItem>
            <ContextMenuItem :class="ITEM" :disabled="ws.tabs.length < 2" @select="closeMany(ws.tabs.filter((t) => t.id !== menuTab!.id))">
              Close the others
            </ContextMenuItem>
            <ContextMenuItem :class="ITEM" :disabled="menuAt === ws.tabs.length - 1" @select="closeMany(ws.tabs.slice(menuAt + 1))">
              Close those to the right
            </ContextMenuItem>
            <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
          </template>
          <ContextMenuItem :class="ITEM" @select="reopenTab(ws)">Reopen the last closed tab</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenuPortal>
    </ContextMenuRoot>
    <button
      type="button"
      class="grid w-9 shrink-0 place-items-center text-muted-foreground hover:bg-muted hover:text-foreground"
      title="New query"
      aria-label="New query"
      @click="openQuery(ws)"
    >
      <Plus class="size-4" />
    </button>
  </div>
</template>

<style scoped>
.tabs {
  scrollbar-width: none;
}
.tabs::-webkit-scrollbar {
  display: none;
}
</style>
