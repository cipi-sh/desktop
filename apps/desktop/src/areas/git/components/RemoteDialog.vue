<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";

import type { Repo } from "../useRepo";
import Field from "./Field.vue";

/** Where the repository is pushed to and pulled from. */
const props = defineProps<{ open: boolean; repo: Repo }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const url = ref("");
const remote = computed(() => props.repo.snapshot.value?.remotes[0]);
watch(
  () => props.open,
  (now) => {
    if (now) url.value = remote.value?.url ?? "";
  },
);
const ready = computed(() => url.value.trim() !== "" && url.value.trim() !== remote.value?.url);

async function save(): Promise<void> {
  if (!ready.value) return;
  emit("update:open", false);
  const name = remote.value?.name ?? "origin";
  const done = await props.repo.act({ do: remote.value ? "set_remote" : "add_remote", name, url: url.value.trim() });
  if (done) await props.repo.act({ do: "fetch" }, true);
}
</script>

<template>
  <DialogFrame :open="open" :title="remote ? `Change ${remote.name}` : 'Add a remote'" width="md" @update:open="emit('update:open', $event)">
    <form id="git-remote" class="space-y-3" @submit.prevent="save">
      <Field label="Address">
        <Input v-model="url" class="font-mono text-[12.5px]" placeholder="git@github.com:acme/shop.git" data-testid="remote-url" />
      </Field>
      <p class="text-[13px] leading-relaxed text-muted-foreground">
        Create an empty repository on GitHub, GitLab or Bitbucket and paste its address here. The SSH form uses your key, the
        https form the sign-in your git keeps.
      </p>
    </form>
    <template #footer>
      <Button variant="outline" @click="emit('update:open', false)">Cancel</Button>
      <Button type="submit" form="git-remote" :disabled="!ready">{{ remote ? "Change" : "Add remote" }}</Button>
    </template>
  </DialogFrame>
</template>
