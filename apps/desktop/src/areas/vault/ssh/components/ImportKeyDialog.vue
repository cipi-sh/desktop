<script setup lang="ts">
import { FileKey, FolderOpen, Lock } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { pickOpenFile, type IpcError } from "@/ipc/client";
import { cn } from "@/lib/utils";

import { sshImportKey, sshWaysIn, type LocalKey } from "../api";
import { algorithmLabel } from "../lib";
import { baseName } from "../transfers";
import { useSsh } from "../useSsh";

/** Brings a private key into the vault: a file, one of `~/.ssh`, or its text. */
const props = defineProps<{ projectId?: string | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [string] }>();

const from = ref<"file" | "text">("file");
const files = ref<LocalKey[]>([]);
const path = ref("");
const text = ref("");
const name = ref("");
const named = ref(false);
const passphrase = ref("");
const asked = ref(false);
const busy = ref(false);
const problem = ref("");

watch(open, async (isOpen) => {
  if (!isOpen) return;
  from.value = "file";
  path.value = text.value = name.value = passphrase.value = problem.value = "";
  named.value = asked.value = false;
  files.value = await sshWaysIn().then(
    (ways) => ways.files,
    () => [],
  );
}, { immediate: true });

function choose(file: string): void {
  path.value = file;
  problem.value = "";
  asked.value = files.value.some((f) => f.path === file && f.locked);
  if (!named.value) name.value = baseName(file);
}

async function browse(): Promise<void> {
  const picked = await pickOpenFile();
  if (picked) choose(picked);
}

const known = computed(() => new Set(useSsh().keys.value.map((k) => k.fingerprint)));
const elsewhere = computed(() => path.value !== "" && !files.value.some((f) => f.path === path.value));
const ready = computed(() => name.value.trim() !== "" && (from.value === "file" ? path.value : text.value.trim()) !== "");

async function save(): Promise<void> {
  if (busy.value || !ready.value) return;
  busy.value = true;
  problem.value = "";
  try {
    const id = await sshImportKey(
      from.value === "file" ? { kind: "file", path: path.value } : { kind: "text", text: text.value },
      { name: name.value.trim(), project_id: props.projectId ?? null, passphrase: passphrase.value },
    );
    await useSsh().refresh();
    text.value = passphrase.value = "";
    emit("created", id);
    open.value = false;
  } catch (e) {
    const error = e as IpcError;
    if (error.code === "key_passphrase") asked.value = true;
    problem.value = error.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame v-model:open="open" title="Import a key" width="lg" :locked="busy">
    <form id="import-key" class="space-y-5" @submit.prevent="save">
      <SegmentedControl
        :model-value="from"
        :options="[
          { value: 'file', label: 'From a file' },
          { value: 'text', label: 'Paste it' },
        ]"
        variant="plain"
        size="md"
        aria-label="Where the key is"
        @update:model-value="from = $event as 'file' | 'text'"
      />

      <div v-if="from === 'file'">
        <ul v-if="files.length" class="border" role="radiogroup" aria-label="Keys in ~/.ssh">
          <li v-for="file in files" :key="file.path" class="border-b last:border-b-0">
            <button
              type="button"
              role="radio"
              :aria-checked="path === file.path"
              :class="
                cn(
                  'flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors',
                  path === file.path ? 'bg-selected' : 'hover:bg-accent/60',
                )
              "
              @click="choose(file.path)"
            >
              <FileKey class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-mono text-[13px]">{{ file.path }}</span>
                <span class="block truncate text-xs text-muted-foreground">
                  {{ file.algorithm ? algorithmLabel(file.algorithm) : "Private key" }}
                  <template v-if="file.fingerprint && known.has(file.fingerprint)"> · already in the vault</template>
                </span>
              </span>
              <Lock v-if="file.locked" class="size-3.5 shrink-0 text-faint" aria-label="Has a passphrase" />
            </button>
          </li>
        </ul>
        <div class="mt-3 flex min-w-0 items-center gap-3">
          <Button variant="outline" size="sm" @click="browse"><FolderOpen /> Choose another file</Button>
          <span v-if="elsewhere" class="truncate font-mono text-xs" :title="path">{{ path }}</span>
        </div>
      </div>
      <label v-else class="block text-[13px] font-medium">
        Private key
        <textarea
          v-model="text"
          rows="7"
          spellcheck="false"
          placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
          class="mt-1.5 block w-full resize-none border border-input bg-background px-3 py-2 font-mono text-xs leading-relaxed"
        />
        <span class="mt-1.5 block text-xs font-normal text-muted-foreground">
          OpenSSH, PEM, PKCS#8 and PuTTY (.ppk) keys work.
        </span>
      </label>

      <label class="block text-[13px] font-medium">
        Name
        <Input v-model="name" class="mt-1.5" @input="named = true" />
      </label>
      <label v-if="asked" class="block text-[13px] font-medium">
        Passphrase
        <Input v-model="passphrase" type="password" class="mt-1.5" autocomplete="off" />
        <span class="mt-1.5 block text-xs font-normal text-muted-foreground">
          Kept in the vault with the key, so you are not asked again.
        </span>
      </label>
      <p v-if="problem" role="alert" class="text-[13px] text-destructive">{{ problem }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" :disabled="busy" @click="open = false">Cancel</Button>
      <Button type="submit" form="import-key" :disabled="busy || !ready">
        <Spinner v-if="busy" class="!size-3.5" /> Import key
      </Button>
    </template>
  </DialogFrame>
</template>
