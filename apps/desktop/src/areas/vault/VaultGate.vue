<script setup lang="ts">
import { LockKeyhole, RotateCcw, ShieldAlert } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { vaultStartOver, vaultUnlock } from "./api";
import { useVault } from "./useVault";

/**
 * Shows its slot once the vault is open. Until then it asks for the master
 * password, or says why the vault does not open and what can be done.
 */
const { status, open, loading, error, refresh } = useVault();
const toast = useToast();

const password = ref("");
const wrong = ref("");
const busy = ref(false);
const startOverOpen = ref(false);

async function unlock(): Promise<void> {
  if (!password.value || busy.value) return;
  busy.value = true;
  wrong.value = "";
  try {
    await vaultUnlock(password.value);
    password.value = "";
    await refresh();
  } catch (e) {
    wrong.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}

async function startOver(): Promise<void> {
  try {
    const kept = await vaultStartOver();
    await refresh();
    toast.success("New vault ready", kept ? `The old file is kept at ${kept}` : undefined);
  } catch (e) {
    toast.error("Couldn't start a new vault", (e as IpcError).message);
  }
}

const reason = computed(() => (status.value?.state === "locked" ? status.value.reason : null));
const trouble = computed(() => {
  if (error.value) {
    return { title: "The vault could not be read", body: error.value.message, canStartOver: false };
  }
  if (reason.value === "newer") {
    return {
      title: "This vault needs a newer Cipi",
      body: "It was last saved by a newer version of the app. Update Cipi to open it; nothing in it has changed.",
      canStartOver: false,
    };
  }
  if (reason.value === "key_missing") {
    return {
      title: "The key of this vault is not on this computer",
      body: "The vault's file is here, but its key is no longer in the system's secret store. That happens after moving to a new computer. Start a new vault, then import a backup into it.",
      canStartOver: true,
    };
  }
  return {
    title: "This vault does not open",
    body: "Its file is damaged, or its key is not the right one. Start a new vault, then import a backup into it. The current file is kept.",
    canStartOver: true,
  };
});
</script>

<template>
  <slot v-if="open && !error" />
  <div v-else-if="loading" class="flex h-full items-center justify-center"><Spinner class="size-5" /></div>
  <div v-else class="flex h-full items-center justify-center p-8">
    <form
      v-if="reason === 'password' && !error"
      class="w-full max-w-[340px]"
      data-testid="vault-unlock"
      @submit.prevent="unlock"
    >
      <LockKeyhole class="size-7 text-brand" aria-hidden="true" />
      <h3 class="mt-4 font-display text-xl font-bold tracking-tight">The vault is locked</h3>
      <p class="mt-1.5 text-[13.5px] text-muted-foreground">Enter your master password to open it.</p>
      <label class="mt-5 block text-[13px] font-medium" for="vault-password">Master password</label>
      <Input
        id="vault-password"
        v-model="password"
        type="password"
        class="mt-1.5"
        autofocus
        autocomplete="current-password"
        :aria-invalid="wrong ? true : undefined"
        :aria-describedby="wrong ? 'vault-password-error' : undefined"
      />
      <p v-if="wrong" id="vault-password-error" role="alert" class="mt-2 text-[13px] text-destructive">
        {{ wrong }}
      </p>
      <Button type="submit" class="mt-4 w-full" :disabled="!password || busy">
        <Spinner v-if="busy" class="!size-3.5" /> Unlock
      </Button>
    </form>

    <div v-else class="w-full max-w-[440px]" data-testid="vault-trouble">
      <ShieldAlert class="size-7 text-warning" aria-hidden="true" />
      <h3 class="mt-4 font-display text-xl font-bold tracking-tight">{{ trouble.title }}</h3>
      <p class="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{{ trouble.body }}</p>
      <div class="mt-5 flex gap-2">
        <Button variant="outline" @click="refresh"><RotateCcw /> Try again</Button>
        <Button v-if="trouble.canStartOver" variant="ghost" @click="startOverOpen = true">Start a new vault</Button>
      </div>
    </div>
    <ConfirmDialog
      v-model:open="startOverOpen"
      title="Start a new vault?"
      confirm-label="Start a new vault"
      tone="danger"
      :icon="ShieldAlert"
      @confirm="startOver"
    >
      You get an empty vault. The current file is kept beside it, in case its key turns up.
    </ConfirmDialog>
  </div>
</template>
