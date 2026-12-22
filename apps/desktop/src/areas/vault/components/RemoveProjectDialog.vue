<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { vaultRemoveProject, type Project } from "../api";
import { plural } from "../lists";
import { useVault } from "../useVault";

/** Deletes a project, and asks what becomes of its items. */
const props = defineProps<{ open: boolean; project: Project | null }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const { items, refresh } = useVault();
const route = useRoute();
const router = useRouter();
const toast = useToast();

const fate = ref<"keep_items" | "trash_items">("keep_items");
const busy = ref(false);
const failure = ref("");
const count = computed(() => items.value.filter((i) => i.project_id === props.project?.id).length);

watch(
  () => props.open,
  () => {
    fate.value = "keep_items";
    failure.value = "";
  },
);

const FATES = [
  { value: "keep_items", label: "Keep them", text: "They stay in the vault, without a project." },
  { value: "trash_items", label: "Move them to the trash", text: "From there you can still put them back." },
] as const;

async function remove(): Promise<void> {
  const project = props.project;
  if (!project || busy.value) return;
  busy.value = true;
  failure.value = "";
  try {
    if (route.params.projectId === project.id) await router.push("/vault");
    await vaultRemoveProject(project.id, fate.value);
    await refresh();
    toast.success(`${project.name} deleted`);
    emit("update:open", false);
  } catch (e) {
    failure.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame :open="open" :title="`Delete ${project?.name ?? ''}?`" width="md" @update:open="emit('update:open', $event)">
    <form id="remove-project" @submit.prevent="remove">
      <p v-if="!count" class="text-[13.5px] text-muted-foreground">
        The project is empty. Only its name{{ project?.notes ? " and its notes go" : " goes" }}.
      </p>
      <fieldset v-else>
        <legend class="mb-2 text-[13.5px] text-muted-foreground">
          {{ plural(count, "item") }} {{ count === 1 ? "is" : "are" }} in this project{{ project?.notes ? "; its notes go with it" : "" }}.
        </legend>
        <label
          v-for="option in FATES"
          :key="option.value"
          class="-mt-px flex cursor-pointer items-start gap-2.5 border px-3 py-2.5 has-[:focus-visible]:outline has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ring"
          :class="fate === option.value ? 'relative border-brand/45 bg-selected' : 'hover:bg-accent/60'"
        >
          <input v-model="fate" type="radio" name="fate" :value="option.value" class="mt-1 accent-brand outline-none" />
          <span>
            <span class="block text-[13.5px] font-medium">{{ option.label }}</span>
            <span class="block text-xs text-muted-foreground">{{ option.text }}</span>
          </span>
        </label>
      </fieldset>
      <p v-if="failure" role="alert" class="mt-3 text-[13px] text-destructive">{{ failure }}</p>
    </form>
    <template #footer>
      <Button variant="outline" @click="emit('update:open', false)">Cancel</Button>
      <Button type="submit" form="remove-project" variant="destructive" :disabled="busy">
        <Spinner v-if="busy" class="!size-3.5" /> Delete the project
      </Button>
    </template>
  </DialogFrame>
</template>
