<script setup lang="ts">
import PageTabs from "../../ui/PageTabs.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useTab } from "../../useTab";
import AnalyticsTab from "./AnalyticsTab.vue";
import OptimizerTab from "./OptimizerTab.vue";
import TrafficTab from "./TrafficTab.vue";

const tab = useTab(["requests", "analytics", "optimizer"]);
</script>

<template>
  <ServerPage title="Traffic">
    <template #tabs>
      <PageTabs
        v-model="tab"
        label="Traffic"
        :tabs="[
          { value: 'requests', label: 'Requests' },
          { value: 'analytics', label: 'Analytics' },
          { value: 'optimizer', label: 'Optimizer' },
        ]"
      />
    </template>
    <TrafficTab v-if="tab === 'requests'" />
    <AnalyticsTab v-else-if="tab === 'analytics'" />
    <OptimizerTab v-else />
  </ServerPage>
</template>
