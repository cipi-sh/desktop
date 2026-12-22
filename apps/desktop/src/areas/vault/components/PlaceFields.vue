<script setup lang="ts">
import { computed } from "vue";

import Select from "@/components/ui/Select.vue";

import { foldersOf } from "../lists";
import { useVault } from "../useVault";
import EditorField from "./EditorField.vue";
import SuggestInput from "./SuggestInput.vue";

/** Where something is kept: a project and a folder in it. */
const props = defineProps<{ projectId: string | null; folder: string; id: string }>();
const emit = defineEmits<{ "update:projectId": [string | null]; "update:folder": [string] }>();

const { projects, items } = useVault();
const options = computed(() => [
  { value: "", label: "No project" },
  ...projects.value.map((p) => ({ value: p.id, label: p.name })),
]);
const folders = computed(() => foldersOf(items.value, props.projectId));
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <EditorField label="Project" :for="`${id}-project`">
      <Select
        :id="`${id}-project`"
        class="h-9 w-full"
        :model-value="projectId ?? ''"
        :options="options"
        @update:model-value="emit('update:projectId', $event || null)"
      />
    </EditorField>
    <EditorField label="Folder" :for="`${id}-folder`">
      <SuggestInput
        :id="`${id}-folder`"
        :model-value="folder"
        :options="folders"
        placeholder="None"
        @update:model-value="emit('update:folder', $event)"
      />
    </EditorField>
  </div>
</template>
