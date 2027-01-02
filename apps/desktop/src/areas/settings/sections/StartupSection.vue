<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";

import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import Switch from "@/components/ui/Switch.vue";
import { usePlatform } from "@/composables/usePlatform";
import { useTld } from "@/composables/useTld";
import { useToast } from "@/composables/useToast";
import {
  getAppLifecycle,
  IpcError,
  setAutostartDaemon,
  setAutostartGui,
  setAutostartGuiMinimized,
  setStartDaemonWithApp,
  setStopDaemonOnQuit,
} from "@/ipc/client";
import type { AppLifecycle } from "@/ipc/types";

import { useNotices } from "../useNotices";

/** What starts by itself: the app, and the local environment without it. */
const { t } = useI18n();
const toast = useToast();
const tld = useTld();
const { isMac } = usePlatform();
const { autostart, loadAutostart } = useNotices();
const busy = ref<string | null>(null);
const lifecycle = ref<AppLifecycle | null>(null);

async function loadLifecycle(): Promise<void> {
  try {
    lifecycle.value = await getAppLifecycle();
  } catch (e) {
    toast.error(t("settings.general.errors.loadStartup"), (e as IpcError).message);
  }
}

onMounted(() => {
  void loadAutostart();
  void loadLifecycle();
});

async function toggleDaemonLogin(on: boolean): Promise<void> {
  busy.value = "login:daemon";
  try {
    await setAutostartDaemon(on);
  } catch (e) {
    toast.error(t("settings.general.errors.daemonAutostart"), (e as IpcError).message);
  } finally {
    busy.value = null;
    await loadAutostart();
  }
}

async function toggleGuiLogin(on: boolean): Promise<void> {
  busy.value = "login:gui";
  try {
    await setAutostartGui(on);
  } catch (e) {
    toast.error(t("settings.general.errors.guiAutostart"), (e as IpcError).message);
  } finally {
    busy.value = null;
    await loadAutostart();
  }
}

async function toggleGuiMinimized(on: boolean): Promise<void> {
  busy.value = "login:gui-min";
  try {
    await setAutostartGuiMinimized(on);
  } catch (e) {
    toast.error(t("settings.general.errors.minimized"), (e as IpcError).message);
  } finally {
    busy.value = null;
    await loadAutostart();
  }
}

async function toggleStartWithApp(on: boolean): Promise<void> {
  busy.value = "app:daemon-start";
  try {
    await setStartDaemonWithApp(on);
  } catch (e) {
    toast.error(t("settings.general.errors.daemonWithApp"), (e as IpcError).message);
  } finally {
    busy.value = null;
    await loadLifecycle();
  }
}

async function toggleStopOnQuit(on: boolean): Promise<void> {
  busy.value = "app:daemon-stop";
  try {
    await setStopDaemonOnQuit(on);
  } catch (e) {
    toast.error(t("settings.general.errors.daemonStopOnQuit"), (e as IpcError).message);
  } finally {
    busy.value = null;
    await loadLifecycle();
  }
}
</script>

<template>
  <div class="space-y-6">
    <SettingsGroup label="Cipi, this window">
      <SettingRow data-setting="app-login" :label="$t('settings.general.startup.gui')">
        <template #description>{{ $t("settings.general.startup.guiDescription") }}</template>
        <template #control>
          <Switch
            :model-value="autostart?.gui ?? false"
            :disabled="busy === 'login:gui'"
            :aria-label="$t('settings.general.startup.guiAria')"
            @update:model-value="toggleGuiLogin"
          />
        </template>
      </SettingRow>
      <SettingRow data-setting="minimized" :label="$t('settings.general.startup.minimized')">
        <template #description>{{ $t("settings.general.startup.minimizedDescription") }}</template>
        <template #control>
          <Switch
            :model-value="autostart?.guiMinimized ?? false"
            :disabled="busy === 'login:gui-min' || !autostart?.gui"
            :aria-label="$t('settings.general.startup.minimizedAria')"
            @update:model-value="toggleGuiMinimized"
          />
        </template>
      </SettingRow>
    </SettingsGroup>
    <SettingsGroup label="Your local sites">
      <SettingRow data-setting="daemon-login" :label="$t('settings.general.startup.daemon')">
        <template #description>
          {{ autostart?.daemonSupported === false
            ? $t("settings.general.startup.daemonUnsupported")
            : isMac
              ? $t("settings.general.startup.daemonMac", { tld })
              : $t("settings.general.startup.daemonLinux", { tld }) }}
        </template>
        <template #control>
          <Switch
            :model-value="autostart?.daemon ?? false"
            :disabled="busy === 'login:daemon' || autostart?.daemonSupported === false"
            :aria-label="$t('settings.general.startup.daemonAria')"
            @update:model-value="toggleDaemonLogin"
          />
        </template>
      </SettingRow>
      <SettingRow data-setting="daemon-with-app" :label="$t('settings.general.startup.daemonWithApp')">
        <template #description>{{ $t("settings.general.startup.daemonWithAppDescription") }}</template>
        <template #control>
          <Switch
            :model-value="lifecycle?.startDaemonWithApp ?? true"
            :disabled="busy === 'app:daemon-start'"
            :aria-label="$t('settings.general.startup.daemonWithAppAria')"
            @update:model-value="toggleStartWithApp"
          />
        </template>
      </SettingRow>
      <SettingRow data-setting="daemon-stop" :label="$t('settings.general.startup.daemonStopOnQuit')">
        <template #description>{{ $t("settings.general.startup.daemonStopOnQuitDescription") }}</template>
        <template #control>
          <Switch
            :model-value="lifecycle?.stopDaemonOnQuit ?? false"
            :disabled="busy === 'app:daemon-stop'"
            :aria-label="$t('settings.general.startup.daemonStopOnQuitAria')"
            @update:model-value="toggleStopOnQuit"
          />
        </template>
      </SettingRow>
    </SettingsGroup>
  </div>
</template>
