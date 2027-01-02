<script setup lang="ts">
import { Save, X } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import { cn } from "@/lib/utils";

import FileIcon from "./FileIcon.vue";
import { baseName, tabNames } from "./paths";
import { isDirty, type CodeStore, type OpenFile } from "./useCode";

const props = defineProps<{ store: CodeStore }>();

const bar = ref<HTMLElement | null>(null);
const names = computed(() => tabNames(props.store.code.tabs.map((t) => t.path)));
const asking = ref<OpenFile | null>(null);

function close(file: OpenFile): void {
  if (isDirty(file)) asking.value = file;
  else props.store.close(file.path);
}
watch(
  () => props.store.code.active,
  async () => {
    await nextTick();
    bar.value?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  },
);
function wheel(event: WheelEvent): void {
  if (bar.value && !event.deltaX) bar.value.scrollLeft += event.deltaY;
}
/** Closes the tabs that lose nothing, and asks about the first that does. */
function closeMany(files: OpenFile[]): void {
  const unsaved = files.filter(isDirty);
  for (const file of files) if (!isDirty(file)) props.store.close(file.path);
  asking.value = unsaved[0] ?? null;
}
defineExpose({
  closeActive: () => {
    const file = props.store.find(props.store.code.active);
    if (file) close(file);
  },
  closeOthers: () => closeMany(props.store.code.tabs.filter((t) => t.path !== props.store.code.active)),
  closeAll: () => closeMany([...props.store.code.tabs]),
});
</script>

<template>
  <div ref="bar" role="tablist" aria-label="Open files" class="scrollbar-none flex h-9 shrink-0 overflow-x-auto border-b bg-muted/50" @wheel.passive="wheel">
    <div
      v-for="file in store.code.tabs"
      :key="file.path"
      role="tab"
      tabindex="0"
      :aria-selected="file.path === store.code.active"
      :title="file.path"
      :class="
        cn(
          'group flex max-w-[240px] shrink-0 cursor-pointer select-none items-center gap-1.5 border-r pl-3 pr-1.5 text-[13px] outline-none focus-visible:bg-accent',
          file.path === store.code.active ? 'bg-card shadow-[inset_0_2px_0_hsl(var(--live))]' : 'text-muted-foreground hover:bg-accent/60',
        )
      "
      @click="store.open(file.path, { passing: file.passing })"
      @dblclick="store.open(file.path)"
      @keydown.enter="store.open(file.path)"
      @mousedown.middle.prevent="close(file)"
    >
      <FileIcon :path="file.path" />
      <span class="truncate" :class="[file.passing && 'italic', file.state === 'gone' && 'line-through']">{{ names.get(file.path)?.name }}</span>
      <span v-if="names.get(file.path)?.hint" class="truncate text-xs text-faint">{{ names.get(file.path)?.hint }}</span>
      <button type="button" class="grid size-5 shrink-0 place-items-center hover:bg-muted" :aria-label="`Close ${baseName(file.path)}`" @click.stop="close(file)">
        <span v-if="isDirty(file)" class="size-2 rounded-full bg-foreground group-hover:hidden" title="Not saved" />
        <X class="size-3.5" :class="isDirty(file) ? 'hidden group-hover:block' : file.path !== store.code.active && 'opacity-0 group-hover:opacity-100'" />
      </button>
    </div>
    <ConfirmDialog
      :open="asking !== null"
      :title="`Close ${baseName(asking?.path ?? '')} without saving?`"
      confirm-label="Close without saving"
      tone="danger"
      :icon="Save"
      @update:open="!$event && (asking = null)"
      @confirm="asking && store.close(asking.path)"
    >
      What you wrote since the last time you saved is lost.
    </ConfirmDialog>
  </div>
</template>
