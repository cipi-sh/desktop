import { computed, ref } from "vue";

import { useDaemon } from "@/composables/useDaemon";
import { useToast } from "@/composables/useToast";
import { t } from "@/i18n";
import { getAutostart, type IpcError } from "@/ipc/client";
import type { AutostartState } from "@/ipc/types";
import { settingsBanners, type SettingsBanner } from "@/lib/settings";

import type { SectionId } from "./sections";

const autostart = ref<AutostartState | null>(null);

/** What needs the user in the settings, and on which page. */
export function useNotices() {
  const toast = useToast();
  const { connected, report } = useDaemon();

  async function loadAutostart(): Promise<void> {
    try {
      autostart.value = await getAutostart();
    } catch (e) {
      toast.error(t("settings.general.errors.loadStartup"), (e as IpcError).message);
    }
  }
  const banners = computed(() => settingsBanners(autostart.value, connected.value === true ? report.value : null));
  const on = (section: SectionId): SettingsBanner[] =>
    banners.value.filter((b) => (b.loginItems ? section === "startup" : section === "network"));
  return { autostart, loadAutostart, on };
}
