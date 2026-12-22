<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import {
  vaultImportCancel,
  vaultImportPassphrase,
  vaultImportState,
  type ImportOutcome,
  type ImportSource,
  type VaultImport,
} from "../api";
import EditorField from "../components/EditorField.vue";
import ExportForm from "../components/ExportForm.vue";
import ImportColumns from "../components/ImportColumns.vue";
import ImportDone from "../components/ImportDone.vue";
import ImportPreview from "../components/ImportPreview.vue";
import ImportStart from "../components/ImportStart.vue";
import SecretInput from "../components/SecretInput.vue";
import { onDay } from "../lists";
import { chosenForExport, SOURCES } from "../transfer";
import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";

/** Everything in and out of the vault. An import in progress takes the page
 *  over, and waits there if the page is left. */
const route = useRoute();
const router = useRouter();
const toast = useToast();
const { open } = useVault();

const side = computed(() =>
  route.query.do === "export" || route.query.project || chosenForExport().length ? "export" : "import",
);
const show = (to: string): Promise<unknown> => router.replace({ query: to === "export" ? { do: "export" } : {} });

const current = ref<VaultImport | null>(null);
const done = ref<{ outcome: ImportOutcome; file: string; source: ImportSource } | null>(null);
/** The columns were right enough to go on, and are being looked at again. */
const columnsAgain = ref(false);
const looking = ref(true);

watch(
  open,
  async (now) => {
    if (!now) return;
    looking.value = true;
    current.value = await vaultImportState().catch(() => null);
    looking.value = false;
  },
  { immediate: true },
);

const step = computed(() => (columnsAgain.value ? "columns" : current.value?.step));
function next(state: VaultImport): void {
  current.value = state;
  columnsAgain.value = false;
  done.value = null;
}

async function cancel(): Promise<void> {
  current.value = null;
  columnsAgain.value = false;
  await vaultImportCancel().catch(() => {});
}

function finish(outcome: ImportOutcome): void {
  if (!current.value) return;
  done.value = { outcome, file: current.value.file, source: current.value.source };
  current.value = null;
}

const passphrase = ref("");
const wrong = ref("");
const busy = ref(false);
async function unseal(): Promise<void> {
  if (!passphrase.value || busy.value) return;
  busy.value = true;
  wrong.value = "";
  try {
    next(await vaultImportPassphrase(passphrase.value));
    passphrase.value = "";
  } catch (e) {
    const { code, message } = e as IpcError;
    if (code === "invalid" || code === "wrong_password") wrong.value = message;
    else toast.error("Couldn't open the backup", message);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Import & export" />
    <VaultGate>
      <div v-if="looking" class="flex flex-1 items-center justify-center"><Spinner class="size-5" /></div>
      <template v-else-if="current && side === 'import'">
        <div class="flex h-12 shrink-0 items-center gap-2.5 border-b px-6 text-[13px]">
          <p class="min-w-0 flex-1 truncate">
            <span class="font-semibold">{{ SOURCES[current.source] }}</span>
            <span class="ml-2.5 font-mono text-xs text-muted-foreground">{{ current.file }}</span>
            <span v-if="current.made_at" class="ml-2.5 text-muted-foreground">made on {{ onDay(current.made_at) }}</span>
          </p>
          <Button v-if="step === 'preview' && current.source === 'other_csv'" variant="ghost" size="sm" @click="columnsAgain = true"
            >Change the columns</Button
          >
          <Button variant="outline" size="sm" data-testid="cancel-import" @click="cancel">Cancel</Button>
        </div>
        <ImportPreview v-if="step === 'preview'" :state="current" @next="next" @done="finish" />
        <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto px-6 py-7">
          <ImportColumns v-if="step === 'columns'" :state="current" @next="next" />
          <form v-else class="mx-auto mt-[8vh] max-w-[360px]" data-testid="import-passphrase" @submit.prevent="unseal">
            <h3 class="font-display text-xl font-bold tracking-tight">Open the backup</h3>
            <p class="mb-5 mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">
              Enter the passphrase it was saved with. It is not the master password of the vault.
            </p>
            <EditorField label="Passphrase" for="backup-passphrase" :error="wrong">
              <SecretInput id="backup-passphrase" v-model="passphrase" label="passphrase" :invalid="!!wrong" autofocus />
            </EditorField>
            <Button type="submit" class="mt-4 w-full" :disabled="!passphrase || busy">
              <Spinner v-if="busy" class="!size-3.5" /> Open
            </Button>
          </form>
        </div>
      </template>
      <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto max-w-[1080px] px-6 py-6">
          <SegmentedControl
            class="mb-6"
            variant="plain"
            size="md"
            aria-label="Direction"
            :model-value="side"
            :options="[
              { value: 'import', label: 'Import' },
              { value: 'export', label: 'Export' },
            ]"
            @update:model-value="show"
          />
          <ExportForm v-if="side === 'export'" />
          <ImportDone v-else-if="done" v-bind="done" @again="done = null" />
          <ImportStart v-else @opened="next" />
        </div>
      </div>
    </VaultGate>
  </div>
</template>
