<script setup lang="ts">
import PageTabs from "../../ui/PageTabs.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useTab } from "../../useTab";
import ApiAccessTab from "./access/ApiAccessTab.vue";
import SshTab from "./access/SshTab.vue";
import ZeroTrustTab from "./access/ZeroTrustTab.vue";

const tab = useTab(["ssh", "api", "zero-trust"]);
</script>

<template>
  <ServerPage title="Access">
    <template #tabs>
      <PageTabs
        v-model="tab"
        label="Access"
        :tabs="[
          { value: 'ssh', label: 'SSH' },
          { value: 'api', label: 'API' },
          { value: 'zero-trust', label: 'Zero Trust' },
        ]"
      />
    </template>
    <SshTab v-if="tab === 'ssh'" />
    <ApiAccessTab v-else-if="tab === 'api'" />
    <ZeroTrustTab v-else />
  </ServerPage>
</template>
