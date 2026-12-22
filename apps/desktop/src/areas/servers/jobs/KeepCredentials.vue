<script setup lang="ts">
import { Check, Database, KeyRound, SquareTerminal } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import type { Server } from "../api";
import { credentialsOf, keep, type Kept } from "../keep";

/** Keeps what a job says once: a click saves the SSH user and the databases in
 *  the vault, and from there they open. */
const props = defineProps<{ server: Server; result: Record<string, unknown> | null }>();
/** Going somewhere else: the window is in the way. */
const emit = defineEmits<{ leave: [] }>();
const router = useRouter();

const found = computed(() => credentialsOf(props.result));
const busy = ref(false);
const kept = ref<Kept | null>(null);
const problem = ref<{ message: string; locked: boolean } | null>(null);

async function save(): Promise<void> {
  if (!found.value || busy.value) return;
  busy.value = true;
  problem.value = null;
  try {
    kept.value = await keep(props.server, found.value);
  } catch (e) {
    const { code, message } = e as IpcError;
    problem.value = { message, locked: code === "locked" };
  } finally {
    busy.value = false;
  }
}

async function unlock(): Promise<void> {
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
      <Button v-if="kept.sshId" variant="outline" size="sm" @click="openTerminal(kept.sshId)"><SquareTerminal /> Open a terminal</Button>
      <Button v-if="kept.databaseId" variant="outline" size="sm" @click="openTables(kept.databaseId)"><Database /> Browse the database</Button>
    </template>
    <template v-else-if="problem?.locked">
      <span class="text-muted-foreground">The vault is locked. Unlock it, then come back to this job.</span>
      <Button variant="outline" size="sm" @click="unlock">Go to the vault</Button>
    </template>
    <template v-else>
      <Button variant="outline" size="sm" :disabled="busy" @click="save"><Spinner v-if="busy" class="size-3.5" /><KeyRound v-else /> Save to the vault</Button>
      <span v-if="problem" role="alert" class="text-destructive">{{ problem.message }}</span>
      <span v-else class="text-muted-foreground">Encrypted on this computer, and ready to open.</span>
    </template>
  </div>
</template>
