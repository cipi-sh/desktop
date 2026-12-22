<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";

import type { Repo } from "../useRepo";
import Field from "./Field.vue";

/** Names a new branch, or an old one anew. */
const props = defineProps<{
  open: boolean;
  repo: Repo;
  /** Where a new branch starts. */
  from?: { value: string; label: string } | null;
  /** The branch to rename. */
  rename?: string | null;
}>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const name = ref("");
const go = ref(true);
watch(
  () => props.open,
  (now) => {
    if (now) name.value = props.rename ?? "";
  },
);
/** Spaces become dashes, as git takes none. */
const tidy = computed(() => name.value.trim().replace(/\s+/g, "-"));

async function save(): Promise<void> {
  if (!tidy.value || tidy.value === props.rename) return;
  emit("update:open", false);
  if (props.rename) await props.repo.act({ do: "rename_branch", from: props.rename, to: tidy.value });
  else await props.repo.act({ do: "create_branch", name: tidy.value, from: props.from?.value ?? null, switch: go.value });
}
</script>

<template>
  <DialogFrame :open="open" :title="rename ? `Rename ${rename}` : 'Create a branch'" width="md" @update:open="emit('update:open', $event)">
    <form id="git-branch" class="space-y-4" @submit.prevent="save">
      <Field label="Name">
        <Input v-model="name" class="font-mono" placeholder="feature/checkout" data-testid="branch-name" />
        <template v-if="tidy !== name.trim()" #hint>It will be called <span class="font-mono">{{ tidy }}</span></template>
      </Field>
      <template v-if="!rename">
        <p class="text-[13px] text-muted-foreground">
          It starts from {{ from?.label ?? repo.snapshot.value?.status.branch ?? "here" }}.
        </p>
        <label class="flex items-center gap-2 text-[13px]">
          <input v-model="go" type="checkbox" class="size-3.5 accent-[hsl(var(--live))]" /> Switch to it
        </label>
      </template>
      <p v-else class="text-[13px] text-muted-foreground">
        The name changes on this computer. On the remote the old name stays until you push the new one and delete it there.
      </p>
    </form>
    <template #footer>
      <Button variant="outline" @click="emit('update:open', false)">Cancel</Button>
      <Button type="submit" form="git-branch" :disabled="!tidy || tidy === rename">{{ rename ? "Rename" : "Create branch" }}</Button>
    </template>
  </DialogFrame>
</template>
