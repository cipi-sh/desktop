<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import { sshGenerateKey, type KeyKind } from "../api";
import { useSsh } from "../useSsh";

/** Makes a key pair in the vault. */
const props = defineProps<{ name?: string; projectId?: string | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [string] }>();

const KINDS = [
  { value: "ed25519", label: "Ed25519" },
  { value: "rsa", label: "RSA 4096" },
  { value: "ecdsa", label: "ECDSA P-256" },
];
const ABOUT: Record<KeyKind, string> = {
  ed25519: "Short, fast and safe. The right one for any server from the last ten years.",
  rsa: "For old servers and appliances that know nothing else. It takes a few seconds to make.",
  ecdsa: "For the few systems that ask for it.",
};

const name = ref("");
const kind = ref<KeyKind>("ed25519");
const passphrase = ref("");
const busy = ref(false);
const problem = ref("");
const field = ref<InstanceType<typeof Input> | null>(null);

watch(open, async (isOpen) => {
  if (!isOpen) return;
  name.value = props.name ?? "";
  kind.value = "ed25519";
  passphrase.value = "";
  problem.value = "";
  await nextTick();
  field.value?.focus();
}, { immediate: true });

async function create(): Promise<void> {
  if (busy.value || !name.value.trim()) return;
  busy.value = true;
  problem.value = "";
  try {
    const id = await sshGenerateKey(kind.value, {
      name: name.value.trim(),
      project_id: props.projectId ?? null,
      passphrase: passphrase.value,
    });
    await useSsh().refresh();
    emit("created", id);
    open.value = false;
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame v-model:open="open" title="Generate a key" width="lg" :locked="busy">
    <form id="generate-key" class="space-y-5" @submit.prevent="create">
      <label class="block text-[13px] font-medium">
        Name
        <Input ref="field" v-model="name" class="mt-1.5" placeholder="Work laptop" />
      </label>
      <div>
        <p class="mb-1.5 text-[13px] font-medium">Type</p>
        <SegmentedControl
          :model-value="kind"
          :options="KINDS"
          variant="plain"
          size="md"
          aria-label="Type"
          @update:model-value="kind = $event as KeyKind"
        />
        <p class="mt-1.5 text-xs text-muted-foreground">{{ ABOUT[kind] }}</p>
      </div>
      <label class="block text-[13px] font-medium">
        Passphrase <span class="font-normal text-muted-foreground">(optional)</span>
        <Input v-model="passphrase" type="password" class="mt-1.5" autocomplete="new-password" />
        <span class="mt-1.5 block text-xs font-normal text-muted-foreground">
          The vault already encrypts the key. A passphrase protects the copies you take out of it.
        </span>
      </label>
      <p v-if="problem" role="alert" class="text-[13px] text-destructive">{{ problem }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" :disabled="busy" @click="open = false">Cancel</Button>
      <Button type="submit" form="generate-key" :disabled="busy || !name.trim()">
        <Spinner v-if="busy" class="!size-3.5" /> Generate key
      </Button>
    </template>
  </DialogFrame>
</template>
