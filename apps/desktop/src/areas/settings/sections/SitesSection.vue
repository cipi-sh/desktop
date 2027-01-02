<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import SiteProcessDefaultsCard from "@/components/SiteProcessDefaultsCard.vue";
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Switch from "@/components/ui/Switch.vue";
import { useDaemon } from "@/composables/useDaemon";
import { useToast } from "@/composables/useToast";
import { IpcError, setSymlinkProtection } from "@/ipc/client";

/** What holds for every site. */
const { t } = useI18n();
const toast = useToast();
const { connected, report, refresh: refreshStatus } = useDaemon();
const busy = ref<string | null>(null);

// ── symlink protection (global proxy setting, from the status report) ──
// Default to protected (true) when the report hasn't arrived or predates the field.
const symlinkProtection = ref(true);
watch(
  () => report.value?.symlink_protection,
  (v) => {
    if (v !== undefined) symlinkProtection.value = v;
  },
  { immediate: true },
);

const symlinkProtectionOffOpen = ref(false);

// Enabling protection is safe and applies immediately; disabling it lowers a
// security boundary for every site, so route that direction through a confirm.
function onSymlinkProtectionToggle(on: boolean): void {
  if (on) {
    void toggleSymlinkProtection(true);
    return;
  }
  void nextTick(() => {
    symlinkProtectionOffOpen.value = true;
  });
}

async function toggleSymlinkProtection(on: boolean): Promise<void> {
  busy.value = "symlink-protection";
  try {
    await setSymlinkProtection(on);
    symlinkProtection.value = on;
    if (on) {
      toast.success(
        t("settings.general.symlink.enabled"),
        t("settings.general.symlink.enabledBody"),
      );
    } else {
      toast.info(
        t("settings.general.symlink.disabled"),
        t("settings.general.symlink.disabledBody"),
      );
    }
    await refreshStatus();
  } catch (e) {
    toast.error(t("settings.general.errors.symlink"), (e as IpcError).message);
  } finally {
    busy.value = null;
  }
}

async function confirmDisableSymlinkProtection(): Promise<void> {
  symlinkProtectionOffOpen.value = false;
  await toggleSymlinkProtection(false);
}
</script>

<template>
  <div class="space-y-6">
    <SettingsGroup label="Security">
      <SettingRow data-setting="symlinks" :label="$t('settings.general.symlink.label')" description-id="symlink-protection-desc">
        <template #description>
          {{ symlinkProtection
            ? $t("settings.general.symlink.descriptionOn")
            : $t("settings.general.symlink.descriptionOff") }}
        </template>
        <template #control>
          <Switch
            :model-value="symlinkProtection"
            :disabled="busy === 'symlink-protection' || !connected"
            :aria-label="$t('settings.general.symlink.label')"
            aria-describedby="symlink-protection-desc"
            @update:model-value="onSymlinkProtectionToggle"
          />
        </template>
      </SettingRow>
    </SettingsGroup>
    <SiteProcessDefaultsCard data-setting="processes" />
    <DialogFrame
      v-model:open="symlinkProtectionOffOpen"
      :title="$t('settings.general.symlink.confirmTitle')"
      width="md"
    >
      <p class="text-[13px] text-muted-foreground">
        <i18n-t scope="global" keypath="settings.general.symlink.confirmBody" tag="span">
          <template #every>
            <strong class="text-foreground">{{ $t("settings.general.symlink.every") }}</strong>
          </template>
        </i18n-t>
      </p>
      <p class="mt-3 text-[13px] text-muted-foreground">
        {{ $t("settings.general.symlink.confirmTunnel") }}
      </p>
      <template #footer>
        <Button variant="outline" @click="symlinkProtectionOffOpen = false">
          {{ $t("common.cancel") }}
        </Button>
        <Button variant="destructive" @click="confirmDisableSymlinkProtection">
          {{ $t("settings.general.symlink.turnOff") }}
        </Button>
      </template>
    </DialogFrame>
  </div>
</template>
