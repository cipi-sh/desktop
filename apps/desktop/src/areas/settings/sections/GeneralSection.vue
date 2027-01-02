<script setup lang="ts">
import { Download, RefreshCw, Trash2 } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";

import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { loadIdes, rescanIdes, useIdes } from "@/composables/useIdes";
import { usePlatform } from "@/composables/usePlatform";
import { useToast } from "@/composables/useToast";
import {
  cliPathStatus,
  getPreferredIde,
  getTrayIconVariant,
  installCliToPath,
  IpcError,
  removeCliFromPath,
  setPreferredIde,
  setTrayIconVariant,
} from "@/ipc/client";
import type { CliPathStatus, TitleBarStyle, TrayIconVariant } from "@/ipc/types";
import { systemLabel } from "@/lib/ideChoice";
import { useTheme } from "@/lib/theme";
import { useTitleBarStyle } from "@/lib/titleBarStyle";

/** How the app looks, and the tools it works with. */
const { t } = useI18n();
const toast = useToast();
const { pref, setTheme } = useTheme();
const { style: titleBarStyle, setTitleBarStyle } = useTitleBarStyle();
// Opening an editor and installing on PATH have no Windows adapter.
const { isMac, supportsPathInstall } = usePlatform();
const { installedIdes } = useIdes();
const busy = ref<string | null>(null);
const cli = ref<CliPathStatus | null>(null);

const themeOptions = computed(() => [
  { value: "system" as const, label: t("settings.general.theme.system") },
  { value: "light" as const, label: t("settings.general.theme.light") },
  { value: "dark" as const, label: t("settings.general.theme.dark") },
]);

const trayIconVariant = ref<TrayIconVariant>("auto");
const trayIconOptions = computed(() => [
  { value: "auto" as const, label: t("settings.general.automatic") },
  { value: "light-y" as const, label: t("settings.general.tray.lightY") },
  { value: "dark-y" as const, label: t("settings.general.tray.darkY") },
  { value: "full" as const, label: t("settings.general.tray.full") },
]);

const titleBarStyleOptions = computed(() => [
  { value: "auto" as const, label: t("settings.general.automatic") },
  { value: "macos" as const, label: "macOS" },
  { value: "linux" as const, label: "Linux" },
  { value: "windows" as const, label: "Windows" },
]);

async function setTitleBarStylePref(next: TitleBarStyle): Promise<void> {
  try {
    await setTitleBarStyle(next);
  } catch (e) {
    toast.error(t("settings.general.errors.titleBar"), (e as IpcError).message);
  }
}

function onThemeChange(value: string): void {
  if (value === "system" || value === "light" || value === "dark") setTheme(value);
}

async function loadTrayIconVariant(): Promise<void> {
  try {
    trayIconVariant.value = await getTrayIconVariant();
  } catch (e) {
    toast.error(t("settings.general.errors.loadTray"), (e as IpcError).message);
  }
}

async function setTrayIconVariantPref(variant: TrayIconVariant): Promise<void> {
  const previous = trayIconVariant.value;
  trayIconVariant.value = variant;
  try {
    await setTrayIconVariant(variant);
  } catch (e) {
    trayIconVariant.value = previous;
    toast.error(t("settings.general.errors.tray"), (e as IpcError).message);
  }
}

// ── preferred editor ──
// The stored preference: "auto", "system", or an editor id. Kept raw so an id
// this host can't see (uninstalled, or set on another machine) survives untouched.
const preferredIde = ref("auto");

const preferredIdeOptions = computed(() => [
  { value: "auto", label: t("settings.general.editor.autoDetect") },
  ...installedIdes.value.map((ide) => ({ value: ide.id, label: ide.label })),
  { value: "system", label: systemLabel() },
]);

// A native <select> renders blank when its value matches no option, so an
// unresolvable stored id shows as Auto-detect without rewriting the preference.
const preferredIdeSelection = computed(() =>
  preferredIdeOptions.value.some((o) => o.value === preferredIde.value)
    ? preferredIde.value
    : "auto",
);

async function loadPreferredIde(): Promise<void> {
  try {
    preferredIde.value = (await getPreferredIde()) ?? "auto";
  } catch (e) {
    toast.error(t("settings.general.errors.loadEditor"), (e as IpcError).message);
  }
}

async function setPreferredIdePref(next: string): Promise<void> {
  const previous = preferredIde.value;
  preferredIde.value = next;
  try {
    await setPreferredIde(next === "auto" ? null : next);
  } catch (e) {
    preferredIde.value = previous;
    toast.error(t("settings.general.errors.editor"), (e as IpcError).message);
  }
}

