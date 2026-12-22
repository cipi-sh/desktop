<script setup lang="ts">
import { Copy, FileKey, Fingerprint, KeyRound, Pencil, Plus, SquarePen, Trash2, Upload, X } from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { vaultItem, vaultSaveItem, vaultTrashItems } from "@/areas/vault/api";
import { useVault } from "@/areas/vault/useVault";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Input from "@/components/ui/Input.vue";
import InspectorFrame from "@/components/ui/InspectorFrame.vue";
import { CARD, INSPECTOR_TOOL } from "@/components/ui/styles";
import { useWideLayout } from "@/composables/useWideLayout";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { copyWithToast, toastOnError } from "@/lib/toastActions";
import { cn } from "@/lib/utils";

import GenerateKeyDialog from "../components/GenerateKeyDialog.vue";
import ImportKeyDialog from "../components/ImportKeyDialog.vue";
import InstallKeyDialog from "../components/InstallKeyDialog.vue";
import SshPage from "../components/SshPage.vue";
import { address, algorithmLabel, plural } from "../lib";
import { useSsh, type SshKeyItem } from "../useSsh";

/** The SSH keys of the vault. The private half never shows here. */
const route = useRoute();
const router = useRouter();
const wide = useWideLayout();
const vault = useVault();
const ssh = useSsh();
const { keys, loading, error, refresh } = ssh;

const generating = ref(false);
const importing = ref(false);
const installing = ref(false);
const trashing = ref(false);
const renaming = ref<string | null>(null);
const nameField = ref<InstanceType<typeof Input> | null>(null);

const sorted = computed(() => [...keys.value].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })));
const selected = computed(() => keys.value.find((k) => k.id === route.params.id));
const usedBy = computed(() => (selected.value?.used_by ?? []).flatMap((id) => ssh.connection(id) ?? []));

const select = (id: string | null): void => void router.push(id ? `/vault/ssh/keys/${id}` : "/vault/ssh/keys");
watch(
  [wide, sorted, () => route.params.id],
  () => {
    if (wide.value && !selected.value && route.name === "vault-ssh-keys" && sorted.value[0]) {
      void router.replace(`/vault/ssh/keys/${sorted.value[0].id}`);
    }
  },
  { immediate: true },
);
watch(selected, () => (renaming.value = null));

function onListKey(event: KeyboardEvent): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step || !sorted.value.length) return;
  event.preventDefault();
  const at = sorted.value.findIndex((k) => k.id === route.params.id);
  select(sorted.value[Math.min(sorted.value.length - 1, Math.max(0, at + step))].id);
}

async function beginRename(key: SshKeyItem): Promise<void> {
  renaming.value = key.name;
  await nextTick();
  nameField.value?.focus();
}
async function rename(): Promise<void> {
  const [name, key] = [renaming.value?.trim(), selected.value];
  renaming.value = null;
  if (!name || !key || name === key.name) return;
  await toastOnError("Couldn't rename the key", async () => {
    const { id, project_id, folder, favorite, tags, notes, data } = await vaultItem(key.id);
    await vaultSaveItem({ id, project_id, folder, name, favorite, tags, notes, data });
    await vault.refresh();
  });
}
async function trash(): Promise<void> {
  const key = selected.value;
  if (!key) return;
  await toastOnError("Couldn't move it to the trash", async () => {
    await vaultTrashItems([key.id]);
    await vault.refresh();
    select(null);
  });
}

let forget: () => void = () => {};
onMounted(() => {
  forget = registerViewActions({ create: () => (generating.value = true), refresh: () => void refresh() });
});
onUnmounted(() => forget());
</script>

