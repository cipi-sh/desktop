<script setup lang="ts">
import { ArrowLeft, Download, Save, TriangleAlert } from "lucide-vue-next";
import { computed, onMounted, ref, watch } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import type { FilesStore, OpenFile } from "../files";
import type { Session } from "../sessions";

/** Reads and changes a small text file on the server. */
const props = defineProps<{ session: Session; files: FilesStore; file: OpenFile }>();
const emit = defineEmits<{ download: [string] }>();

const toast = useToast();
const area = ref<HTMLTextAreaElement | null>(null);
const gutter = ref<HTMLElement | null>(null);
const asking = ref(false);

const dirty = computed(() => props.file.text !== props.file.saved);
const lines = computed(() => props.file.text.split("\n").length);
const numbers = computed(() => Array.from({ length: lines.value }, (_, i) => i + 1).join("\n"));

onMounted(() => area.value?.focus());
watch(
  () => props.file.loading,
  (loading) => {
    if (loading) return;
    requestAnimationFrame(() => {
      area.value?.focus();
      area.value?.setSelectionRange(0, 0);
    });
  },
);

async function save(anyway = false): Promise<void> {
  if ((!dirty.value && !anyway) || props.session.state !== "open") return;
  try {
    if (await props.files.save(anyway)) toast.success(`Saved ${props.file.name}`);
  } catch (e) {
    toast.error(`Couldn't save ${props.file.name}`, (e as IpcError).message);
  }
}
const reload = (): Promise<void> => props.files.read(props.file);
function leave(): void {
  if (dirty.value) asking.value = true;
  else props.files.closeFile();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key.toLowerCase() === "s" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    void save();
  } else if (event.key === "Escape") {
    event.preventDefault();
    leave();
  } else if (event.key === "Tab" && !event.shiftKey && area.value) {
    event.preventDefault();
    document.execCommand("insertText", false, "    ");
  }
}
function follow(): void {
  if (gutter.value && area.value) gutter.value.scrollTop = area.value.scrollTop;
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col bg-card" data-testid="ssh-editor-file" @keydown="onKeydown">
    <div class="flex h-11 shrink-0 items-center gap-2 border-b pl-2 pr-3">
      <Button variant="ghost" size="icon" class="size-8" aria-label="Back to the folder" title="Back to the folder" @click="leave">
        <ArrowLeft />
      </Button>
      <p class="selectable min-w-0 truncate font-mono text-[13px]">{{ file.path }}</p>
      <span v-if="dirty" class="flex shrink-0 items-center gap-1.5 text-xs text-warning">
        <span class="size-2 bg-warning" aria-hidden="true" /> Not saved
      </span>
      <div class="ml-auto flex items-center gap-2">
        <Button variant="ghost" size="sm" @click="emit('download', file.path)"><Download /> Download</Button>
        <Button size="sm" :disabled="!dirty || file.saving || session.state !== 'open'" @click="save()">
          <Save /> {{ session.environment === "production" ? "Save to production" : "Save" }}
        </Button>
      </div>
    </div>

    <div v-if="file.conflict" class="shrink-0 border-b p-3" data-testid="ssh-file-conflict">
      <div class="flex items-center gap-3 border border-warning/40 bg-warning/10 px-3 py-2 text-[13px]" role="alert">
        <TriangleAlert class="size-4 shrink-0 text-warning" aria-hidden="true" />
        <p class="min-w-0 flex-1">
          This file changed on the server after you opened it. Nothing was saved, so neither version is lost yet.
        </p>
        <Button variant="outline" size="sm" @click="reload">Load the server's</Button>
        <Button variant="outline" size="sm" class="text-destructive hover:text-destructive" @click="save(true)">
          Save mine over it
        </Button>
      </div>
    </div>
    <div v-else-if="file.mixed" class="shrink-0 border-b p-3">
      <InfoBanner>Its lines end in two different ways. Saving makes them all end like on Linux.</InfoBanner>
    </div>

    <AsyncState :loading="file.loading" pad="flex-1">
      <div v-if="file.problem" class="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p class="max-w-sm text-[13px] text-muted-foreground">{{ file.problem }}</p>
        <Button variant="outline" size="sm" @click="emit('download', file.path)"><Download /> Download</Button>
      </div>
      <div v-else class="flex min-h-0 flex-1 font-mono text-[12.5px] leading-[20px] [font-feature-settings:'calt'_0]">
        <pre
          ref="gutter"
          class="shrink-0 select-none overflow-hidden border-r bg-background py-3 pl-4 pr-3 text-right text-faint"
          aria-hidden="true"
          >{{ numbers }}</pre
        >
        <textarea
          ref="area"
          v-model="file.text"
          wrap="off"
          spellcheck="false"
          class="min-w-0 flex-1 resize-none bg-transparent px-4 py-3 outline-none"
          :aria-label="file.name"
          @scroll="follow"
        />
      </div>
    </AsyncState>
    <ConfirmDialog
      v-model:open="asking"
      :title="`Leave ${file.name} without saving?`"
      confirm-label="Discard changes"
      tone="danger"
      :icon="TriangleAlert"
      @confirm="files.closeFile()"
    >
      What you changed in it is lost.
    </ConfirmDialog>
  </div>
</template>