/** A rescan usually changes nothing visible (the picker already lists what was
 *  found), so it confirms itself with a count. Kept brief: it's an idempotent
 *  action the user may click a few times while installing an editor, and a
 *  stack of identical toasts would be worse than none. */
const RESCAN_TOAST_MS = 1500;

async function rescanEditors(): Promise<void> {
  busy.value = "ide:rescan";
  try {
    const found = await rescanIdes();
    toast.success(
      found === 0 ? t("settings.general.editor.noneFound") : t("settings.general.editor.found", found),
      undefined,
      RESCAN_TOAST_MS,
    );
  } catch (e) {
    toast.error(t("settings.general.errors.detectEditors"), (e as IpcError).message);
  } finally {
    busy.value = null;
  }
}

// ── the cipi command ──
async function loadCli(): Promise<void> {
  try {
    cli.value = await cliPathStatus();
  } catch {
    cli.value = null;
  }
}

async function toggleCliPath(): Promise<void> {
  busy.value = "cli:path";
  try {
    if (cli.value?.installed) {
      await removeCliFromPath();
    } else {
      await installCliToPath();
    }
  } catch (e) {
    toast.error(t("settings.general.errors.cliPath"), (e as IpcError).message);
  } finally {
    busy.value = null;
    await loadCli();
  }
}

onMounted(() => {
  void loadCli();
  void loadTrayIconVariant();
  void loadIdes();
  void loadPreferredIde();
});
</script>

<template>
  <div class="space-y-6">
    <SettingsGroup :label="$t('settings.general.appearance')">
      <SettingRow data-setting="theme" :label="$t('settings.general.theme.label')">
        <template #description>{{ $t("settings.general.theme.description") }}</template>
        <template #control>
          <SegmentedControl
            :model-value="pref"
            :options="themeOptions"
            size="md"
            variant="plain"
            :aria-label="$t('settings.general.theme.label')"
            @update:model-value="onThemeChange"
          />
        </template>
      </SettingRow>
      <SettingRow data-setting="tray" :label="$t('settings.general.tray.label')">
        <template #description>
          {{ isMac ? $t("settings.general.tray.descriptionMac") : $t("settings.general.tray.description") }}
        </template>
        <template #control>
          <Select
            :model-value="trayIconVariant"
            :options="trayIconOptions"
            :aria-label="$t('settings.general.tray.label')"
            class="h-[34px] w-[200px]"
            @update:model-value="setTrayIconVariantPref"
          />
        </template>
      </SettingRow>
      <SettingRow data-setting="title-bar" :label="$t('settings.general.titleBar.label')">
        <template #description>{{ $t("settings.general.titleBar.description") }}</template>
        <template #control>
          <Select
            :model-value="titleBarStyle"
            :options="titleBarStyleOptions"
            :aria-label="$t('settings.general.titleBar.label')"
            class="h-[34px] w-[200px]"
            @update:model-value="setTitleBarStylePref"
          />
        </template>
      </SettingRow>
    </SettingsGroup>
    <SettingsGroup v-if="supportsPathInstall" label="Tools">
      <SettingRow data-setting="editor" :label="$t('settings.general.editor.label')">
        <template #description>{{ $t("settings.general.editor.description") }}</template>
        <template #control>
          <Select
            :model-value="preferredIdeSelection"
            :options="preferredIdeOptions"
            :aria-label="$t('settings.general.editor.label')"
            class="h-[34px] w-[200px]"
            @update:model-value="setPreferredIdePref"
          />
          <Button
            variant="outline"
            size="sm"
            class="h-[34px]"
            :disabled="busy === 'ide:rescan'"
            :title="$t('settings.general.editor.rescanTitle')"
            @click="rescanEditors"
          >
            <Spinner v-if="busy === 'ide:rescan'" class="size-4" />
            <RefreshCw v-else />
            {{ $t("settings.general.editor.rescan") }}
          </Button>
        </template>
      </SettingRow>
      <!-- On a packaged Linux install `cipi-local` is on PATH already: this adds
           php, composer and the others. -->
      <SettingRow data-setting="cli" :label="$t('settings.general.cli.label')">
        <template #description>
          {{ cli?.installed
            ? $t("settings.general.cli.installed")
            : $t("settings.general.cli.notInstalled") }}
        </template>
        <template #control>
          <Button
            variant="outline"
            size="sm"
            :disabled="busy === 'cli:path'"
            @click="toggleCliPath"
          >
            <Spinner v-if="busy === 'cli:path'" class="size-4" />
            <Trash2 v-else-if="cli?.installed" />
            <Download v-else />
            {{ cli?.installed ? $t("common.remove") : $t("common.install") }}
          </Button>
        </template>
      </SettingRow>
    </SettingsGroup>
  </div>
</template>
