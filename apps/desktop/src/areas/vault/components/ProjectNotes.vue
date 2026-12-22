<script setup lang="ts">
import { NotebookPen } from "lucide-vue-next";
import { nextTick, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import { vaultSaveProject, type Project } from "../api";
import { useVault } from "../useVault";

/** What there is to know about a project, written where it is read. */
const props = defineProps<{ project: Project }>();
const { refresh } = useVault();

const writing = ref(false);
const text = ref("");
const busy = ref(false);
const failure = ref("");
const field = ref<HTMLTextAreaElement | null>(null);

watch(
  () => props.project.id,
  () => (writing.value = false),
);

async function write(): Promise<void> {
  text.value = props.project.notes;
  failure.value = "";
  writing.value = true;
  await nextTick();
  field.value?.focus();
}

async function save(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    const { id, name, notes } = props.project;
    if (text.value.trim() !== notes) {
      await vaultSaveProject({ id, name, notes: text.value.trim() });
      await refresh();
    }
    writing.value = false;
  } catch (e) {
    failure.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    writing.value = false;
  } else if ((event.key === "Enter" || event.key.toLowerCase() === "s") && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    void save();
  }
}
</script>

<template>
  <form v-if="writing" @submit.prevent="save">
    <textarea
      ref="field"
      v-model="text"
      rows="5"
      aria-label="Notes about the project"
      class="block w-full resize-y border border-input bg-card px-3.5 py-3 text-[13.5px] leading-relaxed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      data-testid="project-notes"
      @keydown="onKeydown"
    />
    <p v-if="failure" role="alert" class="mt-2 text-[13px] text-destructive">{{ failure }}</p>
    <div class="mt-2 flex gap-2">
      <Button type="submit" size="sm" variant="outline" :disabled="busy"
        ><Spinner v-if="busy" class="!size-3.5" /> Save the notes</Button
      >
      <Button size="sm" variant="ghost" @click="writing = false">Cancel</Button>
    </div>
  </form>
  <button
    v-else-if="project.notes"
    type="button"
    class="-mx-2.5 block border border-transparent px-2 text-left hover:border-input"
    title="Change the notes"
    @click="write"
  >
    <span class="block max-w-[76ch] whitespace-pre-wrap break-words py-0.5 text-[13.5px] leading-relaxed text-muted-foreground">{{
      project.notes
    }}</span>
  </button>
  <Button v-else variant="ghost" size="sm" class="-ml-3 text-muted-foreground" @click="write"
    ><NotebookPen /> Add notes: who to call, how it is deployed</Button
  >
</template>