<template>
  <SshPage title="SSH keys">
    <template v-if="keys.length" #actions>
      <Button variant="outline" size="sm" @click="importing = true"><FileKey /> Import</Button>
      <Button variant="outline" size="sm" @click="generating = true"><Plus /> Generate key</Button>
    </template>

    <AsyncState :loading="loading" :error="keys.length ? null : error?.message" pad="h-full" @retry="refresh">
      <div v-if="!keys.length" class="flex h-full flex-col">
        <EmptyState
          page
          :icon="KeyRound"
          title="No SSH keys yet"
          description="A key signs you in without a password. Make one here, then install it on your servers in one click."
        >
          <div class="flex gap-2">
            <Button @click="generating = true"><Plus /> Generate a key</Button>
            <Button variant="outline" @click="importing = true"><FileKey /> Import a key</Button>
          </div>
        </EmptyState>
      </div>
      <div v-else class="flex h-full min-h-0">
        <div
          class="min-w-0 flex-1 overflow-y-auto p-4 focus:outline-none"
          role="listbox"
          tabindex="0"
          aria-label="SSH keys"
          @keydown="onListKey"
        >
          <div
            v-for="k in sorted"
            :key="k.id"
            role="option"
            :aria-selected="k.id === selected?.id"
            :class="
              cn(
                'flex h-[52px] cursor-pointer items-center gap-3 border px-3 transition-colors',
                k.id === selected?.id ? 'border-brand/45 bg-selected' : 'border-transparent hover:bg-accent/60',
              )
            "
            @click="select(k.id)"
          >
            <KeyRound class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13.5px] font-semibold leading-tight">{{ k.name }}</p>
              <p class="mt-0.5 truncate text-xs leading-tight text-muted-foreground">
                {{ algorithmLabel(k.algorithm) }}<template v-if="ssh.projectName(k.project_id)"> · {{ ssh.projectName(k.project_id) }}</template>
              </p>
            </div>
            <span class="shrink-0 text-xs text-faint">
              {{ k.used_by.length ? plural(k.used_by.length, "server") : "Not used" }}
            </span>
          </div>
        </div>

        <div :class="wide ? 'w-[56%] max-w-[720px] shrink-0 border-l' : 'contents'">
          <InspectorFrame
            :mode="wide ? 'panel' : 'drawer'"
            :shown="selected !== undefined"
            label="SSH key"
            testid="ssh-key"
            @close="select(null)"
          >
            <div v-if="selected" class="flex flex-1 flex-col px-7 pb-8 pt-7">
              <div class="flex items-start gap-3">
                <form v-if="renaming !== null" class="min-w-0 flex-1" @submit.prevent="rename">
                  <Input
                    ref="nameField"
                    v-model="renaming"
                    aria-label="Name"
                    class="h-8 text-base font-semibold"
                    @blur="rename"
                    @keydown.esc.stop="renaming = null"
                  />
                </form>
                <h2 v-else class="flex h-8 min-w-0 flex-1 items-center gap-1">
                  <span class="truncate font-display text-[22px] font-bold leading-tight tracking-[-0.3px]">
                    {{ selected.name }}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    class="size-7 shrink-0 text-muted-foreground"
                    aria-label="Rename"
                    title="Rename"
                    @click="beginRename(selected)"
                  >
                    <Pencil class="!size-3.5" />
                  </Button>
                </h2>
                <Button v-if="!wide" variant="outline" size="icon" class="size-8" aria-label="Close" @click="select(null)">
                  <X />
                </Button>
              </div>
              <p class="mt-1.5 text-xs text-muted-foreground">
                {{ algorithmLabel(selected.algorithm) }}{{ selected.has_passphrase ? ", with a passphrase kept in the vault" : "" }}
              </p>

              <div class="mt-5 flex flex-wrap gap-2">
                <Button
                  :class="INSPECTOR_TOOL"
                  @click="copyWithToast(selected.public_key, { title: 'Copied the public key', detail: 'It is safe to give to anyone.' })"
                >
                  <Copy /> Copy public key
                </Button>
                <Button variant="outline" :class="INSPECTOR_TOOL" @click="installing = true">
                  <Upload /> Install on a server
                </Button>
                <Button variant="outline" :class="INSPECTOR_TOOL" @click="router.push(`/vault?item=${selected.id}&edit=1`)">
                  <SquarePen /> Edit
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  class="size-[34px] text-destructive hover:text-destructive"
                  aria-label="Move to the trash"
                  title="Move to the trash"
                  @click="trashing = true"
                >
                  <Trash2 />
                </Button>
              </div>

              <h3 class="eyebrow mt-7">Public key</h3>
              <pre class="terminal selectable mt-2 whitespace-pre-wrap break-all px-4 py-3">{{ selected.public_key }}</pre>
              <p class="mt-2 flex items-start gap-2 text-xs text-muted-foreground">
                <Fingerprint class="mt-px size-3.5 shrink-0" aria-hidden="true" />
                <span class="selectable break-all font-mono">{{ selected.fingerprint }}</span>
              </p>

              <h3 class="eyebrow mt-7">Used by</h3>
              <ul v-if="usedBy.length" :class="cn(CARD, 'mt-2')">
                <li v-for="c in usedBy" :key="c.id" class="border-b last:border-b-0">
                  <RouterLink
                    :to="`/vault/ssh/${c.id}`"
                    class="flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-accent/60"
                  >
                    <span class="truncate font-medium">{{ c.name }}</span>
                    <span class="ml-auto truncate font-mono text-xs text-muted-foreground">{{ address(c) }}</span>
                  </RouterLink>
                </li>
              </ul>
              <p v-else class="mt-2 border border-dashed px-4 py-3 text-[13px] text-muted-foreground">
                No connection signs in with it yet. Choose it when you edit one.
              </p>
            </div>
          </InspectorFrame>
        </div>
      </div>
    </AsyncState>

    <GenerateKeyDialog v-model:open="generating" @created="select" />
    <ImportKeyDialog v-model:open="importing" @created="select" />
    <InstallKeyDialog v-if="selected" v-model:open="installing" :key-item="selected" />
    <ConfirmDialog
      v-model:open="trashing"
      :title="`Move ${selected?.name} to the trash?`"
      confirm-label="Move to the trash"
      tone="danger"
      :icon="Trash2"
      @confirm="trash"
    >
      <template v-if="usedBy.length">
        {{ plural(usedBy.length, "connection") }} can't sign in without it: {{ usedBy.map((c) => c.name).join(", ") }}.
      </template>
      <template v-else>No connection uses it.</template>
      You can take it back from the vault's trash.
    </ConfirmDialog>
  </SshPage>
</template>
