<script setup lang="ts">
import { FileKey, Sparkles } from "lucide-vue-next";
import { computed, onUnmounted, ref, useId, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import { useToast } from "@/composables/useToast";
import { pickOpenFile, type IpcError } from "@/ipc/client";

import { vaultKeyFacts, vaultReadKey, type KeyFacts, type SshKeyData } from "../api";
import EditorField from "./EditorField.vue";
import { GenerateKeyDialog } from "./forms";
import SecretInput from "./SecretInput.vue";

/**
 * The fields of an SSH key: the private key, pasted or from a file, and its
 * passphrase. The rest is read from the key.
 */
const props = defineProps<{
  modelValue: SshKeyData;
  problems: Record<string, string>;
  existing: boolean;
  /** For a key made here. */
  name: string;
  projectId: string | null;
}>();
const emit = defineEmits<{
  "update:modelValue": [SshKeyData];
  blur: [string];
  read: [boolean];
  file: [string];
  /** A new key was made, and is saved: its item's id. */
  made: [string];
}>();

const id = useId();
const toast = useToast();
/** A saved key is described, not spelled out, until it is to be replaced. */
const typing = ref(!props.existing);
const making = ref(false);
const facts = ref<KeyFacts | null>(null);
const problem = ref("");
let turn = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const set = (part: Partial<SshKeyData>): void => emit("update:modelValue", { ...props.modelValue, ...part });

watch(
  () => props.modelValue.private_key,
  (text) => {
    const mine = ++turn;
    clearTimeout(timer);
    if (!text.trim()) {
      facts.value = null;
      problem.value = "";
      emit("read", false);
      return;
    }
    timer = setTimeout(async () => {
      try {
        const next = await vaultKeyFacts(text);
        if (mine !== turn) return;
        facts.value = next;
        problem.value = "";
        emit("read", true);
      } catch (e) {
        if (mine !== turn) return;
        facts.value = null;
        problem.value = (e as IpcError).message;
        emit("read", false);
      }
    }, 150);
  },
  { immediate: true },
);
onUnmounted(() => {
  turn += 1;
  clearTimeout(timer);
});

async function pick(): Promise<void> {
  const path = await pickOpenFile();
  if (!path) return;
  try {
    set({ private_key: await vaultReadKey(path) });
    emit("file", path.split(/[\\/]/).pop() ?? "");
  } catch (e) {
    toast.error("Couldn't read the key", (e as IpcError).message);
  }
}

function replace(): void {
  typing.value = true;
  set({ private_key: "", passphrase: "" });
}

const wrong = computed(() => problem.value || props.problems.private_key);
</script>

<template>
  <EditorField v-if="typing" label="Private key" :for="`${id}-key`" :error="wrong">
    <template #aside>
      <div class="-my-1.5 flex text-muted-foreground">
        <Button v-if="GenerateKeyDialog && !existing" variant="ghost" size="sm" class="h-7" data-testid="make-key" @click="making = true"
          ><Sparkles /> Generate a key…</Button
        >
        <Button variant="ghost" size="sm" class="h-7" @click="pick"><FileKey /> Choose a file…</Button>
      </div>
    </template>
    <textarea
      :id="`${id}-key`"
      :value="modelValue.private_key"
      rows="7"
      class="block w-full resize-y border border-input bg-transparent px-3 py-2 font-mono text-xs leading-relaxed placeholder:text-faint focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
      spellcheck="false"
      autocomplete="off"
      :aria-invalid="wrong ? true : undefined"
      @input="set({ private_key: ($event.target as HTMLTextAreaElement).value })"
      @blur="emit('blur', 'private_key')"
    />
  </EditorField>
  <div v-if="facts" class="flex items-center gap-3 border bg-muted px-3.5 py-2.5" data-testid="key-facts">
    <div class="min-w-0 flex-1 text-[13px]">
      <p class="font-medium">{{ facts.algorithm }}</p>
      <p class="truncate font-mono text-xs text-muted-foreground" :title="facts.fingerprint">{{ facts.fingerprint }}</p>
    </div>
    <Button v-if="!typing" variant="outline" size="sm" @click="replace">Replace the key</Button>
  </div>
  <EditorField
    v-if="facts?.encrypted || modelValue.passphrase"
    label="Passphrase"
    :for="`${id}-passphrase`"
    :hint="modelValue.passphrase ? undefined : 'This key is protected. Leave it empty to be asked each time.'"
  >
    <SecretInput
      :id="`${id}-passphrase`"
      :model-value="modelValue.passphrase"
      label="passphrase"
      @update:model-value="set({ passphrase: $event })"
    />
  </EditorField>
  <component
    :is="GenerateKeyDialog"
    v-if="GenerateKeyDialog && !existing"
    v-model:open="making"
    :name="name"
    :project-id="projectId"
    @created="emit('made', $event)"
  />
</template>
