<script setup lang="ts">
import { FileInput, Link2, SquareTerminal } from "lucide-vue-next";
import { ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { pickOpenFile, type IpcError } from "@/ipc/client";

import { vaultImportOpen, type VaultImport } from "../api";
import { pasteCipiLink } from "../cipiLink";

/** Chooses what to import. Cipi tells what a file is by its contents, so the
 *  only thing to know is how to get one out of the other app. */
const emit = defineEmits<{ opened: [VaultImport] }>();

const busy = ref(false);
const failure = ref("");

async function read(path: string): Promise<void> {
  busy.value = true;
  failure.value = "";
  try {
    emit("opened", await vaultImportOpen(path));
  } catch (e) {
    failure.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}

async function choose(): Promise<void> {
  const path = await pickOpenFile();
  if (path) await read(path);
}
defineExpose({ choose });

const APPS = [
  { name: "1Password", how: "File › Export, and choose the 1PUX format." },
  { name: "Bitwarden", how: "Tools › Export vault, as JSON without encryption." },
  { name: "LastPass", how: "Advanced options › Export, in the browser extension." },
  { name: "KeePassXC", how: "Database › Export › CSV file." },
  { name: "Apple Passwords", how: "File › Export all passwords. In Safari: File › Export." },
  { name: "Chrome", how: "Password Manager › Settings › Export passwords." },
  { name: "Firefox", how: "Passwords › the ⋯ menu › Export passwords." },
  { name: "Another app", how: "Any CSV file: you say what each column is." },
];
</script>

<template>
  <div class="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <div class="space-y-4">
      <div class="border border-dashed border-input px-6 py-9 text-center">
        <FileInput class="mx-auto size-7 text-brand" aria-hidden="true" />
        <h3 class="mt-3 font-display text-lg font-bold tracking-tight">Bring your passwords in</h3>
        <p class="mx-auto mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-muted-foreground">
          Choose a Cipi backup, or the file another app exported. Cipi recognises it, and shows what it would add before it
          changes anything.
        </p>
        <Button class="mt-5" :disabled="busy" data-testid="choose-import" @click="choose">
          <Spinner v-if="busy" class="!size-3.5" /> Choose a file…
        </Button>
      </div>
      <InfoBanner v-if="failure" variant="destructive">{{ failure }}</InfoBanner>
      <div class="flex items-center gap-3 border bg-card py-2.5 pl-3 pr-2.5">
        <Link2 class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-[13px]">
          <span class="font-medium">A Cipi server, or an app on it</span>
          <span class="block truncate font-mono text-xs text-muted-foreground">cipi link server</span>
        </p>
        <Button variant="outline" size="sm" data-testid="import-cipi-link" @click="pasteCipiLink">Paste its link</Button>
      </div>
      <div class="flex items-center gap-3 border bg-card py-2.5 pl-3 pr-2.5">
        <SquareTerminal class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-[13px]">
          <span class="font-medium">Your SSH hosts</span>
          <span class="block truncate font-mono text-xs text-muted-foreground">~/.ssh/config</span>
        </p>
        <Button variant="outline" size="sm" :disabled="busy" data-testid="import-ssh" @click="read('~/.ssh/config')">Read it</Button>
      </div>
    </div>
    <section aria-labelledby="how-title">
      <h3 id="how-title" class="text-[13px] font-semibold">How to get the file</h3>
      <dl class="mt-2 border bg-card text-[13px]">
        <div v-for="app in APPS" :key="app.name" class="flex gap-3 border-b px-3.5 py-2 last:border-b-0">
          <dt class="w-32 shrink-0 font-medium">{{ app.name }}</dt>
          <dd class="min-w-0 text-muted-foreground">{{ app.how }}</dd>
        </div>
      </dl>
      <p class="mt-2.5 text-xs leading-relaxed text-muted-foreground">
        These files have every password in plain text. Cipi offers to delete the file once it is imported.
      </p>
    </section>
  </div>
</template>
