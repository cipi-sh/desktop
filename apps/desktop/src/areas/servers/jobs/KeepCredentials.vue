<script setup lang="ts">
import { Check, Database, KeyRound, SquareTerminal } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import { vaultUnlock } from "@/areas/vault/api";
import { useVault } from "@/areas/vault/useVault";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import type { Server } from "../api";
import { credentialsOf, keep, type Kept } from "../keep";

/** Keeps what a job says once: a click saves the SSH user and the databases in
 *  the vault, and from there they open. A locked vault is unlocked right here,
 *  because what is on screen is not said again. */
const props = defineProps<{ server: Server; result: Record<string, unknown> | null }>();
/** Going somewhere else: the window is in the way. */
const emit = defineEmits<{ leave: [] }>();
const router = useRouter();
const vault = useVault();

const found = computed(() => credentialsOf(props.result));
const busy = ref(false);
const kept = ref<Kept | null>(null);
const problem = ref("");
/** Set by the first try to save: until then a locked vault is nobody's concern. */
const asked = ref(false);
const password = ref("");

const locked = computed(() => (asked.value && vault.status.value?.state === "locked" ? vault.status.value.reason : null));

async function save(): Promise<void> {
  if (!found.value || busy.value) return;
  busy.value = true;
  problem.value = "";
  try {
    if (locked.value === "password") {
      await vaultUnlock(password.value);
      password.value = "";
    }
    await vault.refresh();
    asked.value = true;
    if (vault.open.value) kept.value = await keep(props.server, found.value);
    else problem.value = vault.error.value?.message ?? "";
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}

async function openVault(): Promise<void> {
  emit("leave");
  await router.push("/vault");
}
async function openTerminal(itemId: string): Promise<void> {
  emit("leave");
  const { openSsh } = await import("@/areas/vault/ssh/open");
  await openSsh({ itemId });
}
async function openTables(itemId: string): Promise<void> {
  emit("leave");
  const { openDatabase } = await import("@/areas/vault/db/open");
  await openDatabase({ itemId });
}
</script>

<template>
  <div v-if="found" class="mt-3 flex flex-wrap items-center gap-2 text-[13px]" data-testid="keep-credentials">
    <template v-if="kept">
      <span class="mr-1 flex items-center gap-1.5 font-medium"><Check class="size-4 text-brand" aria-hidden="true" /> In the vault</span>
      <Button v-if="kept.sshId" variant="outline" size="sm" @click="openTerminal(kept.sshId)"><SquareTerminal /> Open terminal</Button>
      <Button v-if="kept.databaseId" variant="outline" size="sm" @click="openTables(kept.databaseId)"><Database /> Browse the database</Button>
    </template>
    <form v-else-if="locked === 'password'" class="w-full" @submit.prevent="save">
      <label class="block font-medium" for="keep-password">Master password of the vault</label>
      <div class="mt-1.5 flex items-center gap-2">
        <Input id="keep-password" v-model="password" type="password" class="max-w-[280px]" autofocus autocomplete="current-password" :aria-invalid="problem ? true : undefined" :aria-describedby="problem ? 'keep-problem' : undefined" />
        <Button type="submit" variant="outline" :disabled="!password || busy"><Spinner v-if="busy" class="size-3.5" /> Unlock and save</Button>
      </div>
      <p v-if="problem" id="keep-problem" role="alert" class="mt-1.5 text-destructive">{{ problem }}</p>
    </form>
    <template v-else-if="locked">
      <span class="text-muted-foreground">The vault does not open on this computer. Copy what you need by hand.</span>
      <Button variant="outline" size="sm" @click="openVault">See why</Button>
    </template>
    <template v-else>
      <Button variant="outline" size="sm" :disabled="busy" @click="save"><Spinner v-if="busy" class="size-3.5" /><KeyRound v-else /> Save to the vault</Button>
      <span v-if="problem" role="alert" class="text-destructive">{{ problem }}</span>
      <span v-else class="text-muted-foreground">Encrypted on this computer, and ready to open.</span>
    </template>
  </div>
</template>
