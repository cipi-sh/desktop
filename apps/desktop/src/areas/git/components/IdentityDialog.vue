<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";

import type { Repo } from "../useRepo";
import Field from "./Field.vue";

/** Who the commits are by. Asked once, the first time git needs it. */
const props = defineProps<{ open: boolean; repo: Repo }>();
const emit = defineEmits<{ "update:open": [boolean]; done: []; cancel: [] }>();

const name = ref("");
const email = ref("");
const everywhere = ref(true);
watch(
  () => props.open,
  (now) => {
    if (!now) return;
    const known = props.repo.snapshot.value?.identity;
    name.value = known?.name ?? "";
    email.value = known?.email ?? "";
  },
  { immediate: true },
);
const ready = computed(() => name.value.trim() !== "" && /^[^\s@]+@[^\s@]+$/.test(email.value.trim()));

async function save(): Promise<void> {
  if (!ready.value) return;
  const action = { do: "identity", name: name.value, email: email.value, everywhere: everywhere.value } as const;
  // Closed first: the action that waits for the name reads the failure it left.
  emit("update:open", false);
  const waiting = props.repo.failure.value;
  if (await props.repo.act({ ...action }, true)) {
    props.repo.failure.value = waiting;
    emit("done");
  }
}

function cancel(): void {
  emit("update:open", false);
  emit("cancel");
}
</script>

<template>
  <DialogFrame :open="open" title="Who makes the commits?" width="md" @update:open="cancel">
    <form id="git-identity" class="space-y-4" @submit.prevent="save">
      <p class="text-[13px] text-muted-foreground">
        Git writes a name and an email address in every commit. Use the address of your GitHub account to have them linked
        to it.
      </p>
      <Field label="Name"><Input v-model="name" placeholder="Alex Rossi" /></Field>
      <Field label="Email"><Input v-model="email" type="email" placeholder="alex@example.com" /></Field>
      <label class="flex items-center gap-2 text-[13px]">
        <input v-model="everywhere" type="checkbox" class="size-3.5 accent-[hsl(var(--live))]" />
        In every repository on this computer
      </label>
    </form>
    <template #footer>
      <Button variant="outline" @click="cancel">Cancel</Button>
      <Button type="submit" form="git-identity" :disabled="!ready">Save</Button>
    </template>
  </DialogFrame>
</template>
