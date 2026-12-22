<script setup lang="ts">
import PageTabs from "../../ui/PageTabs.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useTab } from "../../useTab";
import ChecksTab from "./ChecksTab.vue";
import CollectionTab from "./CollectionTab.vue";
import DiskTab from "./DiskTab.vue";
import MetricsTab from "./MetricsTab.vue";

const tab = useTab(["metrics", "disk", "checks", "collection"]);
</script>

<template>
  <ServerPage title="Monitoring">
    <template #tabs>
      <PageTabs
        v-model="tab"
        label="Monitoring"
        :tabs="[
          { value: 'metrics', label: 'Metrics' },
          { value: 'disk', label: 'Disk' },
          { value: 'checks', label: 'Checks' },
          { value: 'collection', label: 'Collection' },
        ]"
      />
    </template>
    <MetricsTab v-if="tab === 'metrics'" @configure="tab = 'collection'" />
    <DiskTab v-else-if="tab === 'disk'" />
    <ChecksTab v-else-if="tab === 'checks'" />
    <CollectionTab v-else />
  </ServerPage>
</template>
