<script setup lang="ts">
import { ChevronRight, CopyMinus, FilePlus2, FolderPlus, RefreshCw } from "lucide-vue-next";
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuRoot, ContextMenuSeparator, ContextMenuTrigger } from "reka-ui";
import { computed, nextTick, ref, watch } from "vue";

import ChangeLetter from "@/areas/git/components/ChangeLetter.vue";
import type { Change } from "@/areas/git/api";
import { CHANGES } from "@/areas/git/lib/words";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import { Trash2 } from "lucide-vue-next";
import { useToast } from "@/composables/useToast";
import { openPath, type IpcError } from "@/ipc/client";
import { cn } from "@/lib/utils";

import FileIcon from "./FileIcon.vue";
import { baseName, folderOf, isPicture, join } from "./paths";
import { treeRows, type TreeRow } from "./treeRows";
import type { CodeStore } from "./useCode";

/** The files of the site. */
const props = defineProps<{ store: CodeStore; root: string; letters: ReadonlyMap<string, Change>; assistant: boolean }>();
const emit = defineEmits<{ terminal: [folder: string]; mention: [path: string]; picture: [path: string] }>();

const toast = useToast();
const rows = computed(() => treeRows(props.store.code.folders, props.store.code.expanded, props.letters));
const selected = ref<string | null>(null);
const target = ref<TreeRow | null>(null);
const list = ref<HTMLElement | null>(null);

/** The name being written: of a new file, or another one for a file. */
const naming = ref<{ kind: "file" | "folder" | "rename"; folder: string; path: string; depth: number; name: string } | null>(null);
const nameField = ref<HTMLInputElement[] | HTMLInputElement | null>(null);

watch(
  () => props.store.code.active,
  async (active) => {
    if (!active) return;
    selected.value = active;
    await props.store.reveal(active);
    await nextTick();
    list.value?.querySelector(`[data-path="${CSS.escape(active)}"]`)?.scrollIntoView({ block: "nearest" });
  },
  { immediate: true },
);

function choose(row: TreeRow, keep = false): void {
  selected.value = row.path;
  if (row.kind === "folder") void props.store.toggle(row.path);
  else void props.store.open(row.path, { passing: !keep });
}

async function name(kind: "file" | "folder" | "rename", row: TreeRow | null): Promise<void> {
  const folder = kind === "rename" ? folderOf(row?.path ?? "") : row ? (row.kind === "folder" ? row.path : folderOf(row.path)) : "";
  if (kind !== "rename" && folder) await props.store.toggle(folder, true);
  const depth = folder ? folder.split("/").length : 0;
  naming.value = { kind, folder, depth, path: row?.path ?? "", name: kind === "rename" ? baseName(row?.path ?? "") : "" };
  await nextTick();
  const field = [nameField.value].flat()[0];
  field?.focus();
  const dot = naming.value?.name.lastIndexOf(".") ?? -1;
  if (kind === "rename") field?.setSelectionRange(0, dot > 0 ? dot : naming.value.name.length);
}
const beside = (): TreeRow | null => rows.value.find((r) => r.path === selected.value) ?? null;

async function named(): Promise<void> {
  const asked = naming.value;
  if (!asked) return;
  naming.value = null;
  const wanted = asked.name.trim().replace(/^\/+|\/+$/g, "");
  if (!wanted) return;
  const path = join(asked.folder, wanted);
  try {
    if (asked.kind === "rename") await props.store.rename(asked.path, path);
    else await props.store.make(path, asked.kind === "folder");
    selected.value = path;
  } catch (e) {
    toast.error(asked.kind === "rename" ? "Couldn't rename it" : "Couldn't create it", (e as IpcError).message);
  }
}

const binning = ref<TreeRow | null>(null);
async function bin(): Promise<void> {
  const row = binning.value;
  if (!row) return;
  try {
    await props.store.trash(row.path);
    toast.success(`${row.name} is in the trash of your computer`);
  } catch (e) {
    toast.error("Couldn't move it to the trash", (e as IpcError).message);
  }
}

async function copy(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  toast.success("Copied", text);
}
const full = (path: string): string => (path ? `${props.root}/${path}` : props.root);

