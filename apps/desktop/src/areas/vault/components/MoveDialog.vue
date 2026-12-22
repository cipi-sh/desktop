<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { vaultMoveItems, vaultSaveProject, type ItemSummary } from "../api";
import { foldersOf, plural } from "../lists";
import { useVault } from "../useVault";
import EditorField from "./EditorField.vue";
import SuggestInput from "./SuggestInput.vue";

/** Moves items to another project and folder; the project can be a new one. */
const props = defineProps<{ open: boolean; items: readonly ItemSummary[] }>();
const emit = defineEmits<{ "update:open": [boolean]; moved: [] }>();

const { projects, items: all, refresh } = useVault();
const toast = useToast();

const NEW = "new";
const to = ref("");
const name = ref("");
const folder = ref("");
const failure = ref("");
const busy = ref(false);
const list = ref<HTMLElement | null>(null);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    const [first] = props.items;
    const same = props.items.every((i) => i.project_id === first?.project_id);
    to.value = same ? (first?.project_id ?? "") : "";
    folder.value = same && props.items.every((i) => i.folder === first?.folder) ? (first?.folder ?? "") : "";
    name.value = "";
    failure.value = "";
    void nextTick(() => list.value?.querySelector<HTMLInputElement>("input:checked")?.focus());
  },
  { immediate: true },
);

const what = computed(() => (props.items.length === 1 ? props.items[0].name : plural(props.items.length, "item")));
const choices = computed(() => [
  { id: "", name: "No project" },
  ...projects.value.map((p) => ({ id: p.id, name: p.name })),
  { id: NEW, name: "New project…" },
]);
const folders = computed(() => (to.value === NEW ? [] : foldersOf(all.value, to.value || null)));
const ready = computed(() => to.value !== NEW || !!name.value.trim());

async function move(): Promise<void> {
  if (!ready.value || busy.value) return;
  busy.value = true;
  failure.value = "";
  try {
    const project =
      to.value === NEW ? await vaultSaveProject({ id: null, name: name.value.trim(), notes: "" }) : to.value || null;
    await vaultMoveItems(
      props.items.map((i) => i.id),
      project,
      folder.value.trim(),
    );
    await refresh();
    const where = projects.value.find((p) => p.id === project)?.name;
    toast.success(where ? `${what.value} moved to ${where}` : `${what.value} moved out of its project`);
    emit("update:open", false);
    emit("moved");
  } catch (e) {
    failure.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame :open="open" :title="`Move ${what}`" width="md" @update:open="emit('update:open', $event)">
    <form id="move-items" class="space-y-4" @submit.prevent="move">
      <fieldset>
        <legend class="mb-1.5 text-[13px] font-medium">Project</legend>
        <div ref="list" class="scrollbar-slim max-h-[290px] overflow-y-auto border">
          <label
            v-for="choice in choices"
            :key="choice.id"
            class="flex h-9 cursor-pointer items-center gap-2.5 border-b px-3 text-[13.5px] last:border-b-0 has-[:focus-visible]:outline has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ring"
            :class="to === choice.id ? 'bg-selected font-medium' : 'hover:bg-accent/60'"
          >
            <input v-model="to" type="radio" name="move-to" :value="choice.id" class="accent-brand outline-none" />
            <span class="truncate" :class="(choice.id === '' || choice.id === NEW) && 'text-muted-foreground'">{{ choice.name }}</span>
          </label>
        </div>
      </fieldset>
      <EditorField v-if="to === NEW" label="Name of the project" for="move-project">
        <Input id="move-project" v-model="name" autofocus />
      </EditorField>
      <EditorField label="Folder" for="move-folder">
        <SuggestInput id="move-folder" v-model="folder" :options="folders" placeholder="None" />
      </EditorField>
      <p v-if="failure" role="alert" class="text-[13px] text-destructive">{{ failure }}</p>
    </form>
    <template #footer>
      <Button variant="outline" @click="emit('update:open', false)">Cancel</Button>
      <Button type="submit" form="move-items" :disabled="!ready || busy">
        <Spinner v-if="busy" class="!size-3.5" /> Move
      </Button>
    </template>
  </DialogFrame>
</template>
