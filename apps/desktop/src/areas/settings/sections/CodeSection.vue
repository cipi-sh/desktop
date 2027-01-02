<script setup lang="ts">
import { ref } from "vue";

import FormatSettings from "@/areas/site/code/FormatSettings.vue";
import KeysDialog from "@/areas/site/code/KeysDialog.vue";
import { wrapLines } from "@/areas/site/code/settings";
import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import Button from "@/components/ui/Button.vue";
import Switch from "@/components/ui/Switch.vue";

/** The editor in the page of a site. */
const keys = ref(false);
</script>

<template>
  <div class="space-y-6">
    <SettingsGroup label="Writing">
      <SettingRow data-setting="wrap-lines" label="Wrap long lines">
        <template #description>A line that doesn't fit goes on below, instead of out of sight.</template>
        <template #control><Switch v-model="wrapLines" aria-label="Wrap long lines" /></template>
      </SettingRow>
      <SettingRow data-setting="editor-keys" label="Keyboard shortcuts">
        <template #description>They are the ones of Visual Studio Code.</template>
        <template #control><Button size="sm" variant="outline" @click="keys = true">See them all</Button></template>
      </SettingRow>
    </SettingsGroup>
    <FormatSettings />
    <KeysDialog v-model:open="keys" />
  </div>
</template>
