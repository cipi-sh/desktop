<script setup lang="ts">
import PageTabs from "../../ui/PageTabs.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useTab } from "../../useTab";
import EncryptionTab from "./protection/EncryptionTab.vue";
import ScannerTab from "./protection/ScannerTab.vue";
import ShieldTab from "./protection/ShieldTab.vue";

const tab = useTab(["shield", "scanner", "encryption"]);
</script>

<template>
  <ServerPage title="Protection">
    <template #tabs>
      <PageTabs
        v-model="tab"
        label="Protection"
        :tabs="[
          { value: 'shield', label: 'Shield' },
          { value: 'scanner', label: 'Security scanner' },
          { value: 'encryption', label: 'Encryption' },
        ]"
      />
    </template>
    <ShieldTab v-if="tab === 'shield'" />
    <ScannerTab v-else-if="tab === 'scanner'" />
    <EncryptionTab v-else />
  </ServerPage>
</template>
