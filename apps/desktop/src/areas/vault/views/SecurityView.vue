<script setup lang="ts">
import { LockKeyhole } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { RouterLink } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import { LOCK_CHORD, lockVault } from "../activity";
import { vaultSaveSettings, vaultSettings, type KeyStore, type VaultSettings } from "../api";
import MasterPasswordDialog from "../components/MasterPasswordDialog.vue";
import { plural } from "../lists";
import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";

/** Who can open the vault, when it locks, and where its key is. */
const { status, open } = useVault();
const toast = useToast();

const settings = ref<VaultSettings | null>(null);
const problem = ref<string | null>(null);

async function load(): Promise<void> {
  problem.value = null;
  try {
    settings.value = await vaultSettings();
  } catch (e) {
    problem.value = (e as IpcError).message;
  }
}
onMounted(load);

async function change(part: Partial<VaultSettings>): Promise<void> {
  const before = settings.value;
  if (!before) return;
  settings.value = { ...before, ...part };
  try {
    await vaultSaveSettings(settings.value);
  } catch (e) {
    settings.value = before;
    toast.error("Couldn't save the change", (e as IpcError).message);
  }
}

const locks = computed(() => status.value?.state === "open" && status.value.protection === "password");
const store = computed<KeyStore>(() => status.value?.key_store ?? "keychain");
const STORES: Record<KeyStore, { name: string; text: string }> = {
  keychain: {
    name: "In the macOS Keychain",
    text: "Only Cipi, running as you, can read the key. A copy of the vault's file is useless on another computer.",
  },
  secret_service: {
    name: "In the system keyring",
    text: "The keyring of your desktop holds the key and opens when you sign in. A copy of the vault's file is useless on another computer.",
  },
  file: {
    name: "In a file beside the vault",
    text: "This computer has no keyring that Cipi can use.",
  },
  memory: { name: "In memory only", text: "The vault is temporary: it goes when Cipi quits." },
};

function choices(values: number[], current: number, label: (n: number) => string): { value: string; label: string }[] {
  const all = values.includes(current) ? values : [...values, current].sort((a, b) => a - b);
  return [...all.filter((n) => n > 0), 0].map((n) => ({ value: String(n), label: n ? label(n) : "Never" }));
}
const lockChoices = computed(() =>
  choices([1, 5, 10, 15, 30, 60], settings.value?.lock_after_minutes ?? 0, (n) => (n === 60 ? "1 hour" : plural(n, "minute"))),
);
const clearChoices = computed(() =>
  choices([10, 30, 60, 120], settings.value?.clear_clipboard_seconds ?? 0, (n) =>
    n < 60 ? plural(n, "second") : plural(n / 60, "minute"),
  ),
);

const dialog = ref<"set" | "change" | "remove">("set");
const dialogOpen = ref(false);
function ask(mode: "set" | "change" | "remove"): void {
  dialog.value = mode;
  dialogOpen.value = true;
}
const lockKeys = formatChord(LOCK_CHORD, isMac());
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Vault security">
      <template v-if="open && locks" #actions>
        <Button variant="outline" size="sm" :title="lockKeys" @click="lockVault"><LockKeyhole /> Lock now</Button>
      </template>
    </PageHeader>
    <VaultGate>
      <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto max-w-[760px] space-y-7 px-6 py-7">
          <InfoBanner v-if="store === 'file' && !locks" variant="warning">
            <p class="font-medium">Anyone who can read your files can open this vault</p>
            <p class="mt-0.5">
              This computer has no keyring that Cipi can use, so the vault's key is in a plain file next to it. Set a master
              password: the key is then locked with it.
            </p>
          </InfoBanner>

          <SettingsGroup label="Who can open it">
            <SettingRow label="Master password">
              <template #description>
                {{
                  locks
                    ? "Asked when Cipi starts and after the vault locked. If you forget it, nobody can open the vault."
                    : "None: the vault opens by itself for whoever uses your account on this computer."
                }}
              </template>
              <template #control>
                <template v-if="locks">
                  <Button variant="outline" size="sm" @click="ask('change')">Change…</Button>
                  <Button variant="outline" size="sm" @click="ask('remove')">Remove…</Button>
                </template>
                <Button v-else size="sm" data-testid="set-password" @click="ask('set')">Set a master password…</Button>
              </template>
            </SettingRow>
            <SettingRow label="Where the key is">
              <template #description>
                {{
                  locks
                    ? "In the vault's own file, locked with your master password. A copy of the file is as safe as that password is strong."
                    : `${STORES[store].name}. ${STORES[store].text}`
                }}
              </template>
            </SettingRow>
          </SettingsGroup>

          <AsyncState :loading="!settings && !problem" :error="problem" @retry="load">
            <template v-if="settings">
              <SettingsGroup label="Locking" :note="locks ? undefined : 'Needs a master password'">
                <SettingRow label="Lock when unused for" :class="!locks && 'opacity-60'">
                  <template #description>Any key or click in Cipi starts the time again.</template>
                  <template #control>
                    <Select
                      class="w-36 text-[13px]"
                      aria-label="Lock when unused for"
                      :disabled="!locks"
                      :model-value="String(settings.lock_after_minutes)"
                      :options="lockChoices"
                      @update:model-value="change({ lock_after_minutes: Number($event) })"
                    />
                  </template>
                </SettingRow>
                <SettingRow label="Lock with the computer" :class="!locks && 'opacity-60'">
                  <template #description>When it sleeps, or its screen locks.</template>
                  <template #control>
                    <Switch
                      :model-value="settings.lock_on_sleep"
                      :disabled="!locks"
                      aria-label="Lock with the computer"
                      @update:model-value="change({ lock_on_sleep: $event })"
                    />
                  </template>
                </SettingRow>
              </SettingsGroup>

              <SettingsGroup label="Clipboard">
                <SettingRow label="Clear a copied secret after">
                  <template #description
                    >Only if it is still there. Clipboard managers that respect it do not keep it either.</template
                  >
                  <template #control>
                    <Select
                      class="w-36 text-[13px]"
                      aria-label="Clear a copied secret after"
                      :model-value="String(settings.clear_clipboard_seconds)"
                      :options="clearChoices"
                      @update:model-value="change({ clear_clipboard_seconds: Number($event) })"
                    />
                  </template>
                </SettingRow>
              </SettingsGroup>
            </template>
          </AsyncState>

          <p class="text-[13px] leading-relaxed text-muted-foreground">
            The vault is one encrypted file on this computer: Cipi sends it nowhere, so nobody but you has a copy.
            <RouterLink to="/vault/transfer?do=export" class="font-medium text-brand hover:underline">Make a backup</RouterLink>
            now and then, and keep it somewhere else.
          </p>
        </div>
      </div>
      <MasterPasswordDialog v-model:open="dialogOpen" :mode="dialog" />
    </VaultGate>
  </div>
</template>
