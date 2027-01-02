<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";

import FileIcon from "./FileIcon.vue";
import { find, lineIn } from "./fuzzy";
import { baseName, folderOf } from "./paths";
import type { CodeStore } from "./useCode";

/** Goes to a file by a few letters of its name. */
const props = defineProps<{ open: boolean; store: CodeStore }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const query = ref("");
const at = ref(0);
const field = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);
const found = computed(() => (props.open ? find(props.store.code.paths, query.value, props.store.code.recent) : []));

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    query.value = "";
    at.value = 0;
    await nextTick();
    field.value?.focus();
    await props.store.readPaths().catch(() => {});
  },
);
watch(query, () => (at.value = 0));

function go(path: string | undefined): void {
  if (!path) return;
  emit("update:open", false);
  void props.store.open(path, { line: lineIn(query.value) ?? undefined });
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") emit("update:open", false);
  else if (event.key === "Enter") go(found.value[at.value]);
  else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const count = found.value.length || 1;
    at.value = (at.value + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
    void nextTick(() => list.value?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }));
  } else return;
  event.preventDefault();
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50 flex justify-center bg-black/30 pt-[12vh]" @mousedown.self="emit('update:open', false)">
      <div role="dialog" aria-modal="true" aria-label="Go to a file" class="flex h-fit max-h-[60vh] w-[600px] max-w-[92vw] flex-col border bg-popover shadow-lg" data-testid="quick-open" @keydown="onKeydown">
        <input ref="field" v-model="query" class="h-12 shrink-0 border-b bg-transparent px-4 text-[15px] outline-none" placeholder="Go to a file. Add :20 for a line" aria-label="File to go to" spellcheck="false" />
        <div ref="list" role="listbox" class="scrollbar-slim min-h-0 overflow-y-auto py-1.5">
          <button v-for="(path, i) in found" :key="path" type="button" role="option" :aria-selected="i === at" class="flex h-8 w-full items-center gap-2 px-4 text-left text-[13px] aria-selected:bg-selected" @mousemove="at = i" @click="go(path)">
            <FileIcon :path="path" />
            <span class="shrink-0">{{ baseName(path) }}</span>
            <span class="min-w-0 truncate text-xs text-faint">{{ folderOf(path) }}</span>
          </button>
          <p v-if="!found.length" class="px-4 py-3 text-[13px] text-muted-foreground">No file answers to that.</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>
