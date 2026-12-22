<script setup lang="ts">
import PageTabs from "../../ui/PageTabs.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useTab } from "../../useTab";
import PackagesTab from "./PackagesTab.vue";
import SearchTab from "./SearchTab.vue";
import ServicesTab from "./ServicesTab.vue";
import ValkeyTab from "./ValkeyTab.vue";

const tab = useTab(["services", "valkey", "search", "packages"]);
</script>

<template>
  <ServerPage title="Services">
    <template #tabs>
      <PageTabs
        v-model="tab"
        label="Services"
        :tabs="[
          { value: 'services', label: 'Services' },
          { value: 'valkey', label: 'Valkey' },
          { value: 'search', label: 'Search' },
          { value: 'packages', label: 'System packages' },
        ]"
      />
    </template>
    <ServicesTab v-if="tab === 'services'" />
    <ValkeyTab v-else-if="tab === 'valkey'" />
    <SearchTab v-else-if="tab === 'search'" />
    <PackagesTab v-else />
  </ServerPage>
</template>
