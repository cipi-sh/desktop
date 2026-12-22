<script setup lang="ts">
import { Check, FileX2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import type { IpcError } from "@/ipc/client";

import { vaultImportDeleteFile, type ImportOutcome, type ImportSource } from "../api";
import { plural } from "../lists";
import { outcomeParts } from "../transfer";

/** What an import did, and the file it leaves behind. */
const props = defineProps<{ outcome: ImportOutcome; file: string; source: ImportSource }>();
const emit = defineEmits<{ again: [] }>();

const router = useRouter();
const parts = computed(() => outcomeParts(props.outcome));
/** An SSH configuration is in use, and a backup is meant to be kept. */
const plain = computed(() => props.source !== "ssh_config" && props.source !== "cipi_backup");
const deletion = ref<"asking" | "done">("asking");
const failure = ref("");

async function remove(): Promise<void> {
  try {
    await vaultImportDeleteFile();
    deletion.value = "done";
  } catch (e) {
    failure.value = (e as IpcError).message;
  }
}
</script>

<template>
  <div class="max-w-[560px]" data-testid="import-done">
    <Check class="size-7 text-brand" aria-hidden="true" />
    <h3 class="mt-3 font-display text-xl font-bold tracking-tight">Imported</h3>
    <ul class="mt-2 text-[13.5px] text-muted-foreground">
      <li v-for="part in parts" :key="part">{{ part }}</li>
      <li v-if="outcome.skipped">{{ plural(outcome.skipped, "item") }} left out</li>
    </ul>
    <div v-if="plain" class="mt-5 border border-warning/40 bg-warning/10 px-4 py-3">
      <template v-if="deletion === 'asking'">
        <p class="text-[13.5px] font-medium">{{ file }} still has every password in plain text</p>
        <p class="mt-0.5 text-[13px] text-muted-foreground">
          Anyone who finds it can read them. {{ outcome.skipped ? "What you left out may be nowhere else." : "The vault does not need it any more." }}
        </p>
        <Button variant="outline" size="sm" class="mt-3" data-testid="delete-file" @click="remove"><FileX2 /> Delete the file</Button>
        <p v-if="failure" role="alert" class="mt-2 text-[13px] text-destructive">{{ failure }}</p>
      </template>
      <p v-else class="text-[13.5px]">{{ file }} is deleted.</p>
    </div>
    <div class="mt-6 flex gap-2">
      <Button @click="router.push('/vault')">Show all items</Button>
      <Button variant="outline" @click="emit('again')">Import another file</Button>
    </div>
  </div>
</template>
