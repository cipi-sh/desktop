<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";

import { vaultItem, vaultSaveItem, type ItemDraft, type SshData } from "@/areas/vault/api";
import { useSaveKey } from "@/areas/vault/useSaveKey";
import { useVault } from "@/areas/vault/useVault";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import InspectorFooter from "@/components/ui/InspectorFooter.vue";
import Select from "@/components/ui/Select.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { emptySshData, sshProblems } from "../lib";
import SshForm from "./SshForm.vue";

/** Edits a connection in place, or writes a new one. */
const props = defineProps<{
  /** Null for a new one. */
  id: string | null;
  /** What a new one starts from. */
  start?: Partial<SshData>;
}>();
const emit = defineEmits<{ saved: [string]; cancel: []; dirty: [boolean] }>();

type SshDraft = ItemDraft & { data: SshData };

const vault = useVault();
const toast = useToast();
const draft = ref<SshDraft | null>(null);
const first = ref("");
const problem = ref("");
const strict = ref(false);
const busy = ref(false);

async function load(): Promise<void> {
  problem.value = "";
  if (props.id === null) {
    draft.value = {
      id: null,
      project_id: null,
      folder: "",
      name: "",
      favorite: false,
      tags: [],
      notes: "",
      data: { ...emptySshData(), ...props.start },
    };
  } else {
    try {
      const item = await vaultItem(props.id);
      const { id, project_id, folder, name, favorite, tags, notes, data } = item;
      draft.value = { id, project_id, folder, name, favorite, tags, notes, data: data as SshData };
    } catch (e) {
      problem.value = (e as IpcError).message;
      return;
    }
  }
  first.value = JSON.stringify(draft.value);
}
onMounted(load);

const dirty = computed(() => draft.value !== null && JSON.stringify(draft.value) !== first.value);
watch(dirty, (now) => emit("dirty", now));

const projects = computed(() => [
  { value: "", label: "No project" },
  ...vault.projects.value.map((p) => ({ value: p.id, label: p.name })),
]);

async function save(): Promise<void> {
  const d = draft.value;
  if (!d || busy.value) return;
  strict.value = true;
  if (Object.keys(sshProblems(d.data)).length) return;
  busy.value = true;
  try {
    const id = await vaultSaveItem({ ...d, name: d.name.trim() || d.data.host.trim() });
    await vault.refresh();
    first.value = JSON.stringify(d);
    emit("dirty", false);
    emit("saved", id);
  } catch (e) {
    toast.error("Couldn't save the connection", (e as IpcError).message);
  } finally {
    busy.value = false;
  }
}
const saveHint = useSaveKey(save);
</script>

<template>
  <form class="flex flex-1 flex-col px-7 pb-8 pt-7" data-testid="ssh-editor" @submit.prevent="save">
    <h2 class="font-display text-[22px] font-bold leading-tight tracking-[-0.3px]">
      {{ id === null ? "New connection" : "Edit connection" }}
    </h2>
    <AsyncState :loading="!draft && !problem" :error="problem" @retry="load">
      <template v-if="draft">
        <div class="mt-6 grid grid-cols-2 gap-3">
          <label class="block text-[13px] font-medium">
            Name
            <Input v-model="draft.name" class="mt-1.5" :placeholder="draft.data.host || 'Production web'" />
          </label>
          <label class="block text-[13px] font-medium">
            Project
            <Select
              :model-value="draft.project_id ?? ''"
              :options="projects"
              class="mt-1.5 h-9 w-full"
              @update:model-value="draft.project_id = $event || null"
            />
          </label>
        </div>
        <SshForm
          v-model="draft.data"
          class="mt-6"
          :item-id="id"
          :item-name="draft.name"
          :project-id="draft.project_id"
          :strict="strict"
        />
        <InspectorFooter>
          <template v-if="dirty && id !== null" #start>Not saved yet</template>
          <Button variant="ghost" @click="emit('cancel')">Cancel</Button>
          <Button :disabled="busy || (id !== null && !dirty)" data-testid="ssh-save" :title="saveHint" @click="save">
            {{ id === null ? "Save connection" : "Save changes" }}
          </Button>
        </InspectorFooter>
      </template>
    </AsyncState>
  </form>
</template>
