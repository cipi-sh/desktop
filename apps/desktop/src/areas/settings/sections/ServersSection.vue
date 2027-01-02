<script setup lang="ts">
import { Plug } from "lucide-vue-next";
import { computed, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import ServersPanel from "@/areas/mcp/ServersPanel.vue";
import ConnectAgentDialog from "@/components/settings/ConnectAgentDialog.vue";
import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import Button from "@/components/ui/Button.vue";
import Switch from "@/components/ui/Switch.vue";
import { useDaemon } from "@/composables/useDaemon";
import { usePlatform } from "@/composables/usePlatform";
import { useToast } from "@/composables/useToast";
import { cliPathStatus, IpcError, setMcpEnabled } from "@/ipc/client";
import type { CliPathStatus } from "@/ipc/types";

/** The MCP servers the assistants use in every project, then Cipi as one of
 *  them for the programs outside it. */
const { t } = useI18n();
const toast = useToast();
const { isMac } = usePlatform();
const { connected, report, refresh: refreshStatus } = useDaemon();
const busy = ref<string | null>(null);
const connectAgentOpen = ref(false);
const cli = ref<CliPathStatus | null>(null);
onMounted(async () => {
  cli.value = await cliPathStatus().catch(() => null);
});

// Opt-in, so default to off when the report hasn't arrived or predates the field.
const mcpEnabled = ref(false);
watch(
  () => report.value?.mcp_enabled,
  (v) => {
    if (v !== undefined) mcpEnabled.value = v;
  },
  { immediate: true },
);

// `cipi-local` reaches the shell PATH via the Terminal CLI shim on macOS; a packaged
// Linux install already puts it there, so only macOS gates on `cli.installed`.
const mcpNeedsCliPath = computed(() => isMac.value && !cli.value?.installed);

async function toggleMcp(on: boolean): Promise<void> {
  busy.value = "mcp";
  try {
    await setMcpEnabled(on);
    mcpEnabled.value = on;
    if (on) {
      toast.success(t("settings.general.mcp.enabled"), t("settings.general.mcp.enabledBody"));
    } else {
      toast.info(t("settings.general.mcp.disabled"), t("settings.general.mcp.disabledBody"));
    }
    await refreshStatus();
  } catch (e) {
    toast.error(t("settings.general.errors.mcp"), (e as IpcError).message);
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div class="space-y-8">
    <ServersPanel data-setting="servers" />
    <SettingsGroup label="Cipi as a server" note="For Claude Desktop, VS Code and any other program">
      <SettingRow data-setting="cipi-server" :label="$t('settings.general.mcp.label')" description-id="mcp-enabled-desc">
        <template #description>
          {{ mcpEnabled
            ? $t("settings.general.mcp.descriptionOn")
            : $t("settings.general.mcp.descriptionOff") }}
        </template>
        <template #control>
          <Button
            v-if="mcpEnabled"
            variant="outline"
            size="sm"
            @click="connectAgentOpen = true"
          >
            <Plug /> {{ $t("settings.general.mcp.connect") }}
          </Button>
          <Switch
            :model-value="mcpEnabled"
            :disabled="busy === 'mcp' || !connected"
            :aria-label="$t('settings.general.mcp.aria')"
            aria-describedby="mcp-enabled-desc"
            @update:model-value="toggleMcp"
          />
        </template>
      </SettingRow>
    </SettingsGroup>
    <ConnectAgentDialog v-model:open="connectAgentOpen" :needs-cli-path="mcpNeedsCliPath" />
  </div>
</template>
