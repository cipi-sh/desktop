<script setup lang="ts">
import { computed } from "vue";
import { ChevronRight, FolderClosed, FolderOpen, Minus, Plus, Undo2 } from "lucide-vue-next";

import type { Entry } from "../lib/changes";
import { buildTree, treeRows } from "../lib/tree";
import { splitPath } from "../lib/words";
import ChangeLetter from "./ChangeLetter.vue";

/** One of the lists of changed files, flat or as a tree. */
const props = defineProps<{
  entries: readonly Entry[];
  selected: readonly string[];
  /** The one whose changes are shown. */
  active: string | null;
  tree: boolean;
  /** Folders folded in the tree. */
  folded: ReadonlySet<string>;
  disabled?: boolean;
}>();
const emit = defineEmits<{
  select: [Entry, MouseEvent];
  move: [Entry[]];
  discard: [Entry[]];
  open: [Entry];
  fold: [string];
}>();

type Row =
  | { kind: "folder"; key: string; depth: number; name: string; path: string; entries: Entry[]; open: boolean }
  | { kind: "file"; key: string; depth: number; name: string; folder: string; entry: Entry };

const rows = computed((): Row[] => {
  if (!props.tree) {
    return props.entries.map((entry) => {
      const { name, folder } = splitPath(entry.path);
      return { kind: "file", key: entry.key, depth: 0, name, folder, entry };
    });
  }
  return treeRows(buildTree(props.entries), props.folded).map((row): Row =>
    row.kind === "folder"
      ? { ...row, key: `folder:${row.path}`, entries: row.files }
      : { kind: "file", key: row.file.key, depth: row.depth, name: row.name, folder: "", entry: row.file },
  );
});

/** A button on a selected row works on the whole selection. */
function meant(entry: Entry): Entry[] {
  return props.selected.includes(entry.key) ? props.entries.filter((e) => props.selected.includes(e.key)) : [entry];
}

const staged = computed(() => props.entries[0]?.section === "staged");
const moveWord = computed(() => (staged.value ? "Unstage" : "Stage"));
</script>

<template>
  <ul>
    <li
      v-for="row in rows"
      :key="row.key"
      class="group relative flex h-7 items-center pr-1"
      :class="[
        row.kind === 'file' && selected.includes(row.entry.key) ? 'bg-selected text-foreground' : 'hover:bg-secondary',
        row.key === active &&
          'group-focus-visible/list:outline group-focus-visible/list:outline-2 group-focus-visible/list:-outline-offset-2 group-focus-visible/list:outline-ring',
      ]"
    >
      <button
        v-if="row.kind === 'folder'"
        type="button"
        class="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-1 text-left text-[12.5px] text-muted-foreground"
        :style="{ paddingLeft: `${12 + row.depth * 14}px` }"
        :aria-expanded="row.open"
        tabindex="-1"
        @click="emit('fold', row.path)"
      >
        <ChevronRight class="size-3 shrink-0 text-faint transition-transform" :class="row.open && 'rotate-90'" />
        <component :is="row.open ? FolderOpen : FolderClosed" class="size-3.5 shrink-0 text-faint" />
        <span class="truncate">{{ row.name }}</span>
      </button>
      <button
        v-else
        type="button"
        role="option"
        :aria-selected="selected.includes(row.entry.key)"
        class="flex h-full min-w-0 flex-1 items-center gap-2 pr-1 text-left"
        :style="{ paddingLeft: `${14 + row.depth * 14 + (tree ? 4 : 0)}px` }"
        tabindex="-1"
        :title="row.entry.path"
        :data-key="row.entry.key"
        :data-active="row.key === active"
        @click="emit('select', row.entry, $event)"
        @dblclick="emit('open', row.entry)"
      >
        <ChangeLetter v-if="row.entry.section !== 'conflicts'" :change="row.entry.change" />
        <span v-else class="mx-[3px] size-2 shrink-0 bg-destructive" title="In conflict"><span class="sr-only">In conflict</span></span>
        <span
          class="truncate text-[12.5px]"
          :class="[row.folder ? 'max-w-[75%] shrink-0' : 'min-w-0', row.entry.change === 'deleted' && 'line-through decoration-muted-foreground/60']"
          >{{ row.name }}</span
        >
        <span v-if="row.folder" class="min-w-0 flex-1 truncate text-[11.5px] text-faint">{{ row.folder }}</span>
      </button>

      <span
        v-if="entries[0]?.section !== 'conflicts'"
        class="hidden shrink-0 items-center group-focus-within:flex group-hover:flex"
      >
        <button
          v-if="!staged"
          type="button"
          tabindex="-1"
          class="grid size-6 place-items-center text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
          :disabled="disabled"
          :title="`Discard ${row.name}`"
          :aria-label="`Discard ${row.name}`"
          @click="emit('discard', row.kind === 'folder' ? row.entries : meant(row.entry))"
        >
          <Undo2 class="size-3.5" />
        </button>
        <button
          type="button"
          tabindex="-1"
          class="grid size-6 place-items-center text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
          :disabled="disabled"
          :title="`${moveWord} ${row.name}`"
          :aria-label="`${moveWord} ${row.name}`"
          @click="emit('move', row.kind === 'folder' ? row.entries : meant(row.entry))"
        >
          <component :is="staged ? Minus : Plus" class="size-3.5" />
        </button>
      </span>
    </li>
  </ul>
</template>