function onKeydown(event: KeyboardEvent): void {
  const row = beside();
  const at = rows.value.findIndex((r) => r.path === selected.value);
  const go = (to: number): void => {
    const next = rows.value[Math.min(rows.value.length - 1, Math.max(0, to))];
    if (!next) return;
    selected.value = next.path;
    list.value?.querySelector(`[data-path="${CSS.escape(next.path)}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const keys: Record<string, () => void> = {
    ArrowDown: () => go(at + 1),
    ArrowUp: () => go(at - 1),
    Home: () => go(0),
    End: () => go(rows.value.length - 1),
    ArrowRight: () => {
      if (row?.kind === "folder" && !row.open) void props.store.toggle(row.path, true);
      else go(at + 1);
    },
    ArrowLeft: () => {
      if (row?.kind === "folder" && row.open) void props.store.toggle(row.path, false);
      else if (row) go(rows.value.findIndex((r) => r.path === folderOf(row.path)));
    },
    Enter: () => row && choose(row, true),
    " ": () => row && choose(row),
    F2: () => row && void name("rename", row),
    Delete: () => row && (binning.value = row),
    Backspace: () => event.metaKey && row && (binning.value = row),
  };
  const run = keys[event.key];
  if (!run || (event.target as HTMLElement).tagName === "INPUT") return;
  event.preventDefault();
  run();
}

defineExpose({ create: () => name("file", beside()) });

const ITEM =
  "flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] outline-none focus:bg-accent focus:text-accent-foreground";
const TOOL = "grid size-6 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="file-tree">
    <div class="flex h-9 shrink-0 items-center gap-0.5 pl-4 pr-2">
      <span class="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.6px] text-faint">Files</span>
      <button type="button" :class="TOOL" aria-label="New file" title="New file" data-testid="new-file" @click="name('file', beside())"><FilePlus2 class="size-3.5" /></button>
      <button type="button" :class="TOOL" aria-label="New folder" title="New folder" @click="name('folder', beside())"><FolderPlus class="size-3.5" /></button>
      <button type="button" :class="TOOL" aria-label="Read the folder again" title="Read the folder again" @click="store.look()"><RefreshCw class="size-3.5" /></button>
      <button type="button" :class="TOOL" aria-label="Close every folder" title="Close every folder" @click="store.collapse()"><CopyMinus class="size-3.5" /></button>
    </div>
    <p v-if="store.code.error" class="px-4 py-2 text-xs text-destructive" role="alert">{{ store.code.error }}</p>
    <ContextMenuRoot>
      <ContextMenuTrigger as-child>
        <div
          ref="list"
          role="tree"
          tabindex="0"
          aria-label="Files of the site"
          class="scrollbar-slim min-h-0 flex-1 overflow-y-auto pb-6 outline-none"
          @keydown="onKeydown"
          @contextmenu="target = null"
        >
          <form v-if="naming && naming.kind !== 'rename' && !naming.folder" class="flex items-center gap-1.5 py-0.5 pl-7 pr-2" @submit.prevent="named">
            <FileIcon :path="naming.name || 'x'" :folder="naming.kind === 'folder'" />
            <input ref="nameField" v-model="naming.name" class="h-6 min-w-0 flex-1 border border-brand bg-card px-1.5 text-[13px] outline-none" :aria-label="naming.kind === 'folder' ? 'Name of the folder' : 'Name of the file'" @keydown.esc="naming = null" @blur="named" />
          </form>
          <template v-for="row in rows" :key="row.path">
            <form v-if="naming?.kind === 'rename' && naming.path === row.path" class="flex items-center gap-1.5 py-0.5 pr-2" :style="{ paddingLeft: `${12 + row.depth * 12 + 16}px` }" @submit.prevent="named">
              <FileIcon :path="row.path" :folder="row.kind === 'folder'" />
              <input ref="nameField" v-model="naming.name" class="h-6 min-w-0 flex-1 border border-brand bg-card px-1.5 text-[13px] outline-none" aria-label="Another name" @keydown.esc="naming = null" @blur="named" />
            </form>
            <div
              v-else
              role="treeitem"
              :aria-expanded="row.kind === 'folder' ? row.open : undefined"
              :aria-selected="row.path === selected"
              :aria-level="row.depth + 1"
              :data-path="row.path"
              :class="
                cn(
                  'flex h-[26px] cursor-pointer select-none items-center gap-1.5 pr-3 text-[13px] hover:bg-accent/60',
                  row.path === store.code.active ? 'bg-selected' : row.path === selected && 'bg-accent',
                )
              "
              :style="{ paddingLeft: `${10 + row.depth * 12}px` }"
              @click="choose(row)"
              @dblclick="row.kind === 'file' && choose(row, true)"
              @contextmenu="(target = row), (selected = row.path), $event.stopPropagation()"
              @contextmenu.capture="target = row"
            >
              <ChevronRight class="size-3 shrink-0 text-faint transition-transform" :class="[row.kind === 'file' && 'invisible', row.open && 'rotate-90']" aria-hidden="true" />
              <FileIcon :path="row.path" :folder="row.kind === 'folder'" :open="row.open" />
              <span class="min-w-0 flex-1 truncate" :class="row.change && CHANGES[row.change].tone" :title="row.path">{{ row.name }}</span>
              <ChangeLetter v-if="row.change && row.kind === 'file'" :change="row.change" />
              <span v-else-if="row.touched || row.change" class="size-1.5 shrink-0 bg-warning" title="Something in here changed" />
            </div>
            <form v-if="naming && naming.kind !== 'rename' && naming.folder === row.path && row.open" class="flex items-center gap-1.5 py-0.5 pr-2" :style="{ paddingLeft: `${28 + naming.depth * 12}px` }" @submit.prevent="named">
              <FileIcon :path="naming.name || 'x'" :folder="naming.kind === 'folder'" />
              <input ref="nameField" v-model="naming.name" class="h-6 min-w-0 flex-1 border border-brand bg-card px-1.5 text-[13px] outline-none" :aria-label="naming.kind === 'folder' ? 'Name of the folder' : 'Name of the file'" @keydown.esc="naming = null" @blur="named" />
            </form>
          </template>
        </div>
      </ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent class="z-[60] w-56 border bg-popover p-1 text-popover-foreground shadow-md" @close-auto-focus.prevent>
          <ContextMenuItem :class="ITEM" @select="name('file', target)">New file</ContextMenuItem>
          <ContextMenuItem :class="ITEM" @select="name('folder', target)">New folder</ContextMenuItem>
          <ContextMenuSeparator class="my-1 h-px bg-border" />
          <ContextMenuItem v-if="target && assistant" :class="ITEM" @select="emit('mention', target.path)">Give it to the assistant</ContextMenuItem>
          <ContextMenuItem v-if="target && isPicture(target.path)" :class="ITEM" @select="emit('picture', target.path)">Edit the image</ContextMenuItem>
          <ContextMenuItem :class="ITEM" @select="emit('terminal', target ? (target.kind === 'folder' ? target.path : folderOf(target.path)) : '')">Terminal here</ContextMenuItem>
          <ContextMenuItem :class="ITEM" @select="openPath(full(target ? (target.kind === 'folder' ? target.path : folderOf(target.path)) : ''))">Show in folder</ContextMenuItem>
          <template v-if="target">
            <ContextMenuItem :class="ITEM" @select="copy(target.path)">Copy path</ContextMenuItem>
            <ContextMenuItem :class="ITEM" @select="copy(full(target.path))">Copy full path</ContextMenuItem>
            <ContextMenuSeparator class="my-1 h-px bg-border" />
            <ContextMenuItem :class="ITEM" @select="name('rename', target)">Rename<span class="ml-auto text-xs text-faint">F2</span></ContextMenuItem>
            <ContextMenuItem :class="cn(ITEM, 'text-destructive focus:bg-destructive/10 focus:text-destructive')" @select="binning = target">Move to trash</ContextMenuItem>
          </template>
        </ContextMenuContent>
      </ContextMenuPortal>
    </ContextMenuRoot>
    <ConfirmDialog
      :open="binning !== null"
      :title="`Move ${binning?.name ?? ''} to the trash?`"
      confirm-label="Move to trash"
      tone="danger"
      :icon="Trash2"
      @update:open="!$event && (binning = null)"
      @confirm="bin"
    >
      {{ binning?.kind === "folder" ? "The folder goes with everything in it." : "It leaves the site." }} You can get it back from the trash of your computer.
    </ConfirmDialog>
  </div>
</template>
